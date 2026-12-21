#!/usr/bin/env python3
"""
Pure-CPU Strictly Blind Monocular Multi-Hop RGB Clip Curation & 30.0-FPS Slicing.

Builds ~350 balanced 1920x1080 @ 30.0 fps raw monocular .mp4 clips across two complementary
first-person domains and two multi-hop causal task structures:
  1. EPIC-KITCHENS-100 real home kitchens (~175 clips across 20+ kitchens):
     - container_appliance (~90 clips): 2-3 hop open -> insert/retrieve/pour -> close chains
     - multi_object_seq    (~85 clips): 2-3 hop sequential multi-object manipulation chains
  2. Unseen tabletop / household bare-hand monocular RGB (~175 clips across 35 tasks):
     - container_appliance (~85 clips): box/case/tupperware/fridge/lid/zipper multi-step chains
     - multi_object_seq    (~90 clips): multi-object shelving, stacking, assembly, desk organization

Strict Blind Monocular Guarantee:
  Reads ONLY .mp4 RGB video streams (plus public EPIC-KITCHENS action timestamps for untrimmed video
  slicing). Zero .hdf5 files, zero hardware SLAM poses, zero depth maps, and zero 3D ground-truth
  annotations are ever accessed.
"""

from collections import defaultdict
import csv
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import cv2
from huggingface_hub import HfApi, hf_hub_download


TRACK2_ROOT = Path(os.environ.get("ROKID_TRACK2_ROOT", Path.home() / "gpu-workspace/track2_monocular3d"))
ANNOT_DIR = TRACK2_ROOT / "data" / "epickitchens_raw" / "annotations"
PREV_EK_DIR = TRACK2_ROOT / "data" / "epickitchens_multihop_clips"
EGODEX_TEST_DIR = TRACK2_ROOT / "data" / "egodex_test" / "test"
OUT_CLIP_DIR = TRACK2_ROOT / "data" / "mono_multihop_clips"
TMP_DL_DIR = TRACK2_ROOT / "data" / "epickitchens_raw" / "tmp_dl_mono"

CONTAINER_NOUNS = {
    "fridge", "cupboard", "drawer", "microwave", "oven", "dishwasher",
    "freezer", "bin", "cabinet", "box", "jar", "container", "pot",
    "pan", "kettle", "bottle", "bag", "tupperware", "washer", "lid", "can",
}
OPEN_VERBS = {"open", "uncover", "unwrap"}
CLOSE_VERBS = {"close", "cover", "shut"}
MANIP_VERBS = {
    "take", "put", "place", "insert", "remove", "pick-up", "pour",
    "move", "empty", "fill", "get", "grab", "put-down", "turn-on", "turn-off",
}

# Unseen tabletop multi-hop task folders (strictly .mp4 RGB streams only)
TABLETOP_CONTAINER_TASKS = {
    "open_close_insert_remove_box": "cardboard or storage box enclosure and interior item",
    "open_close_insert_remove_case": "hinged storage case and small item",
    "open_close_insert_remove_tupperware": "tupperware container, snap lid, and interior item",
    "stock_unstock_fridge": "refrigerator compartment and multiple food or beverage items",
    "put_in_take_out_glasses": "eyeglasses and hinged glasses case",
    "add_remove_lid": "container body and fitted lid",
    "zip_unzip_case": "zippered pouch or case",
    "insert_remove_airpods": "wireless earbuds and hinged charging case",
    "insert_remove_bagging": "flexible bag opening and household items",
    "insert_remove_shirt_in_tube": "cylindrical storage tube and folded shirt",
    "insert_remove_tennis_ball": "cylindrical ball canister and tennis balls",
    "insert_dump_blocks": "open container and multiple toy blocks",
    "lock_unlock_key": "metal key and lock cylinder",
    "wrap_unwrap_food": "flexible food wrap and food item on table",
}

