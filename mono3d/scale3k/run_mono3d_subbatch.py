#!/usr/bin/env python3
"""
Single-Shard Subprocess Runner for Locked Blind Monocular 3D Hand Reconstruction (`pipeline_mono3d.py`).

Runs inside the `mono3d_t2` Python environment on one 50-clip micro-batch, checking for any newly
arrived external user GPU compute process before every clip (`EXIT_PREEMPTED = 75`) and releasing
100% of SLAM/Metric3D/WiLoR CUDA context memory upon subprocess exit.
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

from gpu_guard import EXIT_PREEMPTED, find_external_gpu_pids


GEOMETRIC_OBSERVABILITY_ERROR_PREFIXES = (
    "DROID-SLAM produced 0 surviving keyframes",
    "Zero valid background metric depth pixels",
    "Insufficient metric depth correspondences",
    "No valid horizontal support-plane surface normals",
    "Insufficient horizontal support-plane surface normals",
    "Failed to find coherent horizontal support-plane normal mode",
)


def atomic_write_report(report_path: Path, report: dict) -> None:
    tmp_path = report_path.with_name(f".{report_path.name}.tmp")
    tmp_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_path, report_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run blind monocular 3D reconstruction on a single shard.")
    parser.add_argument("--track2_root", type=str, required=True)
    parser.add_argument("--jobs_json", type=str, required=True)
    parser.add_argument("--out_dir", type=str, required=True)
    parser.add_argument("--job_root_pid", type=int, required=True)
    parser.add_argument("--yield_on_external_gpu", action="store_true")
    args = parser.parse_args()

    track2_root = Path(args.track2_root).resolve()
    os.environ["ROKID_TRACK2_ROOT"] = str(track2_root)
    if str(track2_root) not in sys.path:
        sys.path.insert(0, str(track2_root))

    from pipeline_mono3d import EGODEX_DEFAULT_K, Monocular3DPipeline

    jobs = json.loads(Path(args.jobs_json).read_text())
    out_root = Path(args.out_dir).resolve()
    out_root.mkdir(parents=True, exist_ok=True)
    report_path = out_root / "reconstruction_report.json"
    report: dict[str, dict] = json.loads(report_path.read_text()) if report_path.exists() else {}

    pending = [
        j for j in jobs
        if not (out_root / f"{j['episode_id']}.npz").is_file()
        and report.get(j["episode_id"], {}).get("status") != "geometric_reject"
    ]
    if not pending:
        atomic_write_report(report_path, report)
        return

    pipeline = Monocular3DPipeline()
    K = EGODEX_DEFAULT_K.copy()
    t0 = time.perf_counter()
    done_ok = 0
    geom_rejected = 0

    for idx, job in enumerate(pending):
        if args.yield_on_external_gpu:
            ext_pids = find_external_gpu_pids(args.job_root_pid)
            if ext_pids:
                print(
                    f"[PREEMPT] External GPU PIDs {ext_pids} detected before clip {idx + 1}/{len(pending)}; "
                    f"releasing VRAM immediately.",
                    flush=True,
                )
                del pipeline
                gc.collect()
                torch.cuda.empty_cache()
                sys.exit(EXIT_PREEMPTED)

        ep_id = job["episode_id"]
        mp4_path = job["clip_mp4"]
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
            report[ep_id] = {"status": "geometric_reject", "error": geom_err_msg}
            atomic_write_report(report_path, report)
            print(f"  [{idx + 1}/{len(pending)}] [GEOM REJECT] {ep_id}: {geom_err_msg}", flush=True)
            continue

        tmp_npz = out_root / f".{ep_id}.tmp.npz"
        np.savez_compressed(tmp_npz, **res)
        os.replace(tmp_npz, out_npz)
        done_ok += 1
        report[ep_id] = {
            "status": "ok",
            "num_frames": int(res["num_frames"]),
            "proc_time_sec": round(float(res["proc_time_sec"]), 3),
            "left_valid_frames": int(res["left_valid"].sum()),
            "right_valid_frames": int(res["right_valid"].sum()),
        }
        atomic_write_report(report_path, report)
        print(
            f"  [{idx + 1}/{len(pending)}] {ep_id}: {int(res['num_frames'])}f in {float(res['proc_time_sec']):.2f}s "
            f"(L={int(res['left_valid'].sum())}, R={int(res['right_valid'].sum())})",
            flush=True,
        )

    elapsed = time.perf_counter() - t0
    print(
        f"[Mono3D Subbatch] Finished {len(pending)} clips in {elapsed:.1f}s "
        f"(ok={done_ok}, geom_reject={geom_rejected}).",
        flush=True,
    )
    del pipeline
    gc.collect()
    torch.cuda.empty_cache()


if __name__ == "__main__":
    main()
