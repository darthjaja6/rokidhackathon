#!/usr/bin/env python3
"""
Stateless Preemptible 50-Clip Micro-Batch Worker (`darthjaja6z/rokid-mono3d-multihop-3k`).

Pulls pending 50-clip candidate shards from the private HuggingFace dataset repository, runs
strictly blind monocular 3D reconstruction (`.mp4` + fixed camera intrinsics `K` only), applies
Gate 1 (3D kinematics & active-embodiment verification) and Gate 2 (observation-first VLM semantic
quality & chronological stage decomposition), exports standardized LeRobot v3 ego videos, 12-column
motion Parquets, and native `SftJSONLIterableDataset` multi-frame stage-progression supervision,
and atomically commits each completed micro-batch back to HuggingFace Hub.
"""

import argparse
from collections import defaultdict
import gc
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time

import cv2
from huggingface_hub import CommitOperationAdd, CommitOperationDelete, HfApi, hf_hub_download
import numpy as np
from PIL import Image
import pyarrow.parquet as pq
import torch
from transformers import AutoModel, AutoTokenizer

from gpu_guard import EXIT_PREEMPTED, find_external_gpu_pids, hf_call, verify_continuous_gpu_idle


IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32).reshape(1, 3, 1, 1)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32).reshape(1, 3, 1, 1)
LEASE_TTL_SEC = 2700.0  # 45 minutes


def require_ffmpeg_bin() -> str:
    exe = shutil.which("ffmpeg", path=f"{Path(sys.executable).parent}{os.pathsep}{os.environ.get('PATH', '')}")
    if exe is None:
        raise RuntimeError("ffmpeg binary not found in active Python environment or PATH")
    return exe