TABLETOP_MULTI_OBJECT_TASKS = {
    "insert_remove_bookshelf": "multiple books arranged on a tabletop bookshelf",
    "stack_unstack_tupperware": "multiple tupperware containers on a table",
    "stack_unstack_bowls": "multiple bowls stacked or separated in sequence",
    "put_away_set_up_board_game": "multiple board game pieces and game box",
    "assemble_disassemble_legos": "multiple interlocking lego bricks",
    "build_unstack_lego": "stack of interlocking toy blocks",
    "assemble_disassemble_tiles": "multiple magnetic geometric tiles",
    "assemble_jenga": "multiple wooden jenga blocks stacked into a tower",
    "arrange_topple_dominoes": "row of standing domino tiles on a table",
    "fold_stack_unstack_unfold_cloths": "multiple folded cloth pieces on a table",
    "deal_gather_cards": "multiple playing cards on a table surface",
    "throw_collect_objects": "multiple small tabletop objects gathered sequentially",
    "wash_put_away_dishes": "tableware dishes and drying rack",
    "put_toothpaste_on_toothbrush": "toothpaste tube, screw cap, and toothbrush",
    "screw_unscrew_fingers_fixture": "threaded fasteners and tabletop fixture",
    "screw_unscrew_allen_fixture": "hex key tool, threaded bolts, and fixture",
    "declutter_desk": "multiple scattered desk accessories organized sequentially",
    "setup_cleanup_table": "multiple plates, cups, and utensils arranged on a table",
    "make_sandwich": "multiple sandwich ingredients layered on a plate",
    "sort_beads": "multiple small colored beads and sorting compartments",
    "load_dispense_ice": "ice cubes, dispenser compartment, and cup",
}


def require_ffmpeg_bin() -> str:
    exe = shutil.which("ffmpeg", path=f"{Path(sys.executable).parent}{os.pathsep}{os.environ.get('PATH', '')}")
    if exe is None:
        raise RuntimeError("ffmpeg binary not found in active Python environment or PATH")
    return exe


def parse_timestamp_sec(ts: str) -> float:
    h, m, s = ts.strip().split(":")
    return int(h) * 3600.0 + int(m) * 60.0 + float(s)


def clean_phrase(narr: str) -> str:
    txt = narr.strip().rstrip(".")
    while "  " in txt:
        txt = txt.replace("  ", " ")
    return txt.lower()


def to_third_person_clause(phrase: str) -> str:
    parts = phrase.split(" ", 1)
    v = parts[0]
    rest = (" " + parts[1]) if len(parts) > 1 else ""
    if v.endswith("y") and len(v) > 2 and v[-2] not in "aeiou":
        v3 = v[:-1] + "ies"
    elif v.endswith(("s", "sh", "ch", "x", "o")):
        v3 = v + "es"
    elif "-" in v:
        sub = v.split("-", 1)
        v3 = sub[0] + "s " + sub[1]
    else:
        v3 = v + "s"
    return f"{v3}{rest}"


def build_compound_texts(hops: list[str]) -> tuple[str, str]:
    phrases = [clean_phrase(h) for h in hops]
    imp = [p.replace("-", " ") for p in phrases]
    third = [to_third_person_clause(p) for p in phrases]
    if len(imp) == 2:
        instr = f"{imp[0][0].upper() + imp[0][1:]} and {imp[1]}."
        desc = f"The person {third[0]} and {third[1]}."
    else:
        head = ", ".join([imp[0][0].upper() + imp[0][1:]] + imp[1:-1])
        instr = f"{head}, and {imp[-1]}."
        desc_head = ", ".join(third[:-1])
        desc = f"The person {desc_head}, and {third[-1]}."
    return instr, desc


def verify_1080p_30fps_mp4(mp4_path: Path, min_frames: int = 150, max_frames: int = 600) -> int | None:
    if not mp4_path.exists():
        return None
    cap = cv2.VideoCapture(str(mp4_path))
    if not cap.isOpened():
        return None
    fps_out = float(cap.get(cv2.CAP_PROP_FPS))
    w_out = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h_out = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    nf_declared = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()
    if abs(fps_out - 30.0) < 0.1 and (w_out, h_out) == (1920, 1080) and min_frames <= nf_declared <= max_frames:
        return nf_declared
    return None


def slice_mp4_1080p_30fps(ffmpeg_bin: str, src_mp4: str, dst_mp4: Path, t_start: float, dur: float) -> int:
    cmd = [
        ffmpeg_bin, "-y", "-loglevel", "error",
        "-ss", f"{t_start:.3f}",
        "-t", f"{dur:.3f}",
        "-i", src_mp4,
        "-vf", "scale=1920:1080,fps=30",
        "-r", "30",
        "-an",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
        str(dst_mp4),
    ]
    subprocess.run(cmd, check=True)
    nf = verify_1080p_30fps_mp4(dst_mp4, min_frames=145, max_frames=620)
    if nf is None:
        raise RuntimeError(f"Sliced clip failed 1920x1080@30fps verification: {dst_mp4}")
    return nf


