#!/usr/bin/env python3
"""
Batch Runner for Locked Blind Monocular 3D Hand Reconstruction (`pipeline_mono3d.py`).

Imports `Monocular3DPipeline` and `EGODEX_DEFAULT_K` directly from unmodified `pipeline_mono3d.py`,
executes strictly blind monocular `.mp4` + `K` inference across all curated clips in a single model
load, records any per-clip geometric observability `RuntimeError` (e.g., insufficient horizontal
support-plane normals or SLAM keyframes) explicitly in `reconstruction_report.json`, and releases
all GPU memory upon completion.
"""

import argparse
import gc
import json
import os
from pathlib import Path
import sys
import time

import numpy as np
import torch


GEOMETRIC_OBSERVABILITY_ERROR_PREFIXES = (
    "DROID-SLAM produced 0 surviving keyframes",
    "Zero valid background metric depth pixels",
    "Insufficient metric depth correspondences",
    "No valid horizontal support-plane surface normals",
    "Insufficient horizontal support-plane surface normals",
    "Failed to find coherent horizontal support-plane normal mode",
)


def main() -> None:
    parser = argparse.ArgumentParser(description="Batch runner for blind monocular 3D pipeline.")
    parser.add_argument("--track2_root", type=str, default=str(Path.home() / "gpu-workspace/track2_monocular3d"))
    parser.add_argument("--candidates_meta", type=str, required=True)
    parser.add_argument("--out_dir", type=str, required=True)
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args()

    track2_root = Path(args.track2_root).resolve()
    if str(track2_root) not in sys.path:
        sys.path.insert(0, str(track2_root))

    from pipeline_mono3d import EGODEX_DEFAULT_K, Monocular3DPipeline

    candidates = json.loads(Path(args.candidates_meta).read_text())
    out_root = Path(args.out_dir).resolve()
    os.makedirs(out_root, exist_ok=True)
    report_path = out_root / "reconstruction_report.json"

    report: dict[str, dict] = {}
    if report_path.exists() and not args.overwrite:
        report = json.loads(report_path.read_text())

    pending = []
    prev_ok = 0
    for ep in candidates:
        ep_id = ep["episode_id"]
        out_npz = out_root / f"{ep_id}.npz"
        if not args.overwrite and out_npz.exists():
            prev_ok += 1
            continue
        if not args.overwrite and report.get(ep_id, {}).get("status") == "geometric_reject":
            continue
        pending.append(ep)

    print(
        f"Blind Monocular 3D Batch: {len(pending)} pending / {len(candidates)} total clips -> {out_root}",
        flush=True,
    )
    if not pending:
        return

    pipeline = Monocular3DPipeline()
    K = EGODEX_DEFAULT_K.copy()
    t0 = time.perf_counter()
    done_ok = 0
    geom_rejected = 0

    for idx, ep in enumerate(pending):
        ep_id = ep["episode_id"]
        mp4_path = ep["clip_mp4"]
        out_npz = out_root / f"{ep_id}.npz"
        res = None
        geom_err_msg = None
        try:
            res = pipeline.process_video(str(mp4_path), K)
        except RuntimeError as exc:
            msg = str(exc)
            if not msg.startswith(GEOMETRIC_OBSERVABILITY_ERROR_PREFIXES):
                raise
            geom_err_msg = msg

        if geom_err_msg is not None:
            gc.collect()
            torch.cuda.empty_cache()
            geom_rejected += 1
            report[ep_id] = {
                "status": "geometric_reject",
                "error": geom_err_msg,
                "clip_mp4": str(mp4_path),
            }
            report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False))
            print(f"[{idx + 1}/{len(pending)}] [GEOM REJECT] {ep_id}: {geom_err_msg}", flush=True)
            continue

        np.savez_compressed(out_npz, **res)
        done_ok += 1
        report[ep_id] = {
            "status": "ok",
            "num_frames": int(res["num_frames"]),
            "proc_time_sec": round(float(res["proc_time_sec"]), 3),
            "left_valid_frames": int(res["left_valid"].sum()),
            "right_valid_frames": int(res["right_valid"].sum()),
        }
        if (idx + 1) % 10 == 0 or (idx + 1) == len(pending):
            report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False))
        print(
            f"[{idx + 1}/{len(pending)}] {ep_id}: {int(res['num_frames'])}f in {float(res['proc_time_sec']):.2f}s "
            f"(L={int(res['left_valid'].sum())}, R={int(res['right_valid'].sum())})",
            flush=True,
        )

    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False))
    elapsed = time.perf_counter() - t0
    print(
        f"Finished blind monocular 3D batch in {elapsed:.1f}s "
        f"(succeeded={done_ok}, geometric_reject={geom_rejected}). Releasing GPU VRAM...",
        flush=True,
    )
    del pipeline
    gc.collect()
    torch.cuda.empty_cache()
    if prev_ok + done_ok == 0:
        raise RuntimeError(f"0 total clips succeeded across {len(candidates)} candidates in blind monocular 3D batch")


if __name__ == "__main__":
    main()
