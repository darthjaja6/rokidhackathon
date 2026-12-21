#!/usr/bin/env python3
"""
Pure-CPU Stateless Candidate Pool & General Spatial Grounding Builder for 3,000-Episode Scaling.

Executes two strictly CPU-only initialization steps and pushes all artifacts to the private
HuggingFace dataset repository (`darthjaja6z/rokid-mono3d-multihop-3k`):
  1. `und_general_spatial/und_general_spatial.tar`: 4,000 visual-spatial grounding and scene
     understanding multi-turn image-text conversations formatted for Being-H0.5's native
     `SftJSONLIterableDataset` (`und_loss`), extracted from `remyxai/VQASynth_SpaceLLaVA`.
  2. `candidate_shards/shard_000..076.json` (~3,850 strictly blind-monocular RGB `.mp4`
     candidates in 50-clip micro-batches, balanced across EPIC-KITCHENS-100 and unseen household
     tabletop tasks, and across container/appliance vs. sequential multi-object structures), plus
     `raw_tabletop_shards/shard_XXX_raw.tar` (`.mp4`-only slices, zero `.hdf5` access, strictly
     excluding all 48 `dev16_split.txt` + `heldout32_split.txt` evaluation stems) so any
     stateless remote or Colab worker can pull and reconstruct shards independently.
"""

import argparse
from collections import defaultdict
import csv
import io
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tarfile
import tempfile

import cv2
from huggingface_hub import HfApi, hf_hub_download
from PIL import Image
import pyarrow.parquet as pq


SPATIAL_KEYWORDS = (
    "left", "right", "above", "below", "front", "behind", "back of", "between",
    "next to", "near", "far", "closer", "further", "higher", "lower", "taller",
    "shorter", "wider", "smaller", "larger", "inside", "on top", "under",
    "distance", "meter", "centimeter", "inches", "feet", "side", "corner",
    "shelf", "table", "counter", "drawer", "cabinet", "container", "box",
)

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

TABLETOP_CONTAINER_TASKS = {
    "add_remove_lid": "container body and fitted lid",
    "assemble_disassemble_furniture_bench_drawer": "furniture drawer housing and sliding drawer component",
    "charge_uncharge_airpods": "hinged wireless earbud charging case and cable or earbuds",
    "charge_uncharge_device": "electronic device port and charging connector",
    "insert_dump_blocks": "open storage container and multiple toy blocks",
    "insert_remove_airpods": "wireless earbuds and hinged charging case",
    "insert_remove_bagging": "flexible bag opening and household items",
    "insert_remove_drawer": "tabletop drawer enclosure and interior items",
    "insert_remove_furniture_bench_cabinet": "cabinet enclosure door and interior part",
    "insert_remove_plug_socket": "electrical plug and socket outlet",
    "insert_remove_shirt_in_tube": "cylindrical storage tube and folded shirt",
    "insert_remove_tennis_ball": "cylindrical ball canister and tennis balls",
    "insert_remove_usb": "USB connector and device port",
    "insert_remove_utensils": "utensil organizer compartment and kitchen utensils",
    "load_dispense_ice": "ice dispenser compartment, ice cubes, and cup",
    "lock_unlock_key": "metal key and lock cylinder",
    "open_close_insert_remove_box": "storage box with lid and interior object",
    "open_close_insert_remove_case": "hinged storage case and small item",
    "open_close_insert_remove_tupperware": "tupperware container, snap lid, and interior item",
    "put_in_take_out_glasses": "eyeglasses and hinged glasses case",
    "screw_unscrew_bottle_cap": "bottle body and threaded screw cap",
    "sleeve_unsleeve_cards": "protective card sleeves and cards",
    "slot_batteries": "battery compartment slots and cylindrical batteries",
    "stock_unstock_fridge": "refrigerator compartment and food or drink items",
    "wrap": "wrapping sheet and object on table",
    "wrap_unwrap_food": "flexible food wrap and food item on table",
    "zip_unzip_bag": "zippered bag and interior items",
    "zip_unzip_case": "zippered pouch or case",
}