def discover_epickitchens_candidates(max_source_mb: float = 520.0) -> tuple[list[dict], list[dict]]:
    api = HfApi()
    avail: dict[str, tuple[str, str, float]] = {}
    for repo in ("awsaf49/epic_kitchens_100", "a1raman/epic_kitchens_100"):
        info = api.dataset_info(repo, files_metadata=True)
        for sib in info.siblings:
            if sib.rfilename.lower().endswith(".mp4"):
                vid = Path(sib.rfilename).stem
                sz_mb = (sib.size or 0) / 1e6
                if 15.0 <= sz_mb <= max_source_mb and vid not in avail:
                    avail[vid] = (repo, sib.rfilename, round(sz_mb, 1))

    by_vid: dict[str, list[dict]] = defaultdict(list)
    for csv_name in ("EPIC_100_train.csv", "EPIC_100_validation.csv"):
        with open(ANNOT_DIR / csv_name, "r") as f:
            for row in csv.DictReader(f):
                vid = row["video_id"].strip()
                if vid not in avail:
                    continue
                by_vid[vid].append(
                    {
                        "pid": row["participant_id"].strip(),
                        "t0": parse_timestamp_sec(row["start_timestamp"]),
                        "t1": parse_timestamp_sec(row["stop_timestamp"]),
                        "narration": row["narration"].strip(),
                        "verb": row["verb"].strip().lower(),
                        "noun": row["noun"].strip().lower(),
                    }
                )

    cont_cands: list[dict] = []
    seq_cands: list[dict] = []

    for vid, acts in sorted(by_vid.items()):
        acts = sorted(acts, key=lambda a: (a["t0"], a["t1"]))
        dedup = []
        for a in acts:
            if not dedup or a["t0"] >= dedup[-1]["t1"] - 0.6:
                dedup.append(a)

        repo, rfile, sz_mb = avail[vid]
        is_hd100 = 0 if len(vid.split("_")[1]) == 3 else 1
        last_end_used = -100.0
        i = 0
        while i < len(dedup) - 1:
            if dedup[i]["t0"] < last_end_used:
                i += 1
                continue
            matched = False
            if i + 2 < len(dedup):
                a1, a2, a3 = dedup[i], dedup[i + 1], dedup[i + 2]
                g1 = a2["t0"] - a1["t1"]
                g2 = a3["t0"] - a2["t1"]
                t_s = max(0.0, a1["t0"] - 0.35)
                t_e = a3["t1"] + 0.35
                dur = t_e - t_s
                if -0.6 <= g1 <= 2.2 and -0.6 <= g2 <= 2.2 and 5.5 <= dur <= 18.5:
                    p0 = (
                        a1["verb"] in OPEN_VERBS
                        and a2["verb"] in MANIP_VERBS
                        and a3["verb"] in CLOSE_VERBS
                        and (a1["noun"] in CONTAINER_NOUNS or a3["noun"] in CONTAINER_NOUNS)
                    )
                    p1 = (
                        a1["verb"] in MANIP_VERBS
                        and a2["verb"] in OPEN_VERBS
                        and (a3["verb"] in MANIP_VERBS or a3["verb"] in CLOSE_VERBS)
                        and a2["noun"] in CONTAINER_NOUNS
                    )
                    p2 = (
                        a1["verb"] in OPEN_VERBS
                        and a2["verb"] in MANIP_VERBS
                        and a3["verb"] in MANIP_VERBS
                        and a1["noun"] in CONTAINER_NOUNS
                    )
                    p_seq = (
                        not (p0 or p1 or p2)
                        and a1["verb"] in MANIP_VERBS
                        and a2["verb"] in MANIP_VERBS
                        and a3["verb"] in MANIP_VERBS
                        and len({a1["noun"], a2["noun"], a3["noun"]}) >= 2
                        and not (a1["noun"] == a2["noun"] == a3["noun"])
                    )
                    if p0 or p1 or p2:
                        hops = [a1["narration"], a2["narration"], a3["narration"]]
                        instr, desc = build_compound_texts(hops)
                        prio = 0 if p0 else (1 if p1 else 2)
                        cont_cands.append(
                            {
                                "priority": (0, prio, is_hd100, sz_mb),
                                "repo": repo,
                                "rfilename": rfile,
                                "source_mb": sz_mb,
                                "video_id": vid,
                                "participant_id": a1["pid"],
                                "t_start": round(t_s, 2),
                                "t_end": round(t_e, 2),
                                "duration_sec": round(dur, 2),
                                "hops": hops,
                                "category": "container_appliance",
                                "instruction": instr,
                                "description": desc,
                            }
                        )
                        last_end_used = t_e
                        matched = True
                    elif p_seq:
                        hops = [a1["narration"], a2["narration"], a3["narration"]]
                        instr, desc = build_compound_texts(hops)
                        distinct_n = len({a1["noun"], a2["noun"], a3["noun"]})
                        seq_cands.append(
                            {
                                "priority": (0, 3 - distinct_n, is_hd100, sz_mb),
                                "repo": repo,
                                "rfilename": rfile,
                                "source_mb": sz_mb,
                                "video_id": vid,
                                "participant_id": a1["pid"],
                                "t_start": round(t_s, 2),
                                "t_end": round(t_e, 2),
                                "duration_sec": round(dur, 2),
                                "hops": hops,
                                "category": "multi_object_seq",
                                "instruction": instr,
                                "description": desc,
                            }
                        )
                        last_end_used = t_e
                        matched = True

            if not matched:
                a1, a2 = dedup[i], dedup[i + 1]
                g1 = a2["t0"] - a1["t1"]
                t_s = max(0.0, a1["t0"] - 0.40)
                t_e = a2["t1"] + 0.40
                dur = t_e - t_s
                if -0.6 <= g1 <= 1.8 and 5.5 <= dur <= 17.5:
                    p_cont2 = (
                        (a1["verb"] in OPEN_VERBS and a2["verb"] in MANIP_VERBS and a1["noun"] in CONTAINER_NOUNS)
                        or (a1["verb"] in MANIP_VERBS and a2["verb"] in CLOSE_VERBS and a2["noun"] in CONTAINER_NOUNS)
                    )
                    p_seq2 = (
                        not p_cont2
                        and a1["verb"] in MANIP_VERBS
                        and a2["verb"] in MANIP_VERBS
                        and a1["noun"] != a2["noun"]
                    )
                    if p_cont2 or p_seq2:
                        hops = [a1["narration"], a2["narration"]]
                        instr, desc = build_compound_texts(hops)
                        target_list = cont_cands if p_cont2 else seq_cands
                        cat = "container_appliance" if p_cont2 else "multi_object_seq"
                        target_list.append(
                            {
                                "priority": (1, 0, is_hd100, sz_mb),
                                "repo": repo,
                                "rfilename": rfile,
                                "source_mb": sz_mb,
                                "video_id": vid,
                                "participant_id": a1["pid"],
                                "t_start": round(t_s, 2),
                                "t_end": round(t_e, 2),
                                "duration_sec": round(dur, 2),
                                "hops": hops,
                                "category": cat,
                                "instruction": instr,
                                "description": desc,
                            }
                        )
                        last_end_used = t_e
            i += 1

    # Prioritize 3-hop chains from compact source videos yielding multiple non-overlapping clips
    vid_density: dict[str, int] = defaultdict(int)
    for c in cont_cands + seq_cands:
        vid_density[c["video_id"]] += 1
    for lst in (cont_cands, seq_cands):
        lst.sort(
            key=lambda c: (
                c["priority"][0],
                round(c["source_mb"] / max(1, min(vid_density[c["video_id"]], 6)), 1),
                c["priority"][1],
                c["priority"][2],
            )
        )
    return cont_cands, seq_cands


