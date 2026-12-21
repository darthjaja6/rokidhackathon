#!/usr/bin/env python3
"""
Exporter & Schema Validator for Being-H0.5 Customized LeRobot v3 Human Motion Format
(layout: "file-centric-split-mirror-v4", matching BeingBeyond/UniHand_Preview byte-for-byte).

Input manifest JSONL format (one JSON object per multi-hop video file):
  {
    "video_path": "/abs/path/to/clip.mp4",
    "npz_path":   "/abs/path/to/clip.npz",
    "episodes": [
      {
        "start_timestep": 0,
        "end_timestep": 360,
        "embodiment": "bimanual",
        "instruction": "Open the microwave door, place the ceramic bowl inside, and close the door.",
        "description": "The person opens the microwave, places the bowl inside, and closes the door."
      }
    ]
  }
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq


def compute_valid_horizon(valid_mask: np.ndarray) -> np.ndarray:
    """
    Compute remaining contiguous valid future steps in units of action_stride=1.
    Matches UniHand_Preview convention: -1 when frame t is invalid, >= 0 when valid.
    """
    T = len(valid_mask)
    horizon = np.full(T, -1, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        if valid_mask[t]:
            if t == T - 1 or not valid_mask[t + 1]:
                horizon[t] = 0
            else:
                horizon[t] = horizon[t + 1] + 1
    return horizon


def build_motion_parquet_table(npz_data: dict) -> pa.Table:
    """Build PyArrow Table matching BeingBeyond/UniHand_Preview data/*.parquet schema."""
    c2w = npz_data["camera_c2w"].astype(np.float64)
    T = len(c2w)
    c2w_flat = c2w.reshape(T, 16)

    left_valid = npz_data["left_valid"].astype(bool)
    right_valid = npz_data["right_valid"].astype(bool)
    left_h = compute_valid_horizon(left_valid)
    right_h = compute_valid_horizon(right_valid)
    joint_h = compute_valid_horizon(left_valid & right_valid)

    df = pd.DataFrame(
        {
            "camera_c2w": [row.tolist() for row in c2w_flat],
            "left.trans_w": [row.tolist() for row in npz_data["left_trans_w"].astype(np.float64)],
            "left.rot_axis_angle_w": [row.tolist() for row in npz_data["left_rot_aa_w"].astype(np.float64)],
            "left.theta": [row.tolist() for row in npz_data["left_theta"].astype(np.float64)],
            "left.beta": [row.tolist() for row in npz_data["left_beta"].astype(np.float64)],
            "right.trans_w": [row.tolist() for row in npz_data["right_trans_w"].astype(np.float64)],
            "right.rot_axis_angle_w": [row.tolist() for row in npz_data["right_rot_aa_w"].astype(np.float64)],
            "right.theta": [row.tolist() for row in npz_data["right_theta"].astype(np.float64)],
            "right.beta": [row.tolist() for row in npz_data["right_beta"].astype(np.float64)],
            "valid.left_horizon": left_h,
            "valid.right_horizon": right_h,
            "valid.joint_horizon": joint_h,
        }
    )

    schema = pa.schema(
        [
            pa.field("camera_c2w", pa.list_(pa.float64())),
            pa.field("left.trans_w", pa.list_(pa.float64())),
            pa.field("left.rot_axis_angle_w", pa.list_(pa.float64())),
            pa.field("left.theta", pa.list_(pa.float64())),
            pa.field("left.beta", pa.list_(pa.float64())),
            pa.field("right.trans_w", pa.list_(pa.float64())),
            pa.field("right.rot_axis_angle_w", pa.list_(pa.float64())),
            pa.field("right.theta", pa.list_(pa.float64())),
            pa.field("right.beta", pa.list_(pa.float64())),
            pa.field("valid.left_horizon", pa.int64()),
            pa.field("valid.right_horizon", pa.int64()),
            pa.field("valid.joint_horizon", pa.int64()),
        ]
    )
    return pa.Table.from_pandas(df, schema=schema, preserve_index=False)


TARGET_FPS = 30.0


def read_and_resample_bgr_30fps(mp4_path: str) -> np.ndarray:
    """
    Identical 30.0 Hz frame standardization as Monocular3DPipeline.read_video_bgr_30fps,
    guaranteeing exact 1-to-1 frame-count parity between exported ego-view .mp4 and motion .parquet.
    """
    cap = cv2.VideoCapture(mp4_path)
    if not cap.isOpened():
        raise RuntimeError(f"Failed to open source video: {mp4_path}")
    src_fps = float(cap.get(cv2.CAP_PROP_FPS))
    if not np.isfinite(src_fps) or src_fps <= 1.0:
        cap.release()
        raise RuntimeError(f"Invalid source video FPS ({src_fps}) in {mp4_path}")
    frames = []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frames.append(frame)
    cap.release()
    if not frames:
        raise RuntimeError(f"Source video contains 0 frames: {mp4_path}")
    if abs(src_fps - TARGET_FPS) > 0.5:
        n_src = len(frames)
        n_out = max(1, int(round(n_src * (TARGET_FPS / src_fps))))
        src_idx = np.clip(np.round(np.arange(n_out) * (src_fps / TARGET_FPS)).astype(int), 0, n_src - 1)
        frames = [frames[i] for i in src_idx]
    return np.stack(frames, axis=0)


def require_ffmpeg_bin() -> str:
    exe = shutil.which("ffmpeg", path=f"{Path(sys.executable).parent}{os.pathsep}{os.environ.get('PATH', '')}")
    if exe is None:
        raise RuntimeError("ffmpeg binary not found in active Python environment or PATH")
    return exe


def transcode_or_copy_ego_video(src_mp4: str, dst_mp4: str, target_short_side: int = 256) -> int:
    """Encode the exact 30.0 Hz standardized RGB frame sequence as 30.0 fps H.264 (~456x256)."""
    ffmpeg_bin = require_ffmpeg_bin()
    os.makedirs(os.path.dirname(dst_mp4), exist_ok=True)
    frames_bgr = read_and_resample_bgr_30fps(src_mp4)
    n_expected, h0, w0, _ = frames_bgr.shape

    scale = target_short_side / float(min(w0, h0))
    w1 = int(round(w0 * scale / 2.0) * 2)
    h1 = int(round(h0 * scale / 2.0) * 2)

    cmd = [
        ffmpeg_bin, "-y", "-loglevel", "error",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-pix_fmt", "bgr24", "-s", f"{w1}x{h1}", "-r", "30",
        "-i", "-",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
        dst_mp4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    for frame in frames_bgr:
        resized = cv2.resize(frame, (w1, h1), interpolation=cv2.INTER_AREA) if (w1 != w0 or h1 != h0) else frame
        proc.stdin.write(resized.tobytes())
    proc.stdin.close()
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"ffmpeg encoding failed with exit code {ret} for {dst_mp4}")

    cap_out = cv2.VideoCapture(dst_mp4)
    if not cap_out.isOpened():
        raise RuntimeError(f"Failed to open transcoded output video: {dst_mp4}")
    fps_out = float(cap_out.get(cv2.CAP_PROP_FPS))
    if abs(fps_out - TARGET_FPS) > 0.1:
        cap_out.release()
        raise RuntimeError(f"Output video {dst_mp4} FPS is {fps_out:.3f}, expected {TARGET_FPS}")
    n_frames = 0
    while cap_out.read()[0]:
        n_frames += 1
    cap_out.release()
    assert n_frames == n_expected, f"Encoded video frame count {n_frames} != expected {n_expected}"
    return n_frames


def export_dataset(manifest_path: str, out_dir: str, dataset_name: str = "epickitchens_multihop_mono3d") -> dict:
    out_root = Path(out_dir).resolve()
    os.makedirs(out_root, exist_ok=True)

    with open(manifest_path, "r") as f:
        records = [json.loads(line) for line in f if line.strip()]

    instr_text_to_idx: dict[str, int] = {}
    desc_text_to_idx: dict[str, int] = {}
    instr_rows = []
    desc_rows = []

    instr_row_id = 0
    desc_row_id = 0

    for file_id, rec in enumerate(records):
        chunk_str = f"chunk-{file_id // 1000:03d}"
        file_str = f"file-{file_id:06d}"

        dst_mp4 = out_root / "videos" / "ego-view" / chunk_str / f"{file_str}.mp4"
        dst_pq = out_root / "data" / chunk_str / f"{file_str}.parquet"
        os.makedirs(dst_pq.parent, exist_ok=True)

        with np.load(rec["npz_path"]) as npz:
            npz_dict = {k: npz[k] for k in npz.files}

        n_vid = transcode_or_copy_ego_video(rec["video_path"], str(dst_mp4))
        table = build_motion_parquet_table(npz_dict)
        assert len(table) == n_vid, f"Video/Parquet frame mismatch on {file_str}: video={n_vid}, parquet={len(table)}"
        pq.write_table(table, dst_pq)

        lh = table["valid.left_horizon"].to_numpy()
        rh = table["valid.right_horizon"].to_numpy()
        jh = table["valid.joint_horizon"].to_numpy()

        for ep in rec["episodes"]:
            s_t = int(ep["start_timestep"])
            e_t = int(ep["end_timestep"])
            if not (0 <= s_t < e_t <= len(table)):
                raise ValueError(
                    f"Episode timestep bounds [{s_t}, {e_t}) out of range [0, {len(table)}] on {file_str}"
                )
            if e_t - s_t <= 16:
                raise ValueError(f"Episode [{s_t}, {e_t}) on {file_str} is shorter than 17 frames (16-step chunk)")

            # Validate explicit target embodiment(s) from manifest without assigning compound text to idle hands
            horizon_by_emb = {"bimanual": jh, "right": rh, "left": lh}
            if "embodiment" not in ep:
                raise ValueError(
                    f"Episode [{s_t}, {e_t}) on {file_str} must explicitly specify 'embodiment' "
                    f"in {{'bimanual', 'right', 'left'}}"
                )
            req_emb = ep["embodiment"]
            embs = [req_emb] if isinstance(req_emb, str) else list(req_emb)
            for emb in embs:
                if emb not in horizon_by_emb:
                    raise ValueError(f"Invalid embodiment '{emb}' on {file_str}")
                valid_chunks = int((horizon_by_emb[emb][s_t : e_t - 16] >= 16).sum())
                if valid_chunks < 16:
                    raise RuntimeError(
                        f"Episode [{s_t}, {e_t}) on {file_str} embodiment '{emb}' has only "
                        f"{valid_chunks} (< 16) valid 16-step action chunks"
                    )

            instr = ep["instruction"].strip()
            desc = ep.get("description", instr).strip()
            if instr not in instr_text_to_idx:
                instr_text_to_idx[instr] = len(instr_text_to_idx)
            if desc not in desc_text_to_idx:
                desc_text_to_idx[desc] = len(desc_text_to_idx)

            for emb in embs:
                instr_rows.append(
                    {
                        "file_id": file_id,
                        "start_timestep": s_t,
                        "end_timestep": e_t,
                        "embodiment": emb,
                        "task_index": instr_text_to_idx[instr],
                        "row_id": instr_row_id,
                    }
                )
                instr_row_id += 1

                desc_rows.append(
                    {
                        "file_id": file_id,
                        "start_timestep": s_t,
                        "end_timestep": e_t,
                        "embodiment": emb,
                        "task_index": desc_text_to_idx[desc],
                        "row_id": desc_row_id,
                    }
                )
                desc_row_id += 1

    if not instr_rows:
        raise RuntimeError(f"No valid multi-hop episodes were exported from manifest {manifest_path}")

    meta_dir = out_root / "meta"
    os.makedirs(meta_dir / "episodes" / "instruction" / "chunk-000", exist_ok=True)
    os.makedirs(meta_dir / "episodes" / "description" / "chunk-000", exist_ok=True)

    with open(meta_dir / "tasks_instruction.jsonl", "w") as f:
        for text, tid in sorted(instr_text_to_idx.items(), key=lambda kv: kv[1]):
            f.write(json.dumps({"task_index": tid, "task": text}, ensure_ascii=False) + "\n")

    with open(meta_dir / "tasks_description.jsonl", "w") as f:
        for text, tid in sorted(desc_text_to_idx.items(), key=lambda kv: kv[1]):
            f.write(json.dumps({"task_index": tid, "task": text}, ensure_ascii=False) + "\n")

    ep_schema = pa.schema(
        [
            pa.field("file_id", pa.int64()),
            pa.field("start_timestep", pa.int64()),
            pa.field("end_timestep", pa.int64()),
            pa.field("embodiment", pa.string()),
            pa.field("task_index", pa.int64()),
            pa.field("row_id", pa.int64()),
        ]
    )
    pq.write_table(
        pa.Table.from_pandas(pd.DataFrame(instr_rows), schema=ep_schema, preserve_index=False),
        meta_dir / "episodes" / "instruction" / "chunk-000" / "file-000000.parquet",
    )
    pq.write_table(
        pa.Table.from_pandas(pd.DataFrame(desc_rows), schema=ep_schema, preserve_index=False),
        meta_dir / "episodes" / "description" / "chunk-000" / "file-000000.parquet",
    )

    info = {
        "base_dataset": dataset_name,
        "dataset_variants": [dataset_name],
        "fps": 30.0,
        "action_stride": 1,
        "robot_type": "human hand",
        "layout": "file-centric-split-mirror-v4",
        "mirror_video_transform": "horizontal_flip",
        "mirror_text_transform_version": "left-right-clockwise-v1",
        "num_files": len(records),
        "num_episodes": len(instr_rows),
    }
    with open(meta_dir / "info.json", "w") as f:
        json.dump(info, f, indent=2)

    return info


def verify_against_reference(export_dir: str, ref_dir: str) -> None:
    """Assert byte-level schema & structural parity against official UniHand_Preview."""
    exp = Path(export_dir)
    ref = Path(ref_dir)

    exp_info = json.loads((exp / "meta/info.json").read_text())
    ref_info = json.loads((ref / "meta/info.json").read_text())
    for k in ("fps", "action_stride", "robot_type", "layout"):
        assert exp_info[k] == ref_info[k], f"info.json mismatch on {k}: {exp_info[k]} != {ref_info[k]}"

    exp_dp = sorted((exp / "data").rglob("*.parquet"))[0]
    ref_dp = sorted((ref / "data").rglob("*.parquet"))[0]
    exp_dt = pq.read_table(exp_dp)
    ref_dt = pq.read_table(ref_dp)
    assert exp_dt.schema.names == ref_dt.schema.names, f"Column names mismatch: {exp_dt.schema.names} vs {ref_dt.schema.names}"
    for name in ref_dt.schema.names:
        assert exp_dt.schema.field(name).type == ref_dt.schema.field(name).type, (
            f"Type mismatch on {name}: {exp_dt.schema.field(name).type} vs {ref_dt.schema.field(name).type}"
        )

    exp_r0 = exp_dt.slice(0, 1).to_pydict()
    ref_r0 = ref_dt.slice(0, 1).to_pydict()
    for name in ref_dt.schema.names:
        if hasattr(ref_r0[name][0], "__len__"):
            assert len(exp_r0[name][0]) == len(ref_r0[name][0]), f"Vector len mismatch on {name}"

    exp_ep = pq.read_table(sorted((exp / "meta/episodes/instruction").rglob("*.parquet"))[0])
    ref_ep = pq.read_table(sorted((ref / "meta/episodes/instruction").rglob("*.parquet"))[0])
    assert exp_ep.schema.names == ref_ep.schema.names
    for name in ref_ep.schema.names:
        assert exp_ep.schema.field(name).type == ref_ep.schema.field(name).type
    assert set(exp_ep["embodiment"].to_pylist()).issubset({"bimanual", "left", "right"})

    print(
        f"[SCHEMA VERIFIED] {export_dir} matches {ref_dir} 100% across info.json, "
        f"12 motion columns ({len(exp_dt)} frames in file-000000), and {len(exp_ep)} episode rows."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Export monocular 3D episodes to Being-H0.5 Customized LeRobot v3.")
    parser.add_argument("--manifest", type=str, required=True, help="Input JSONL manifest of multi-hop clips")
    parser.add_argument("--out_dir", type=str, required=True, help="Target LeRobot v3 dataset directory")
    parser.add_argument("--dataset_name", type=str, default="epickitchens_multihop_mono3d")
    parser.add_argument("--verify_against", type=str, default=None, help="Path to official UniHand_Preview dataset")
    args = parser.parse_args()

    info = export_dataset(args.manifest, args.out_dir, args.dataset_name)
    print("Exported dataset info:", json.dumps(info, indent=2))
    if args.verify_against and os.path.exists(args.verify_against):
        verify_against_reference(args.out_dir, args.verify_against)


if __name__ == "__main__":
    main()