def compute_valid_horizon(valid_mask: np.ndarray) -> np.ndarray:
    T = len(valid_mask)
    horizon = np.full(T, -1, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        if valid_mask[t]:
            if t == T - 1 or not valid_mask[t + 1]:
                horizon[t] = 0
            else:
                horizon[t] = horizon[t + 1] + 1
    return horizon


def active_wrist_span_and_max_step(trans_w: np.ndarray, valid_mask: np.ndarray) -> tuple[float, float]:
    idx = np.where(valid_mask)[0]
    if len(idx) < 8:
        return 0.0, 0.0
    pts = trans_w[idx]
    span = float(np.linalg.norm(pts.max(axis=0) - pts.min(axis=0)))
    adj = valid_mask[:-1] & valid_mask[1:]
    if not adj.any():
        return span, 0.0
    steps = np.linalg.norm(trans_w[1:][adj] - trans_w[:-1][adj], axis=-1)
    return span, float(steps.max())


def evaluate_kinematic_gate(npz_path: Path) -> dict:
    if not npz_path.is_file():
        return {"pass": False, "reason": "missing_npz"}

    with np.load(npz_path) as d:
        c2w = d["camera_c2w"].astype(np.float64)
        T = int(len(c2w))
        lv = d["left_valid"].astype(bool)
        rv = d["right_valid"].astype(bool)
        lt = d["left_trans_w"].astype(np.float64)
        rt = d["right_trans_w"].astype(np.float64)
        for arr_name in (
            "camera_c2w", "left_trans_w", "right_trans_w",
            "left_rot_aa_w", "right_rot_aa_w", "left_theta", "right_theta",
            "left_beta", "right_beta",
        ):
            if not np.isfinite(d[arr_name]).all():
                return {"pass": False, "reason": f"non_finite_{arr_name}"}

    if T <= 48:
        return {"pass": False, "reason": f"too_short_T={T}"}

    lh = compute_valid_horizon(lv)
    rh = compute_valid_horizon(rv)
    jh = compute_valid_horizon(lv & rv)

    l_chunks = int((lh[: T - 16] >= 16).sum())
    r_chunks = int((rh[: T - 16] >= 16).sum())
    j_chunks = int((jh[: T - 16] >= 16).sum())

    l_span, l_max_step = active_wrist_span_and_max_step(lt, lv)
    r_span, r_max_step = active_wrist_span_and_max_step(rt, rv)

    if j_chunks >= 24 and l_span >= 0.08 and r_span >= 0.08 and max(l_max_step, r_max_step) <= 0.35:
        emb = "bimanual"
        active_chunks = j_chunks
    elif (
        r_chunks >= 24
        and r_span >= 0.06
        and r_max_step <= 0.35
        and (r_span >= l_span or l_chunks < 24 or l_max_step > 0.35)
    ):
        emb = "right"
        active_chunks = r_chunks
    elif l_chunks >= 24 and l_span >= 0.06 and l_max_step <= 0.35:
        emb = "left"
        active_chunks = l_chunks
    else:
        return {
            "pass": False,
            "reason": (
                f"low_coverage_or_jump(j={j_chunks},r={r_chunks}/{r_span:.2f}m/step={r_max_step:.2f},"
                f"l={l_chunks}/{l_span:.2f}m/step={l_max_step:.2f})"
            ),
        }

    return {
        "pass": True,
        "num_frames": T,
        "embodiment": emb,
        "active_chunks": active_chunks,
        "left_span_m": round(l_span, 4),
        "right_span_m": round(r_span, 4),
    }


def sample_uniform_frames_tensor(mp4_path: str, num_frames: int = 8, image_size: int = 448) -> tuple[torch.Tensor, list[np.ndarray]]:
    cap = cv2.VideoCapture(mp4_path)
    if not cap.isOpened():
        raise RuntimeError(f"Failed to open clip for VLM QC: {mp4_path}")
    frames_bgr = []
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        frames_bgr.append(bgr)
    cap.release()
    if len(frames_bgr) < num_frames:
        raise RuntimeError(f"Clip {mp4_path} has only {len(frames_bgr)} frames (< {num_frames})")

    indices = np.linspace(0, len(frames_bgr) - 1, num_frames).round().astype(int)
    rgb_batch = []
    for idx in indices:
        rgb = cv2.cvtColor(frames_bgr[int(idx)], cv2.COLOR_BGR2RGB)
        resized = cv2.resize(rgb, (image_size, image_size), interpolation=cv2.INTER_AREA)
        rgb_batch.append(resized.astype(np.float32) / 255.0)

    arr = np.stack(rgb_batch, axis=0).transpose(0, 3, 1, 2)
    arr = (arr - IMAGENET_MEAN) / IMAGENET_STD

    key_indices = [
        int(round(0.15 * (len(frames_bgr) - 1))),
        int(round(0.50 * (len(frames_bgr) - 1))),
        int(round(0.85 * (len(frames_bgr) - 1))),
    ]
    keyframes_rgb_256 = []
    for k_idx in key_indices:
        rgb = cv2.cvtColor(frames_bgr[k_idx], cv2.COLOR_BGR2RGB)
        keyframes_rgb_256.append(cv2.resize(rgb, (256, 256), interpolation=cv2.INTER_AREA))

    return torch.from_numpy(arr), keyframes_rgb_256


def build_vlm_qc_and_stage_prompt(domain: str, seed_task_hint: str, num_frames: int = 8) -> str:
    frame_header = "\n".join([f"Frame {i + 1}: <image>" for i in range(num_frames)])
    domain_label = "home kitchen" if domain == "epic_kitchens" else "household tabletop"
    body = (
        f"You are reviewing a chronologically ordered {num_frames}-frame sequence sampled from a "
        f"first-person human manipulation video ({domain_label} setting; scene context: \"{seed_task_hint}\"). "
        f"Our goal is to curate clean multi-step manipulation demonstrations and their ordered action "
        f"stages for training a generalist vision-language-action policy.\n\n"
        f"First observe what the person's hands and objects physically do from the opening frames through "
        f"the final frames and decompose the motion into 2 or 3 chronological action stages, then rate "
        f"the demonstration quality on a 1 to 5 integer scale. Give 4 or 5 when the person purposefully "
        f"completes a coherent multi-step physical interaction with the active hands clearly visible during "
        f"the main contacts (brief natural occlusion when reaching inside an open container or closing a "
        f"door is normal). Give 1, 2, or 3 when execution stalls in prolonged mid-task hesitation without "
        f"finishing, fails due to a missed grasp or accidental drop, or keeps the core hand-object "
        f"interactions mostly obscured or out of frame.\n\n"
        f"Respond with a single JSON object containing five keys in this exact order: \"observation\" "
        f"(one concise objective sentence of at most 25 words describing what happens across the frames), "
        f"\"stages\" (a JSON list of 2 or 3 short imperative phrases naming the ordered action stages "
        f"observed), \"score\" (integer from 1 to 5), \"instruction\" (one concise compound imperative "
        f"sentence of at most 25 words summarizing those stages in order), and \"description\" (one "
        f"concise third-person sentence of at most 25 words starting with \"The person\" summarizing that "
        f"same sequence)."
    )
    return f"{frame_header}\n{body}"


def normalize_stage_phrase(s: str) -> str:
    txt = s.strip().rstrip(".").replace("-", " ").strip()
    while "  " in txt:
        txt = txt.replace("  ", " ")
    if not txt:
        raise ValueError("Empty stage phrase")
    return txt[0].upper() + txt[1:]


def parse_vlm_json_response(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    fence = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if fence is None:
        raise ValueError(f"VLM output did not contain a JSON object: {raw_text!r}")
    json_blob = re.sub(r",\s*([\}\]])", r"\1", fence.group(0))
    try:
        obj = json.loads(json_blob)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid VLM JSON ({exc}): {raw_text!r}") from exc

    for req_key in ("observation", "stages", "score", "instruction", "description"):
        if req_key not in obj:
            raise ValueError(f"VLM JSON missing required key '{req_key}': {obj!r}")
    key_order = list(obj.keys())
    if key_order.index("observation") > key_order.index("score"):
        raise ValueError(f"VLM JSON emitted 'score' before 'observation': {obj!r}")

    raw_score = obj["score"]
    if isinstance(raw_score, bool) or not isinstance(raw_score, int) or not (1 <= raw_score <= 5):
        raise ValueError(f"VLM JSON invalid integer 'score' in 1..5: {obj!r}")

    if not isinstance(obj["stages"], list) or not obj["stages"] or not all(isinstance(s, str) for s in obj["stages"]):
        raise ValueError(f"VLM JSON 'stages' must be a non-empty list of strings: {obj!r}")
    clean_stages = [normalize_stage_phrase(s) for s in obj["stages"]]

    for str_key in ("observation", "instruction", "description"):
        if not isinstance(obj[str_key], str):
            raise ValueError(f"VLM JSON key '{str_key}' must be str: {obj!r}")

    obs = obj["observation"].strip()
    instr = obj["instruction"].strip()
    desc = obj["description"].strip()
    if not obs:
        raise ValueError(f"VLM JSON empty 'observation': {obj!r}")

    passed = (raw_score >= 4) and (2 <= len(clean_stages) <= 4)
    if passed and (len(instr.split()) < 4 or len(desc.split()) < 4):
        raise ValueError(f"VLM passed clip with underspecified instruction/description: {obj!r}")

    return {
        "pass": passed,
        "score": raw_score,
        "reason": obs,
        "stages": clean_stages,
        "instruction": instr,
        "description": desc,
    }


def build_stage_und_records(ep_id: str, instruction: str, raw_stages: list[str]) -> list[dict]:
    stages = [normalize_stage_phrase(s) for s in raw_stages]
    if len(stages) < 2:
        raise ValueError(f"Multi-hop understanding record requires >= 2 stages, got {stages!r}")

    numbered = "\n".join([f"{i + 1}. {st}" for i, st in enumerate(stages)])
    rec_decomp = {
        "image": [f"frames/{ep_id}_f0.jpg", f"frames/{ep_id}_f1.jpg", f"frames/{ep_id}_f2.jpg"],
        "conversations": [
            {
                "from": "human",
                "value": (
                    "Frame 1: <image>\nFrame 2: <image>\nFrame 3: <image>\n"
                    "Decompose the multi-step manipulation shown across these chronological first-person "
                    "frames into its overall task goal and ordered action stages."
                ),
            },
            {
                "from": "gpt",
                "value": f"Overall goal: {instruction}\nOrdered stages:\n{numbered}",
            },
        ],
    }

    if len(stages) == 2:
        prog_ans = f"Initial stage: {stages[0]}. Remaining stage to complete the goal: {stages[1]}."
    else:
        mid_str = "; ".join(stages[1:-1])
        prog_ans = (
            f"Initial stage: {stages[0]}. Mid-task stage: {mid_str}. "
            f"Remaining final stage to complete the goal: {stages[-1]}."
        )

    rec_progress = {
        "image": [f"frames/{ep_id}_f0.jpg", f"frames/{ep_id}_f1.jpg"],
        "conversations": [
            {
                "from": "human",
                "value": (
                    f"Initial view: <image>\nCurrent view: <image>\nTask goal: {instruction}\n"
                    "Track the subgoal progression from the initial view to the current view and "
                    "identify the remaining action stage needed to finish the goal."
                ),
            },
            {
                "from": "gpt",
                "value": prog_ans,
            },
        ],
    }
    return [rec_decomp, rec_progress]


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


def materialize_shard_mp4s(
    shard_obj: dict,
    hf_dataset_repo: str,
    clips_dir: Path,
    ffmpeg_bin: str,
    remote_files: set[str],
) -> list[dict]:
    clips_dir.mkdir(parents=True, exist_ok=True)
    sid = int(shard_obj["shard_id"])
    stype = shard_obj["shard_type"]
    cands = shard_obj["candidates"]

    raw_tar_rel = f"raw_tabletop_shards/shard_{sid:03d}_raw.tar"
    if stype in ("seed_cached", "tabletop_unseen"):
        # Use the local source MP4 when available, otherwise fetch the staged archive from Hugging Face.
        all_local_available = all(
            Path(c["pre_sliced_local_mp4"]).is_file()
            if "pre_sliced_local_mp4" in c
            else Path(c["local_source_mp4"]).is_file()
            for c in cands
        )
        if all_local_available:
            ready = []
            for ep in cands:
                ep_id = ep["episode_id"]
                dst_mp4 = clips_dir / f"{ep_id}.mp4"
                if "pre_sliced_local_mp4" in ep:
                    os.symlink(Path(ep["pre_sliced_local_mp4"]).resolve(), dst_mp4)
                    if verify_1080p_30fps_mp4(dst_mp4) is None:
                        raise RuntimeError(f"Local pre-sliced seed clip failed 1920x1080@30fps check: {dst_mp4}")
                elif ep["full_source_clip"]:
                    os.symlink(Path(ep["local_source_mp4"]).resolve(), dst_mp4)
                    if verify_1080p_30fps_mp4(dst_mp4) is None:
                        raise RuntimeError(f"Local full source clip failed 1920x1080@30fps check: {dst_mp4}")
                else:
                    slice_mp4_1080p_30fps(
                        ffmpeg_bin,
                        ep["local_source_mp4"],
                        dst_mp4,
                        float(ep["t_start"]),
                        float(ep["duration_sec"]),
                    )
                ep_c = dict(ep)
                ep_c["clip_mp4"] = str(dst_mp4)
                ready.append(ep_c)
            return ready

        if raw_tar_rel not in remote_files:
            raise FileNotFoundError(
                f"Tabletop shard {sid:03d} has neither local source .mp4s nor remote {raw_tar_rel} on {hf_dataset_repo}"
            )
        local_tar = hf_call(hf_hub_download, hf_dataset_repo, raw_tar_rel, repo_type="dataset")
        extract_dir = clips_dir / "_raw_extract"
        extract_dir.mkdir(parents=True, exist_ok=True)
        with tarfile.open(local_tar, "r") as tf:
            tf.extractall(path=extract_dir)
        ready = []
        for ep in cands:
            dst_mp4 = extract_dir / "clips" / f"{ep['episode_id']}.mp4"
            if verify_1080p_30fps_mp4(dst_mp4) is None:
                raise RuntimeError(f"Extracted raw shard clip missing or invalid 1920x1080@30fps: {dst_mp4}")
            ep_c = dict(ep)
            ep_c["clip_mp4"] = str(dst_mp4)
            ready.append(ep_c)
        return ready

    # EPIC-KITCHENS shard: download each unique source untrimmed video once into tmp_dl and slice
    by_src: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for ep in cands:
        by_src[(ep["repo"], ep["rfilename"])].append(ep)
    ready = []

    dl_dir = clips_dir.parent / "ek_dl"
    for (repo, rfile), items in by_src.items():
        dl_dir.mkdir(parents=True, exist_ok=True)
        local_src = hf_call(hf_hub_download, repo_id=repo, filename=rfile, repo_type="dataset", local_dir=str(dl_dir))
        cap = cv2.VideoCapture(local_src)
        if not cap.isOpened():
            raise RuntimeError(f"Failed to open downloaded EPIC-KITCHENS video: {local_src}")
        fps_src = float(cap.get(cv2.CAP_PROP_FPS))
        n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        cap.release()
        if fps_src <= 1.0 or n_src <= 0:
            raise RuntimeError(f"Invalid EPIC-KITCHENS video metadata in {local_src}")
        vid_dur = n_src / fps_src

        for ep in items:
            t_s = float(ep["t_start"])
            if float(ep["t_end"]) > vid_dur + 0.5:
                continue
            dur = min(float(ep["t_end"]), vid_dur) - t_s
            if dur < 5.0:
                continue
            dst_mp4 = clips_dir / f"{ep['episode_id']}.mp4"
            slice_mp4_1080p_30fps(ffmpeg_bin, local_src, dst_mp4, t_s, dur)
            ep_c = dict(ep)
            ep_c["clip_mp4"] = str(dst_mp4)
            ready.append(ep_c)
        if dl_dir.exists():
            shutil.rmtree(dl_dir)

    return ready


def inspect_remote_progress(api: HfApi, hf_dataset_repo: str, local_meta_cache: Path) -> tuple[set[int], int, set[str], set[int]]:
    local_meta_cache.mkdir(parents=True, exist_ok=True)
    remote_files = set(hf_call(api.list_repo_files, hf_dataset_repo, repo_type="dataset"))

    completed_ids: set[int] = set()
    total_passed = 0
    for rf in sorted(remote_files):
        m = re.match(r"^completed_shards/shard_(\d+)\.json$", rf)
        if not m:
            continue
        sid = int(m.group(1))
        if f"completed_shards/shard_{sid:03d}.tar" not in remote_files:
            continue
        cached_json = local_meta_cache / f"shard_{sid:03d}.json"
        if not cached_json.is_file():
            dl = hf_call(hf_hub_download, hf_dataset_repo, rf, repo_type="dataset")
            shutil.copy2(dl, cached_json)
        meta = json.loads(cached_json.read_text())
        completed_ids.add(sid)
        total_passed += int(meta["num_passed_episodes"])

    active_leased: set[int] = set()
    now = time.time()
    my_host = socket.gethostname()
    for rf in sorted(remote_files):
        m = re.match(r"^leases/shard_(\d+)\.json$", rf)
        if not m:
            continue
        sid = int(m.group(1))
        if sid in completed_ids:
            continue
        dl = hf_call(hf_hub_download, hf_dataset_repo, rf, repo_type="dataset")
        lease = json.loads(Path(dl).read_text())
        if lease.get("host") != my_host and (now - float(lease.get("ts", 0.0))) < LEASE_TTL_SEC:
            active_leased.add(sid)

    return completed_ids, total_passed, remote_files, active_leased


def main() -> None:
    parser = argparse.ArgumentParser(description="Stateless HF-backed 50-clip blind monocular 3D micro-batch worker.")
    parser.add_argument("--hf_dataset_repo", type=str, default="darthjaja6z/rokid-mono3d-multihop-3k")
    parser.add_argument("--track2_root", type=str, default=str(Path.home() / "gpu-workspace/track2_monocular3d"))
    parser.add_argument("--mono3d_python", type=str, default=str(Path.home() / "miniconda3/envs/mono3d_t2/bin/python"))
    parser.add_argument("--vlm_path", type=str, default=str(Path.home() / "gpu-workspace/track1_beingh05/models/InternVL3_5-2B"))
    parser.add_argument("--local_npz_cache_dir", type=str, default=str(Path.home() / "gpu-workspace/track2_monocular3d/preds/mono_multihop_full"))
    parser.add_argument("--idle_samples_jsonl", type=str, default=str(Path.home() / "gpu-workspace/gpu_idle_samples.jsonl"))
    parser.add_argument("--require_idle_minutes", type=float, default=20.0)
    parser.add_argument("--yield_on_external_gpu", action="store_true")
    parser.add_argument("--target_episodes", type=int, default=3000)
    parser.add_argument("--max_shards_this_run", type=int, default=999)
    parser.add_argument("--only_shard_ids", type=str, default=None, help="Comma-separated shard IDs (e.g. for smoke test)")
    parser.add_argument("--remote_prefix", type=str, default="completed_shards")
    args = parser.parse_args()

    job_root_pid = int(os.environ.get("ROKID_JOB_ROOT_PID", str(os.getpid())))

    if args.require_idle_minutes > 0.0:
        ok_idle, reason = verify_continuous_gpu_idle(
            Path(args.idle_samples_jsonl),
            min_idle_minutes=args.require_idle_minutes,
        )
        if not ok_idle:
            print(f"[GPU Guard] Skipping run: {reason}", flush=True)
            sys.exit(EXIT_PREEMPTED)
        print(f"[GPU Guard] {reason}", flush=True)

    track2_root = Path(args.track2_root).resolve()
    if str(track2_root) not in sys.path:
        sys.path.insert(0, str(track2_root))
    from export_lerobot_v3 import build_motion_parquet_table, transcode_or_copy_ego_video

    api = HfApi()
    ffmpeg_bin = require_ffmpeg_bin()
    subbatch_script = Path(__file__).resolve().parent / "run_mono3d_subbatch.py"
    local_cache_dir = Path(args.local_npz_cache_dir)
    meta_cache_dir = Path(tempfile.gettempdir()) / "rokid_3k_completed_meta"

    idx_local = hf_call(hf_hub_download, args.hf_dataset_repo, "candidate_shards/index.json", repo_type="dataset")
    shard_index = json.loads(Path(idx_local).read_text())["shards"]
    has_local_npz_cache = local_cache_dir.is_dir() and any(local_cache_dir.glob("*.npz"))
    if not has_local_npz_cache:
        shard_index = sorted(
            shard_index,
            key=lambda e: (1 if e["shard_type"] == "seed_cached" else 0, int(e["shard_id"])),
        )
    explicit_ids = (
        {int(x.strip()) for x in args.only_shard_ids.split(",") if x.strip()}
        if args.only_shard_ids
        else None
    )

    shards_processed = 0
    while shards_processed < args.max_shards_this_run:
        if args.yield_on_external_gpu:
            ext_pids = find_external_gpu_pids(job_root_pid)
            if ext_pids:
                print(f"[PREEMPT] External GPU PIDs {ext_pids} detected; exiting cleanly.", flush=True)
                sys.exit(EXIT_PREEMPTED)

        if args.remote_prefix == "completed_shards":
            completed_ids, total_passed, remote_files, active_leased = inspect_remote_progress(
                api, args.hf_dataset_repo, meta_cache_dir
            )
            print(
                f"[Shard Worker] Progress on {args.hf_dataset_repo}: {len(completed_ids)} shards done, "
                f"{total_passed}/{args.target_episodes} dual-passed episodes.",
                flush=True,
            )
            if explicit_ids is None and total_passed >= args.target_episodes:
                print(f"[Shard Worker] Reached target >= {args.target_episodes} episodes ({total_passed}); done!", flush=True)
                return
        else:
            remote_files = set(hf_call(api.list_repo_files, args.hf_dataset_repo, repo_type="dataset"))
            completed_ids = set()
            active_leased = set()

        chosen_entry = None
        for entry in shard_index:
            sid = int(entry["shard_id"])
            if explicit_ids is not None and sid not in explicit_ids:
                continue
            if f"{args.remote_prefix}/shard_{sid:03d}.json" in remote_files:
                continue
            if sid in completed_ids or sid in active_leased:
                continue
            chosen_entry = entry
            break

        if chosen_entry is None:
            print("[Shard Worker] No pending candidate shards remaining.", flush=True)
            return

        sid = int(chosen_entry["shard_id"])
        t_shard0 = time.perf_counter()

        # Publish lightweight lease when running on main completed_shards prefix
        if args.remote_prefix == "completed_shards":
            lease_payload = {"shard_id": sid, "host": socket.gethostname(), "ts": time.time()}
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as lf:
                json.dump(lease_payload, lf)
                lease_tmp = lf.name
            try:
                hf_call(
                    api.upload_file,
                    path_or_fileobj=lease_tmp,
                    path_in_repo=f"leases/shard_{sid:03d}.json",
                    repo_id=args.hf_dataset_repo,
                    repo_type="dataset",
                    commit_message=f"Claim lease on shard_{sid:03d}",
                )
            finally:
                os.unlink(lease_tmp)

        shard_json_local = hf_call(hf_hub_download, args.hf_dataset_repo, chosen_entry["path"], repo_type="dataset")
        shard_obj = json.loads(Path(shard_json_local).read_text())
        if explicit_ids is not None and os.environ.get("ROKID_SMOKE_MAX_CLIPS"):
            shard_obj["candidates"] = shard_obj["candidates"][: int(os.environ["ROKID_SMOKE_MAX_CLIPS"])]

        print(
            f"\n=== Processing shard_{sid:03d} ({shard_obj['shard_type']}, {len(shard_obj['candidates'])} clips) ===",
            flush=True,
        )

        safe_prefix = args.remote_prefix.strip("/").replace("/", "_")
        npz_dir = Path(tempfile.gettempdir()) / f"rokid_npz_stage_{safe_prefix}_{sid:03d}"
        npz_dir.mkdir(parents=True, exist_ok=True)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            clips_dir = tmp_root / "clips"

            ready_cands = materialize_shard_mp4s(
                shard_obj=shard_obj,
                hf_dataset_repo=args.hf_dataset_repo,
                clips_dir=clips_dir,
                ffmpeg_bin=ffmpeg_bin,
                remote_files=remote_files,
            )

            # Reuse any already-computed blind monocular .npz predictions on local disk
            reused_npz = 0
            for ep in ready_cands:
                dst_npz = npz_dir / f"{ep['episode_id']}.npz"
                cached_npz = local_cache_dir / f"{ep['episode_id']}.npz"
                if not dst_npz.is_file() and cached_npz.is_file():
                    shutil.copy2(cached_npz, dst_npz)
                    reused_npz += 1
            if reused_npz:
                print(f"  [Cache] Reused {reused_npz}/{len(ready_cands)} pre-computed blind .npz files.", flush=True)

            jobs_json = tmp_root / "mono3d_jobs.json"
            jobs_json.write_text(json.dumps(ready_cands, indent=2, ensure_ascii=False))

            sub_cmd = [
                args.mono3d_python,
                str(subbatch_script),
                "--track2_root", str(track2_root),
                "--jobs_json", str(jobs_json),
                "--out_dir", str(npz_dir),
                "--job_root_pid", str(job_root_pid),
            ]
            if args.yield_on_external_gpu:
                sub_cmd.append("--yield_on_external_gpu")

            sub_proc = subprocess.run(sub_cmd)
            if sub_proc.returncode == EXIT_PREEMPTED:
                sys.exit(EXIT_PREEMPTED)
            if sub_proc.returncode != 0:
                raise RuntimeError(f"run_mono3d_subbatch.py exited with code {sub_proc.returncode} on shard_{sid:03d}")

            # Gate 1: 3D Kinematics & Active Embodiment
            kin_passed = []
            kin_rejected = 0
            for ep in ready_cands:
                kin = evaluate_kinematic_gate(npz_dir / f"{ep['episode_id']}.npz")
                if kin["pass"]:
                    ep_c = dict(ep)
                    ep_c["kinematics"] = kin
                    kin_passed.append(ep_c)
                else:
                    kin_rejected += 1

            print(
                f"  [Gate 1: 3D Kinematics] {len(kin_passed)}/{len(ready_cands)} passed (rejected={kin_rejected}).",
                flush=True,
            )

            # Gate 2: Observation-First VLM Semantic QC & Stage Grounding
            dual_passed = []
            vlm_rejected = 0
            vlm_format_rejected = 0
            keyframes_by_ep: dict[str, list[np.ndarray]] = {}

            if kin_passed:
                max_format_rejects = min(max(2, len(kin_passed) // 10), (len(kin_passed) - 1) // 2)
                has_sm80 = torch.cuda.get_device_capability()[0] >= 8
                vlm_dtype = torch.bfloat16 if has_sm80 else torch.float16
                use_fa2 = has_sm80
                tokenizer = AutoTokenizer.from_pretrained(args.vlm_path, trust_remote_code=True, use_fast=False)
                vlm_model = AutoModel.from_pretrained(
                    args.vlm_path,
                    torch_dtype=vlm_dtype,
                    use_flash_attn=use_fa2,
                    low_cpu_mem_usage=True,
                    trust_remote_code=True,
                ).eval().cuda()
                gen_cfg = {"max_new_tokens": 360, "do_sample": False, "no_repeat_ngram_size": 16}

                for ep in kin_passed:
                    if args.yield_on_external_gpu:
                        ext_pids = find_external_gpu_pids(job_root_pid)
                        if ext_pids:
                            print(f"[PREEMPT] External GPU PIDs {ext_pids} detected during VLM QC; yielding.", flush=True)
                            del vlm_model
                            del tokenizer
                            gc.collect()
                            torch.cuda.empty_cache()
                            sys.exit(EXIT_PREEMPTED)

                    ep_id = ep["episode_id"]
                    pix_cpu, kf_rgb = sample_uniform_frames_tensor(ep["clip_mp4"], num_frames=8)
                    pix = pix_cpu.to(device="cuda", dtype=vlm_dtype)
                    prompt = build_vlm_qc_and_stage_prompt(ep["domain"], ep["seed_task_hint"], num_frames=8)
                    with torch.no_grad():
                        raw_resp = vlm_model.chat(
                            tokenizer,
                            pix,
                            prompt,
                            dict(gen_cfg),
                            num_patches_list=[1] * 8,
                        )
                    try:
                        vlm_res = parse_vlm_json_response(raw_resp)
                    except ValueError as exc:
                        vlm_format_rejected += 1
                        vlm_rejected += 1
                        print(f"  [VLM FORMAT REJECT] {ep_id}: {exc}", flush=True)
                        if vlm_format_rejected > max_format_rejects:
                            raise RuntimeError(
                                f"Aborting shard_{sid:03d}: VLM JSON/schema failures ({vlm_format_rejected}/"
                                f"{len(kin_passed)}) exceeded threshold {max_format_rejects}"
                            ) from exc
                        continue

                    if vlm_res["pass"]:
                        stages = ep["hops"] if (ep["domain"] == "epic_kitchens" and len(ep["hops"]) >= 2) else vlm_res["stages"]
                        instr = ep["draft_instruction"].strip() or vlm_res["instruction"]
                        desc = ep["draft_description"].strip() or vlm_res["description"]
                        ep_out = dict(ep)
                        ep_out["vlm_score"] = int(vlm_res["score"])
                        ep_out["vlm_observation"] = vlm_res["reason"]
                        ep_out["final_stages"] = stages
                        ep_out["final_instruction"] = instr
                        ep_out["final_description"] = desc
                        keyframes_by_ep[ep_id] = kf_rgb
                        dual_passed.append(ep_out)
                    else:
                        vlm_rejected += 1

                del vlm_model
                del tokenizer
                gc.collect()
                torch.cuda.empty_cache()

            print(
                f"  [Gate 2: VLM Semantic QC] {len(dual_passed)}/{len(kin_passed)} passed "
                f"(rejected={vlm_rejected}, format_rejected={vlm_format_rejected}).",
                flush=True,
            )
            if not dual_passed:
                raise RuntimeError(f"0 episodes passed dual QC in shard_{sid:03d}")

            # Package LeRobot v3 standardized ego .mp4, 12-col motion .parquet, and native und_loss records
            bundle_dir = tmp_root / "bundle"
            (bundle_dir / "videos").mkdir(parents=True, exist_ok=True)
            (bundle_dir / "data").mkdir(parents=True, exist_ok=True)
            (bundle_dir / "frames").mkdir(parents=True, exist_ok=True)

            episode_entries = []
            und_lines = []

            for ep in dual_passed:
                ep_id = ep["episode_id"]
                dst_vid = bundle_dir / "videos" / f"{ep_id}.mp4"
                dst_pq = bundle_dir / "data" / f"{ep_id}.parquet"

                with np.load(npz_dir / f"{ep_id}.npz") as npz:
                    npz_dict = {k: npz[k] for k in npz.files}

                n_vid = transcode_or_copy_ego_video(ep["clip_mp4"], str(dst_vid))
                table = build_motion_parquet_table(npz_dict)
                if len(table) != n_vid:
                    raise RuntimeError(f"Video/Parquet frame mismatch on {ep_id}: video={n_vid}, parquet={len(table)}")
                pq.write_table(table, dst_pq)

                for kf_i, rgb_256 in enumerate(keyframes_by_ep[ep_id]):
                    Image.fromarray(rgb_256).save(
                        bundle_dir / "frames" / f"{ep_id}_f{kf_i}.jpg",
                        format="JPEG",
                        quality=92,
                    )

                for urec in build_stage_und_records(ep_id, ep["final_instruction"], ep["final_stages"]):
                    und_lines.append(json.dumps(urec, ensure_ascii=False))

                episode_entries.append(
                    {
                        "episode_id": ep_id,
                        "domain": ep["domain"],
                        "category": ep["category"],
                        "scene_or_task": ep["scene_or_task"],
                        "num_frames": int(len(table)),
                        "embodiment": ep["kinematics"]["embodiment"],
                        "active_chunks": int(ep["kinematics"]["active_chunks"]),
                        "vlm_score": int(ep["vlm_score"]),
                        "vlm_observation": ep["vlm_observation"],
                        "stages": ep["final_stages"],
                        "instruction": ep["final_instruction"],
                        "description": ep["final_description"],
                    }
                )

            (bundle_dir / "und_records.jsonl").write_text("\n".join(und_lines) + "\n", encoding="utf-8")

            shard_summary = {
                "shard_id": sid,
                "shard_type": shard_obj["shard_type"],
                "num_input_candidates": len(shard_obj["candidates"]),
                "num_materialized_clips": len(ready_cands),
                "num_kinematic_passed": len(kin_passed),
                "num_passed_episodes": len(episode_entries),
                "num_und_records": len(und_lines),
                "elapsed_sec": round(time.perf_counter() - t_shard0, 2),
                "host": socket.gethostname(),
                "episodes": episode_entries,
            }
            summary_json_path = bundle_dir / "shard_summary.json"
            summary_json_path.write_text(json.dumps(shard_summary, indent=2, ensure_ascii=False), encoding="utf-8")

            tar_out = tmp_root / f"shard_{sid:03d}.tar"
            with tarfile.open(tar_out, "w") as tf:
                for sub_name in ("videos", "data", "frames", "und_records.jsonl", "shard_summary.json"):
                    tf.add(bundle_dir / sub_name, arcname=sub_name)

            commit_ops = [
                CommitOperationAdd(
                    path_in_repo=f"{args.remote_prefix}/shard_{sid:03d}.tar",
                    path_or_fileobj=str(tar_out),
                ),
                CommitOperationAdd(
                    path_in_repo=f"{args.remote_prefix}/shard_{sid:03d}.json",
                    path_or_fileobj=str(summary_json_path),
                ),
            ]
            lease_rel = f"leases/shard_{sid:03d}.json"
            if args.remote_prefix == "completed_shards" and hf_call(
                api.file_exists, args.hf_dataset_repo, lease_rel, repo_type="dataset"
            ):
                commit_ops.append(CommitOperationDelete(path_in_repo=lease_rel))

            hf_call(
                api.create_commit,
                repo_id=args.hf_dataset_repo,
                repo_type="dataset",
                operations=commit_ops,
                commit_message=f"Commit {args.remote_prefix}/shard_{sid:03d} ({len(episode_entries)} episodes)",
            )
            if args.remote_prefix == "completed_shards":
                meta_cache_dir.mkdir(parents=True, exist_ok=True)
                shutil.copy2(summary_json_path, meta_cache_dir / f"shard_{sid:03d}.json")

            shutil.rmtree(npz_dir)

            print(
                f"=== Committed {args.remote_prefix}/shard_{sid:03d} ({len(episode_entries)} passed episodes, "
                f"{len(und_lines)} und QA pairs) in {shard_summary['elapsed_sec']:.1f}s ===",
                flush=True,
            )

        shards_processed += 1


if __name__ == "__main__":
    main()