def select_epickitchens_balanced(
    cont_cands: list[dict],
    seq_cands: list[dict],
    target_cont: int = 90,
    target_seq: int = 85,
) -> list[dict]:
    selected: list[dict] = []
    used_intervals: dict[str, list[tuple[float, float]]] = defaultdict(list)

    def overlaps(vid: str, t0: float, t1: float) -> bool:
        for s0, s1 in used_intervals[vid]:
            if max(t0, s0) < min(t1, s1) + 0.2:
                return True
        return False

    # First lock in already-sliced clips from Track 2's initial 20 EPIC-KITCHENS container episodes
    prev_meta_path = PREV_EK_DIR / "episodes_meta.json"
    if prev_meta_path.exists():
        for rec in json.loads(prev_meta_path.read_text()):
            src_clip = Path(rec["clip_mp4"])
            if verify_1080p_30fps_mp4(src_clip) is not None and len(selected) < target_cont:
                selected.append(
                    {
                        "repo": rec["source_repo"],
                        "rfilename": "",
                        "source_mb": 0.0,
                        "video_id": rec["video_id"],
                        "participant_id": rec["participant_id"],
                        "t_start": rec["t_start_sec"],
                        "t_end": rec["t_end_sec"],
                        "duration_sec": round(rec["t_end_sec"] - rec["t_start_sec"], 2),
                        "hops": rec["hops"],
                        "category": "container_appliance",
                        "instruction": rec["instruction"],
                        "description": rec["description"],
                        "pre_sliced_mp4": str(src_clip),
                    }
                )
                used_intervals[rec["video_id"]].append((rec["t_start_sec"], rec["t_end_sec"]))

    def fill_category(
        pool: list[dict],
        target_n: int,
        seed_items: list[dict],
    ) -> list[dict]:
        picked = []
        by_pid: dict[str, int] = defaultdict(int)
        by_vid: dict[str, int] = defaultdict(int)
        for item in seed_items:
            by_pid[item["participant_id"]] += 1
            by_vid[item["video_id"]] += 1
        current_n = len(seed_items)
        for max_pid, max_vid in ((5, 5), (10, 7), (18, 10)):
            for c in pool:
                if current_n + len(picked) >= target_n:
                    break
                vid = c["video_id"]
                if overlaps(vid, c["t_start"], c["t_end"]):
                    continue
                if by_pid[c["participant_id"]] >= max_pid or by_vid[vid] >= max_vid:
                    continue
                picked.append(c)
                used_intervals[vid].append((c["t_start"], c["t_end"]))
                by_pid[c["participant_id"]] += 1
                by_vid[vid] += 1
        return picked

    pre_cont = list(selected)
    selected.extend(fill_category(cont_cands, target_cont, pre_cont))
    selected.extend(fill_category(seq_cands, target_seq, []))
    return selected