TABLETOP_MULTI_OBJECT_TASKS = {
    "arrange_topple_dominoes": "multiple domino tiles arranged on a table",
    "assemble_disassemble_furniture_bench_chair": "toy chair parts assembled or disassembled on a bench",
    "assemble_disassemble_furniture_bench_desk": "miniature desk components assembled on a table",
    "assemble_disassemble_furniture_bench_lamp": "lamp base, stem, and shade components",
    "assemble_disassemble_furniture_bench_square_table": "tabletop surface and four table legs",
    "assemble_disassemble_furniture_bench_stool": "stool seat and leg components",
    "assemble_disassemble_legos": "multiple interlocking lego bricks",
    "assemble_disassemble_soft_legos": "large soft interlocking building blocks",
    "assemble_disassemble_structures": "structural building pieces on a tabletop",
    "assemble_disassemble_tiles": "magnetic geometric building tiles",
    "assemble_jenga": "wooden jenga blocks stacked into a tower",
    "basic_fold": "cloth garment folded in sequential steps on a table",
    "basic_pick_place": "household tabletop objects picked and placed across targets",
    "boil_serve_egg": "cooking pot, egg, utensil, and serving plate",
    "build_unstack_lego": "stack of interlocking toy blocks",
    "clean_cups": "drinking cups and cleaning sponge",
    "clean_surface": "cleaning cloth, spray or tool, and table surface",
    "clean_tableware": "plates, bowls, and cleaning sponge",
    "clip_unclip_papers": "stack of papers and binder or paper clips",
    "deal_gather_cards": "multiple playing cards dealt and gathered on a table",
    "declutter_desk": "scattered desk accessories organized into place",
    "fold_stack_unstack_unfold_cloths": "multiple folded cloths stacked or unfolded",
    "fold_unfold_paper_basic": "sheet of paper folded and creased sequentially",
    "fry_bread": "pan, spatula, bread slice, and plate",
    "fry_egg": "frying pan, spatula, and egg",
    "gather_roll_dice": "multiple dice gathered and rolled on a tabletop",
    "insert_remove_bookshelf": "multiple books arranged on a tabletop shelf",
    "insert_remove_cups_from_rack": "drinking cups and tabletop cup rack",
    "insert_remove_furniture_bench_round_table": "round tabletop and base support parts",
    "make_sandwich": "bread slices and sandwich fillings layered on a plate",
    "measure_objects": "measuring tape or ruler and tabletop objects",
    "paint_clean_brush": "paintbrush, water cup, palette, and work surface",
    "peel_place_sticker": "backing sheet and adhesive stickers placed onto target",
    "pick_place_food": "food items transferred between containers and plates",
    "pick_up_and_put_down_case_or_bag": "portable case or bag repositioned on a surface",
    "play_mancala": "wooden mancala board and small stones moved across pits",
    "play_reset_connect_four": "vertical grid frame and colored discs",
    "pour": "pitcher or bottle and target cup or bowl",
    "put_away_set_up_board_game": "board game pieces, cards, and game box",
    "put_toothpaste_on_toothbrush": "toothpaste tube, cap, and toothbrush",
    "scoop_dump_ice": "scoop tool, ice cubes, and vessels",
    "screw_unscrew_allen_fixture": "allen hex key, threaded bolts, and fixture",
    "screw_unscrew_fingers_fixture": "threaded fasteners and tabletop fixture",
    "set_up_clean_up_chessboard": "chessboard and multiple chess pieces",
    "setup_cleanup_table": "plates, cups, and utensils arranged on a table",
    "sort_beads": "colored beads sorted across compartments",
    "stack": "multiple stackable objects arranged vertically",
    "stack_remove_jenga": "wooden blocks extracted and restacked on a tower",
    "stack_unstack_bowls": "multiple bowls stacked and separated sequentially",
    "stack_unstack_cups": "multiple cups nested and unstacked sequentially",
    "stack_unstack_plates": "multiple plates stacked and unstacked sequentially",
    "stack_unstack_tupperware": "multiple tupperware containers stacked on a table",
    "staple_paper": "paper sheets aligned and stapled with a stapler",
    "sweep_dustpan": "hand brush, dustpan, and tabletop debris",
    "thread_unthread_bead_necklace": "string cord and perforated beads",
    "throw_collect_objects": "multiple small objects collected into a receptacle",
    "use_chopsticks": "chopsticks transferring small items between bowls",
    "vertical_pick_place": "objects lifted and placed onto elevated supports",
    "wash_fruit": "fruit pieces rinsed and transferred across bowls",
    "wash_kitchen_dishes": "kitchen dishes, sponge, and rack",
    "wash_put_away_dishes": "tableware dishes cleaned and placed onto a drying rack",
    "wipe_kitchen_surfaces": "cleaning cloth wiping counter surfaces and moving items",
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


def verify_1080p_30fps_mp4(mp4_path: Path, min_frames: int = 145, max_frames: int = 620) -> int | None:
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


def build_and_push_spatial_und(api: HfApi, hf_dataset_repo: str, target_samples: int = 4000) -> None:
    existing = set(api.list_repo_files(hf_dataset_repo, repo_type="dataset"))
    if "und_general_spatial/und_general_spatial.tar" in existing and "und_general_spatial/summary.json" in existing:
        print("[Spatial Und] und_general_spatial.tar already present on HF Hub; skipping.", flush=True)
        return

    print(f"[Spatial Und] Curating {target_samples} spatial grounding conversations from VQASynth_SpaceLLaVA...", flush=True)
    candidates = []
    for shard_idx in (0, 1):
        p_rel = f"data/train-{shard_idx:05d}-of-00005.parquet"
        lp = hf_hub_download("remyxai/VQASynth_SpaceLLaVA", p_rel, repo_type="dataset")
        table = pq.read_table(lp)
        for row_i, row in enumerate(table.to_pylist()):
            imgs = row["images"]
            msgs = row["messages"]
            if not imgs or not msgs or not imgs[0].get("bytes"):
                continue
            convs = []
            spatial_hits = 0
            total_chars = 0
            valid_turns = True
            for turn_idx in range(0, min(len(msgs) - 1, 6), 2):
                u_msg, a_msg = msgs[turn_idx], msgs[turn_idx + 1]
                if u_msg["role"] != "user" or a_msg["role"] != "assistant":
                    valid_turns = False
                    break
                u_text = " ".join(
                    (c["text"] or "").replace("<image>", "").strip()
                    for c in u_msg["content"]
                    if c.get("text")
                ).strip()
                a_text = " ".join(
                    (c["text"] or "").replace("<image>", "").strip()
                    for c in a_msg["content"]
                    if c.get("text")
                ).strip()
                if not u_text or not a_text:
                    valid_turns = False
                    break
                low_blob = f"{u_text} {a_text}".lower()
                if any(kw in low_blob for kw in SPATIAL_KEYWORDS):
                    spatial_hits += 1
                total_chars += len(u_text) + len(a_text)
                if len(convs) == 0:
                    convs.append({"from": "human", "value": f"<image>\n{u_text}"})
                else:
                    convs.append({"from": "human", "value": u_text})
                convs.append({"from": "gpt", "value": a_text})

            if not valid_turns or not convs or total_chars > 2400 or total_chars < 20:
                continue
            candidates.append((spatial_hits, f"s{shard_idx}_{row_i:05d}", imgs[0]["bytes"], convs))

    rng = random.Random(42)
    rng.shuffle(candidates)
    candidates.sort(key=lambda x: -x[0])
    chosen = candidates[:target_samples]
    if len(chosen) < target_samples:
        raise RuntimeError(f"Found only {len(chosen)} valid SpaceLLaVA samples (< {target_samples})")

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_root = Path(tmpdir)
        img_dir = tmp_root / "spatial_images"
        img_dir.mkdir(parents=True, exist_ok=True)
        jsonl_path = tmp_root / "general_spatial_und.jsonl"

        spatial_positive = 0
        with open(jsonl_path, "w", encoding="utf-8") as jf:
            for out_idx, (sp_hits, tag_id, raw_bytes, convs) in enumerate(chosen):
                rel_img = f"spatial_images/sp_{out_idx:05d}_{tag_id}.jpg"
                pil_img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
                pil_img = pil_img.resize((256, 256), Image.Resampling.BICUBIC)
                pil_img.save(tmp_root / rel_img, format="JPEG", quality=92)
                img_tags = sum(c["value"].count("<image>") for c in convs)
                if img_tags != 1:
                    raise RuntimeError(f"Expected exact 1 <image> tag in spatial sample {rel_img}, got {img_tags}")
                if sp_hits > 0:
                    spatial_positive += 1
                rec = {"image": rel_img, "conversations": convs}
                jf.write(json.dumps(rec, ensure_ascii=False) + "\n")

        tar_path = tmp_root / "und_general_spatial.tar"
        with tarfile.open(tar_path, "w") as tf:
            tf.add(jsonl_path, arcname="general_spatial_und.jsonl")
            tf.add(img_dir, arcname="spatial_images")

        summary = {
            "num_conversations": len(chosen),
            "spatial_keyword_conversations": spatial_positive,
            "image_resolution": [256, 256],
            "source_dataset": "remyxai/VQASynth_SpaceLLaVA",
        }
        sum_path = tmp_root / "summary.json"
        sum_path.write_text(json.dumps(summary, indent=2))

        api.upload_file(
            path_or_fileobj=str(tar_path),
            path_in_repo="und_general_spatial/und_general_spatial.tar",
            repo_id=hf_dataset_repo,
            repo_type="dataset",
            commit_message=f"Upload {len(chosen)} general spatial grounding samples",
        )
        api.upload_file(
            path_or_fileobj=str(sum_path),
            path_in_repo="und_general_spatial/summary.json",
            repo_id=hf_dataset_repo,
            repo_type="dataset",
            commit_message="Upload general spatial grounding summary",
        )
    print(f"[Spatial Und] Uploaded {len(chosen)} samples ({spatial_positive} explicit spatial hits) to {hf_dataset_repo}.", flush=True)


def load_strict_benchmark_exclusions(track2_root: Path) -> set[str]:
    excluded = set()
    for split_fn in ("dev16_split.txt", "heldout32_split.txt"):
        split_path = track2_root / "data" / split_fn
        if not split_path.is_file():
            raise FileNotFoundError(f"Mandatory evaluation split file missing: {split_path}")
        for line in split_path.read_text().splitlines():
            s = line.strip().removesuffix(".mp4")
            if s:
                rel = s[len("test/"):] if s.startswith("test/") else s
                excluded.add(rel)
                excluded.add(f"test/{rel}")
    if len(excluded) < 96:
        raise RuntimeError(f"Expected >= 48 excluded benchmark clips (96 stem forms), got {len(excluded) // 2}")
    return excluded


def discover_epickitchens_pool(
    annot_dir: Path,
    excluded_intervals: dict[str, list[tuple[float, float]]],
    target_cont: int = 1200,
    target_seq: int = 1200,
) -> list[dict]:
    api = HfApi()
    avail: dict[str, tuple[str, str, float]] = {}
    for repo in ("awsaf49/epic_kitchens_100", "a1raman/epic_kitchens_100"):
        info = api.dataset_info(repo, files_metadata=True)
        for sib in info.siblings:
            if sib.rfilename.lower().endswith(".mp4"):
                vid = Path(sib.rfilename).stem
                sz_mb = (sib.size or 0) / 1e6
                if 10.0 <= sz_mb <= 6500.0 and vid not in avail:
                    avail[vid] = (repo, sib.rfilename, round(sz_mb, 1))

    by_vid: dict[str, list[dict]] = defaultdict(list)
    for csv_name in ("EPIC_100_train.csv", "EPIC_100_validation.csv"):
        with open(annot_dir / csv_name, "r", encoding="utf-8") as f:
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

    used_intervals: dict[str, list[tuple[float, float]]] = defaultdict(list)
    for vid, ivs in excluded_intervals.items():
        used_intervals[vid].extend(ivs)

    def overlaps(vid: str, t0: float, t1: float) -> bool:
        for s0, s1 in used_intervals[vid]:
            if max(t0, s0) < min(t1, s1) + 0.2:
                return True
        return False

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
        i = 0
        while i < len(dedup) - 1:
            matched = False
            if i + 2 < len(dedup):
                a1, a2, a3 = dedup[i], dedup[i + 1], dedup[i + 2]
                g1 = a2["t0"] - a1["t1"]
                g2 = a3["t0"] - a2["t1"]
                t_s = max(0.0, a1["t0"] - 0.35)
                t_e = a3["t1"] + 0.35
                dur = t_e - t_s
                if not overlaps(vid, t_s, t_e) and -0.6 <= g1 <= 2.4 and -0.6 <= g2 <= 2.4 and 5.2 <= dur <= 18.5:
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
                    if p0 or p1 or p2 or p_seq:
                        hops = [a1["narration"], a2["narration"], a3["narration"]]
                        instr, desc = build_compound_texts(hops)
                        cat = "container_appliance" if (p0 or p1 or p2) else "multi_object_seq"
                        target_list = cont_cands if (p0 or p1 or p2) else seq_cands
                        ep_id = f"ek_{cat[:4]}_{vid}_{int(round(t_s)):04d}s"
                        target_list.append(
                            {
                                "episode_id": ep_id,
                                "domain": "epic_kitchens",
                                "category": cat,
                                "scene_or_task": a1["pid"],
                                "video_id": vid,
                                "repo": repo,
                                "rfilename": rfile,
                                "source_mb": sz_mb,
                                "t_start": round(t_s, 2),
                                "t_end": round(t_e, 2),
                                "duration_sec": round(dur, 2),
                                "hops": hops,
                                "seed_task_hint": " -> ".join(hops),
                                "draft_instruction": instr,
                                "draft_description": desc,
                                "hop_rank": (0, is_hd100),
                            }
                        )
                        used_intervals[vid].append((t_s, t_e))
                        matched = True

            if not matched:
                a1, a2 = dedup[i], dedup[i + 1]
                g1 = a2["t0"] - a1["t1"]
                t_s = max(0.0, a1["t0"] - 0.40)
                t_e = a2["t1"] + 0.40
                dur = t_e - t_s
                if not overlaps(vid, t_s, t_e) and -0.6 <= g1 <= 2.0 and 5.2 <= dur <= 17.5:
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
                        cat = "container_appliance" if p_cont2 else "multi_object_seq"
                        target_list = cont_cands if p_cont2 else seq_cands
                        ep_id = f"ek_{cat[:4]}_{vid}_{int(round(t_s)):04d}s"
                        target_list.append(
                            {
                                "episode_id": ep_id,
                                "domain": "epic_kitchens",
                                "category": cat,
                                "scene_or_task": a1["pid"],
                                "video_id": vid,
                                "repo": repo,
                                "rfilename": rfile,
                                "source_mb": sz_mb,
                                "t_start": round(t_s, 2),
                                "t_end": round(t_e, 2),
                                "duration_sec": round(dur, 2),
                                "hops": hops,
                                "seed_task_hint": " -> ".join(hops),
                                "draft_instruction": instr,
                                "draft_description": desc,
                                "hop_rank": (1, is_hd100),
                            }
                        )
                        used_intervals[vid].append((t_s, t_e))
            i += 1

    vid_yield: dict[str, int] = defaultdict(int)
    for c in cont_cands + seq_cands:
        vid_yield[c["video_id"]] += 1

    for lst in (cont_cands, seq_cands):
        lst.sort(
            key=lambda c: (
                round(c["source_mb"] / max(1, vid_yield[c["video_id"]]), 1),
                c["hop_rank"][0],
                c["hop_rank"][1],
                c["video_id"],
                c["t_start"],
            )
        )
        for c in lst:
            c.pop("hop_rank", None)

    picked = cont_cands[:target_cont] + seq_cands[:target_seq]
    # Group selected EPIC-KITCHENS candidates by source untrimmed video so each 50-clip shard downloads minimal MB
    picked.sort(key=lambda c: (round(c["source_mb"] / max(1, vid_yield[c["video_id"]]), 1), c["video_id"], c["t_start"]))
    return picked


def discover_tabletop_pool(
    egodex_test_dir: Path,
    excluded_stems: set[str],
    already_used_video_ids: set[str],
    target_total: int = 1600,
) -> list[dict]:
    def scan_task_map(task_map: dict[str, str], category: str) -> dict[str, list[dict]]:
        by_task: dict[str, list[dict]] = {}
        for task_name, hint in sorted(task_map.items()):
            t_dir = egodex_test_dir / task_name
            if not t_dir.is_dir():
                continue
            entries = []
            for mp4 in sorted(t_dir.glob("*.mp4")):
                vid_key = f"{task_name}/{mp4.stem}"
                if vid_key in excluded_stems or f"test/{vid_key}" in excluded_stems:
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
                if dur < 5.2:
                    continue

                windows: list[tuple[str, float, float, bool]] = []
                if vid_key in already_used_video_ids:
                    seed_end = dur if dur <= 18.5 else round(min(2.5, max(0.0, (dur - 14.0) * 0.25)), 2) + 14.0
                    t1 = round(max(seed_end + 0.5, dur * 0.5 + 0.25), 2)
                    rem = round(dur - t1, 2)
                    if rem >= 8.0:
                        windows.append(("w1", t1, round(min(13.5, rem), 2), False))
                elif dur < 17.5:
                    windows.append(("w0", 0.0, round(dur, 2), True))
                else:
                    w0_dur = round(min(13.0, dur * 0.5 - 0.25), 2)
                    windows.append(("w0", 0.0, w0_dur, False))
                    t1 = round(max(w0_dur + 0.5, dur * 0.5 + 0.25), 2)
                    rem = round(dur - t1, 2)
                    if rem >= 8.0:
                        windows.append(("w1", t1, round(min(13.5, rem), 2), False))

                for wtag, t_s, w_dur, is_full_source in windows:
                    ep_id = f"tb_{category[:4]}_{task_name}_{mp4.stem}_{wtag}"
                    entries.append(
                        {
                            "episode_id": ep_id,
                            "domain": "tabletop_unseen",
                            "category": category,
                            "scene_or_task": task_name,
                            "video_id": vid_key,
                            "local_source_mp4": str(mp4.resolve()),
                            "t_start": t_s,
                            "duration_sec": w_dur,
                            "full_source_clip": is_full_source,
                            "hops": [],
                            "seed_task_hint": hint,
                            "draft_instruction": "",
                            "draft_description": "",
                        }
                    )
            if entries:
                by_task[task_name] = entries
        return by_task

    cont_by_task = scan_task_map(TABLETOP_CONTAINER_TASKS, "container_appliance")
    seq_by_task = scan_task_map(TABLETOP_MULTI_OBJECT_TASKS, "multi_object_seq")

    def round_robin_collect(by_task: dict[str, list[dict]], limit: int) -> list[dict]:
        out = []
        r_idx = 0
        t_names = sorted(by_task.keys())
        while len(out) < limit:
            added = False
            for tn in t_names:
                if len(out) >= limit:
                    break
                if r_idx < len(by_task[tn]):
                    out.append(by_task[tn][r_idx])
                    added = True
            if not added:
                break
            r_idx += 1
        return out

    cont_list = round_robin_collect(cont_by_task, target_total // 2 + 100)
    seq_list = round_robin_collect(seq_by_task, target_total - len(cont_list) + 150)

    interleaved = []
    for i in range(max(len(cont_list), len(seq_list))):
        if i < len(cont_list):
            interleaved.append(cont_list[i])
        if i < len(seq_list):
            interleaved.append(seq_list[i])
    return interleaved[:target_total]


def stage_raw_tabletop_shard_to_hf(
    api: HfApi,
    hf_dataset_repo: str,
    shard_id: int,
    shard_candidates: list[dict],
    ffmpeg_bin: str,
    existing_remote_files: set[str],
) -> None:
    remote_tar = f"raw_tabletop_shards/shard_{shard_id:03d}_raw.tar"
    if remote_tar in existing_remote_files:
        return

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_root = Path(tmpdir)
        clips_dir = tmp_root / "clips"
        clips_dir.mkdir(parents=True, exist_ok=True)
        for ep in shard_candidates:
            ep_id = ep["episode_id"]
            dst_mp4 = clips_dir / f"{ep_id}.mp4"
            if "pre_sliced_local_mp4" in ep:
                src_p = Path(ep["pre_sliced_local_mp4"])
                if not src_p.is_file():
                    raise FileNotFoundError(f"Missing pre-sliced seed clip: {src_p}")
                shutil.copy2(src_p.resolve(), dst_mp4)
                if verify_1080p_30fps_mp4(dst_mp4) is None:
                    raise RuntimeError(f"Pre-sliced clip failed 1080p@30fps check: {src_p}")
            else:
                src_mp4 = Path(ep["local_source_mp4"])
                if not src_mp4.is_file():
                    raise FileNotFoundError(f"Missing tabletop source clip: {src_mp4}")
                if ep["full_source_clip"]:
                    shutil.copy2(src_mp4.resolve(), dst_mp4)
                    if verify_1080p_30fps_mp4(dst_mp4) is None:
                        raise RuntimeError(f"Full source clip failed 1080p@30fps check: {src_mp4}")
                else:
                    slice_mp4_1080p_30fps(
                        ffmpeg_bin,
                        str(src_mp4),
                        dst_mp4,
                        float(ep["t_start"]),
                        float(ep["duration_sec"]),
                    )

        tar_path = tmp_root / f"shard_{shard_id:03d}_raw.tar"
        with tarfile.open(tar_path, "w") as tf:
            tf.add(clips_dir, arcname="clips")

        api.upload_file(
            path_or_fileobj=str(tar_path),
            path_in_repo=remote_tar,
            repo_id=hf_dataset_repo,
            repo_type="dataset",
            commit_message=f"Stage raw .mp4 clips for tabletop shard_{shard_id:03d}",
        )
    print(f"[Raw Shard Upload] Uploaded {remote_tar} ({len(shard_candidates)} .mp4 clips).", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build 3,000-scale blind monocular shard plan & general spatial SFT on CPU.")
    parser.add_argument("--track2_root", type=str, default=str(Path.home() / "gpu-workspace/track2_monocular3d"))
    parser.add_argument("--hf_dataset_repo", type=str, default="darthjaja6z/rokid-mono3d-multihop-3k")
    parser.add_argument("--shard_size", type=int, default=50)
    parser.add_argument("--spatial_samples", type=int, default=4000)
    parser.add_argument("--stage_raw_tabletop_tars", action="store_true")
    args = parser.parse_args()

    api = HfApi()
    track2_root = Path(args.track2_root).resolve()
    ffmpeg_bin = require_ffmpeg_bin()

    # Step 1: General Spatial Grounding SFT package
    build_and_push_spatial_und(api, args.hf_dataset_repo, target_samples=args.spatial_samples)

    # Step 2: Check or construct deterministic 50-clip candidate shards
    existing_remote = set(api.list_repo_files(args.hf_dataset_repo, repo_type="dataset"))
    excluded_stems = load_strict_benchmark_exclusions(track2_root)

    # Seed shards 000..006 with existing already-reconstructed clips on disk so we reuse 320+ blind .npz predictions
    seed_clips: list[dict] = []
    used_ek_intervals: dict[str, list[tuple[float, float]]] = defaultdict(list)
    used_tb_vids: set[str] = set()

    prev_cands_path = track2_root / "data/mono_multihop_clips/candidates_meta.json"
    prev_pred_dir = track2_root / "preds/mono_multihop_full"
    if prev_cands_path.is_file():
        for rec in json.loads(prev_cands_path.read_text()):
            ep_id = rec["episode_id"]
            mp4_p = Path(rec["clip_mp4"])
            if not (prev_pred_dir / f"{ep_id}.npz").is_file() or not mp4_p.exists():
                continue
            if rec["domain"] == "tabletop_unseen":
                if rec["video_id"] in excluded_stems or f"test/{rec['video_id']}" in excluded_stems:
                    raise RuntimeError(f"Benchmark contamination detected in seed clip: {rec['video_id']}")
                used_tb_vids.add(rec["video_id"])
            else:
                # Pad integer-quantized t_start suffix (`..._0123s`) by 0.5s on both ends to prevent rounding overlap
                t_tag = int(ep_id.rsplit("_", 1)[-1].removesuffix("s"))
                dur = rec["num_frames_30fps"] / 30.0
                used_ek_intervals[rec["video_id"]].append((max(0.0, float(t_tag) - 0.5), float(t_tag) + dur + 0.5))
            seed_clips.append(
                {
                    "episode_id": ep_id,
                    "domain": rec["domain"],
                    "category": rec["category"],
                    "scene_or_task": rec["scene_or_task"],
                    "video_id": rec["video_id"],
                    "pre_sliced_local_mp4": str(mp4_p.resolve()),
                    "hops": rec["hops"],
                    "seed_task_hint": rec["seed_task_hint"],
                    "draft_instruction": rec["draft_instruction"],
                    "draft_description": rec["draft_description"],
                }
            )

    print(f"[Plan] Loaded {len(seed_clips)} already-reconstructed blind-monocular seed clips.", flush=True)

    tb_new = discover_tabletop_pool(
        track2_root / "data/egodex_test/test",
        excluded_stems=excluded_stems,
        already_used_video_ids=used_tb_vids,
        target_total=1750,
    )
    ek_new = discover_epickitchens_pool(
        track2_root / "data/epickitchens_raw/annotations",
        excluded_intervals=used_ek_intervals,
        target_cont=1150,
        target_seq=1150,
    )
    print(
        f"[Plan] Discovered new blind-monocular candidates: tabletop={len(tb_new)}, epic_kitchens={len(ek_new)}",
        flush=True,
    )

    shards: list[dict] = []
    sz = args.shard_size

    # Pack seed clips into homogeneous shards first (000..006)
    for i in range(0, (len(seed_clips) // sz) * sz, sz):
        chunk = seed_clips[i : i + sz]
        shards.append({"shard_id": len(shards), "shard_type": "seed_cached", "candidates": chunk})

    # Pack new tabletop shards and EPIC-KITCHENS shards, then interleave 1:1
    tb_shards = [tb_new[i : i + sz] for i in range(0, (len(tb_new) // sz) * sz, sz)]
    ek_shards = [ek_new[i : i + sz] for i in range(0, (len(ek_new) // sz) * sz, sz)]

    for i in range(max(len(ek_shards), len(tb_shards))):
        if i < len(tb_shards):
            shards.append({"shard_id": len(shards), "shard_type": "tabletop_unseen", "candidates": tb_shards[i]})
        if i < len(ek_shards):
            shards.append({"shard_id": len(shards), "shard_type": "epic_kitchens", "candidates": ek_shards[i]})

    total_cands = sum(len(s["candidates"]) for s in shards)
    if total_cands < 3500:
        raise RuntimeError(f"Candidate pool too small ({total_cands} < 3500) to guarantee 3,000 dual-passed episodes")

    if "candidate_shards/index.json" not in existing_remote:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            cs_dir = tmp_root / "candidate_shards"
            cs_dir.mkdir(parents=True, exist_ok=True)
            index_entries = []
            for s in shards:
                sid = s["shard_id"]
                s_fn = f"shard_{sid:03d}.json"
                (cs_dir / s_fn).write_text(json.dumps(s, indent=2, ensure_ascii=False))
                index_entries.append(
                    {
                        "shard_id": sid,
                        "shard_type": s["shard_type"],
                        "num_candidates": len(s["candidates"]),
                        "path": f"candidate_shards/{s_fn}",
                    }
                )
            index_obj = {
                "total_shards": len(shards),
                "shard_size": sz,
                "total_candidates": total_cands,
                "target_passed_episodes": 3000,
                "shards": index_entries,
            }
            (cs_dir / "index.json").write_text(json.dumps(index_obj, indent=2))
            api.upload_folder(
                repo_id=args.hf_dataset_repo,
                repo_type="dataset",
                folder_path=str(cs_dir),
                path_in_repo="candidate_shards",
                commit_message=f"Upload {len(shards)} deterministic 50-clip candidate shards ({total_cands} clips)",
            )
        print(f"[Plan] Uploaded {len(shards)} candidate shards ({total_cands} total candidates) to HF Hub.", flush=True)
    else:
        print("[Plan] candidate_shards/index.json already present on HF Hub; keeping locked shard plan.", flush=True)
        idx_local = hf_hub_download(args.hf_dataset_repo, "candidate_shards/index.json", repo_type="dataset")
        idx_data = json.loads(Path(idx_local).read_text())
        shards = []
        for entry in idx_data["shards"]:
            sp = hf_hub_download(args.hf_dataset_repo, entry["path"], repo_type="dataset")
            shards.append(json.loads(Path(sp).read_text()))

    if args.stage_raw_tabletop_tars:
        existing_remote = set(api.list_repo_files(args.hf_dataset_repo, repo_type="dataset"))
        for s in shards:
            if s["shard_type"] in ("seed_cached", "tabletop_unseen"):
                stage_raw_tabletop_shard_to_hf(
                    api=api,
                    hf_dataset_repo=args.hf_dataset_repo,
                    shard_id=int(s["shard_id"]),
                    shard_candidates=s["candidates"],
                    ffmpeg_bin=ffmpeg_bin,
                    existing_remote_files=existing_remote,
                )


if __name__ == "__main__":
    main()