def prepare_epickitchens_clips(selected: list[dict], ffmpeg_bin: str) -> list[dict]:
    os.makedirs(OUT_CLIP_DIR, exist_ok=True)
    os.makedirs(TMP_DL_DIR, exist_ok=True)

    records: list[dict | None] = [None] * len(selected)
    by_src: dict[tuple[str, str], list[tuple[int, dict]]] = defaultdict(list)

    for idx, ep in enumerate(selected):
        vid = ep["video_id"]
        t_tag = int(round(ep["t_start"]))
        ep_id = f"ek_{ep['category'][:4]}_{vid}_{t_tag:04d}s"
        dst_mp4 = OUT_CLIP_DIR / f"{ep_id}.mp4"
        cached_nf = verify_1080p_30fps_mp4(dst_mp4)
        if cached_nf is None and "pre_sliced_mp4" in ep:
            shutil.copy2(ep["pre_sliced_mp4"], dst_mp4)
            cached_nf = verify_1080p_30fps_mp4(dst_mp4)

        if cached_nf is not None:
            records[idx] = {
                "episode_id": ep_id,
                "clip_mp4": str(dst_mp4),
                "domain": "epic_kitchens",
                "category": ep["category"],
                "scene_or_task": ep["participant_id"],
                "video_id": vid,
                "num_frames_30fps": cached_nf,
                "hops": ep["hops"],
                "seed_task_hint": " -> ".join(ep["hops"]),
                "draft_instruction": ep["instruction"],
                "draft_description": ep["description"],
            }
        else:
            by_src[(ep["repo"], ep["rfilename"])].append((idx, ep))

    for src_i, ((repo, rfile), items) in enumerate(by_src.items()):
        vid = Path(rfile).stem
        print(
            f"[EK Download {src_i + 1}/{len(by_src)}] {repo} :: {rfile} "
            f"({items[0][1]['source_mb']} MB) for {len(items)} episode(s)...",
            flush=True,
        )
        local_src = hf_hub_download(
            repo_id=repo,
            filename=rfile,
            repo_type="dataset",
            local_dir=str(TMP_DL_DIR),
        )
        cap = cv2.VideoCapture(local_src)
        if not cap.isOpened():
            raise RuntimeError(f"Failed to open downloaded source video: {local_src}")
        fps_src = float(cap.get(cv2.CAP_PROP_FPS))
        n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        cap.release()
        if fps_src <= 1.0 or n_src <= 0:
            raise RuntimeError(f"Invalid video metadata (fps={fps_src}, frames={n_src}) in {local_src}")
        vid_dur = n_src / fps_src

        for idx, ep in items:
            t_s = ep["t_start"]
            if ep["t_end"] > vid_dur + 0.5:
                continue
            dur = min(ep["t_end"], vid_dur) - t_s
            if dur < 5.2:
                continue
            ep_id = f"ek_{ep['category'][:4]}_{vid}_{int(round(t_s)):04d}s"
            dst_mp4 = OUT_CLIP_DIR / f"{ep_id}.mp4"
            nf_out = slice_mp4_1080p_30fps(ffmpeg_bin, local_src, dst_mp4, t_s, dur)
            records[idx] = {
                "episode_id": ep_id,
                "clip_mp4": str(dst_mp4),
                "domain": "epic_kitchens",
                "category": ep["category"],
                "scene_or_task": ep["participant_id"],
                "video_id": vid,
                "num_frames_30fps": nf_out,
                "hops": ep["hops"],
                "seed_task_hint": " -> ".join(ep["hops"]),
                "draft_instruction": ep["instruction"],
                "draft_description": ep["description"],
            }
            print(f"  -> Sliced {ep_id}.mp4 ({nf_out}f): {ep['instruction']}", flush=True)

        shutil.rmtree(TMP_DL_DIR, ignore_errors=True)
        os.makedirs(TMP_DL_DIR, exist_ok=True)

    shutil.rmtree(TMP_DL_DIR, ignore_errors=True)
    return [r for r in records if r is not None]


def prepare_tabletop_unseen_clips(
    ffmpeg_bin: str,
    target_cont: int = 85,
    target_seq: int = 90,
) -> list[dict]:
    """
    Stratify raw monocular .mp4 clips from local unseen tabletop folders.
    Strictly touches ONLY .mp4 files and excludes all dev16 / heldout32 benchmark stems.
    """
    if not EGODEX_TEST_DIR.is_dir():
        raise FileNotFoundError(f"Missing tabletop video directory: {EGODEX_TEST_DIR}")

    excluded_stems = set()
    for split_fn in ("dev16_split.txt", "heldout32_split.txt"):
        split_path = TRACK2_ROOT / "data" / split_fn
        for line in split_path.read_text().splitlines():
            s = line.strip().removesuffix(".mp4")
            if s:
                excluded_stems.add(s)
                if s.startswith("test/"):
                    excluded_stems.add(s[len("test/"):])
                else:
                    excluded_stems.add(f"test/{s}")

    def collect_for_task_map(task_map: dict[str, str], category: str, target_count: int) -> list[dict]:
        per_task_mp4s: dict[str, list[tuple[Path, float, int]]] = {}
        for task_name in sorted(task_map.keys()):
            t_dir = EGODEX_TEST_DIR / task_name
            if not t_dir.is_dir():
                raise FileNotFoundError(f"Missing expected tabletop task folder: {t_dir}")
            valid_list = []
            for mp4 in sorted(t_dir.glob("*.mp4")):
                rel_stem = f"test/{task_name}/{mp4.stem}"
                if rel_stem in excluded_stems:
                    continue
                cap = cv2.VideoCapture(str(mp4))
                if not cap.isOpened():
                    continue
                fps = float(cap.get(cv2.CAP_PROP_FPS))
                w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
                h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
                nf = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
                cap.release()
                if abs(fps - 30.0) > 0.1 or (w, h) != (1920, 1080):
                    continue
                dur = nf / 30.0
                if dur >= 5.5:
                    valid_list.append((mp4, dur, nf))
            if valid_list:
                per_task_mp4s[task_name] = valid_list

        # Round-robin across tasks for maximal cross-task diversity
        chosen: list[tuple[str, Path, float, int]] = []
        round_idx = 0
        while len(chosen) < target_count:
            added_in_round = False
            for task_name in sorted(per_task_mp4s.keys()):
                if len(chosen) >= target_count:
                    break
                items = per_task_mp4s[task_name]
                if round_idx < len(items):
                    mp4, dur, nf = items[round_idx]
                    chosen.append((task_name, mp4, dur, nf))
                    added_in_round = True
            if not added_in_round:
                break
            round_idx += 1

        out_recs = []
        for idx, (task_name, src_mp4, dur, nf) in enumerate(chosen):
            ep_id = f"tb_{category[:4]}_{idx:03d}_{task_name}_{src_mp4.stem}"
            dst_mp4 = OUT_CLIP_DIR / f"{ep_id}.mp4"
            cached_nf = verify_1080p_30fps_mp4(dst_mp4, min_frames=150, max_frames=560)
            if cached_nf is None:
                if dst_mp4.exists() or dst_mp4.is_symlink():
                    dst_mp4.unlink()
                if dur <= 18.5:
                    os.symlink(src_mp4.resolve(), dst_mp4)
                    cached_nf = nf
                else:
                    t_s = round(min(2.5, max(0.0, (dur - 14.0) * 0.25)), 2)
                    cached_nf = slice_mp4_1080p_30fps(ffmpeg_bin, str(src_mp4), dst_mp4, t_s, 14.0)

            hint = task_map[task_name]
            out_recs.append(
                {
                    "episode_id": ep_id,
                    "clip_mp4": str(dst_mp4),
                    "domain": "tabletop_unseen",
                    "category": category,
                    "scene_or_task": task_name,
                    "video_id": f"{task_name}/{src_mp4.stem}",
                    "num_frames_30fps": int(cached_nf),
                    "hops": [],
                    "seed_task_hint": hint,
                    "draft_instruction": "",
                    "draft_description": "",
                }
            )
        return out_recs

    cont_recs = collect_for_task_map(TABLETOP_CONTAINER_TASKS, "container_appliance", target_cont)
    seq_recs = collect_for_task_map(TABLETOP_MULTI_OBJECT_TASKS, "multi_object_seq", target_seq)
    if not cont_recs or not seq_recs:
        raise RuntimeError(
            f"Tabletop curation returned empty category (container={len(cont_recs)}, multi_obj={len(seq_recs)})"
        )
    return cont_recs + seq_recs


def main() -> None:
    ffmpeg_bin = require_ffmpeg_bin()
    os.makedirs(OUT_CLIP_DIR, exist_ok=True)

    print("=== Phase 1: Curating Unseen Tabletop Monocular RGB Clips (.mp4 only) ===", flush=True)
    tb_records = prepare_tabletop_unseen_clips(ffmpeg_bin, target_cont=98, target_seq=102)
    print(
        f"Prepared {len(tb_records)} unseen tabletop clips "
        f"(container={sum(r['category']=='container_appliance' for r in tb_records)}, "
        f"multi_obj={sum(r['category']=='multi_object_seq' for r in tb_records)}).",
        flush=True,
    )

    print("\n=== Phase 2: Curating EPIC-KITCHENS-100 Multi-Hop Monocular RGB Clips ===", flush=True)
    cont_cands, seq_cands = discover_epickitchens_candidates(max_source_mb=520.0)
    ek_selected = select_epickitchens_balanced(cont_cands, seq_cands, target_cont=90, target_seq=85)
    tot_dl_mb = sum(
        {c["video_id"]: c["source_mb"] for c in ek_selected if "pre_sliced_mp4" not in c}.values()
    )
    print(
        f"Selected {len(ek_selected)} EPIC-KITCHENS clips across "
        f"{len({c['participant_id'] for c in ek_selected})} kitchens "
        f"(unique source download volume: {tot_dl_mb / 1000.0:.2f} GB).",
        flush=True,
    )
    ek_records = prepare_epickitchens_clips(ek_selected, ffmpeg_bin)

    all_records = ek_records + tb_records
    meta_path = OUT_CLIP_DIR / "candidates_meta.json"
    meta_path.write_text(json.dumps(all_records, indent=2, ensure_ascii=False))

    by_bucket: dict[tuple[str, str], int] = defaultdict(int)
    for r in all_records:
        by_bucket[(r["domain"], r["category"])] += 1
    print("\n=== Curation Summary ===", flush=True)
    print(f"Total 1920x1080@30fps monocular RGB clips: {len(all_records)}", flush=True)
    for k, v in sorted(by_bucket.items()):
        print(f"  {k[0]:18s} | {k[1]:22s} : {v}", flush=True)
    print(f"Saved candidate metadata -> {meta_path}", flush=True)


if __name__ == "__main__":
    main()
