#!/usr/bin/env python3
"""
Stateless LeRobot v3 + Native Joint Understanding Dataset Assembler (`darthjaja6z/rokid-mono3d-multihop-3k`).

Downloads completed 50-clip micro-batch bundles (`completed_shards/shard_*.tar`) and general
visual-spatial grounding samples (`und_general_spatial/und_general_spatial.tar`) from the private
HuggingFace dataset repository, materializes:
  1. `<workspace_root>/scale3k/assembled/mono_multihop_3k_lerobot_v3` in Being-H0.5 Customized
     LeRobot v3 (`file-centric-split-mirror-v4`) format, verified against `UniHand_Preview`.
  2. `<workspace_root>/scale3k/assembled/vlm_und` (`multihop_stage_und.jsonl`,
     `general_spatial_und.jsonl`, `frames/`, `spatial_images/`) for native `SftJSONLIterableDataset`.
"""

import argparse
from collections import defaultdict
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile
import tempfile

from huggingface_hub import HfApi, hf_hub_download
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from gpu_guard import hf_call


def validate_sft_jsonl(jsonl_path: Path, image_root: Path) -> int:
    count = 0
    with open(jsonl_path, "r", encoding="utf-8") as f:
        for line_no, line in enumerate(f, start=1):
            if not line.strip():
                continue
            item = json.loads(line)
            imgs = item["image"] if isinstance(item["image"], list) else [item["image"]]
            if not imgs:
                raise ValueError(f"Empty 'image' on line {line_no} of {jsonl_path}")
            for rel_img in imgs:
                p = image_root / rel_img
                if not p.is_file() or p.stat().st_size == 0:
                    raise FileNotFoundError(f"Missing or empty image '{p}' referenced on line {line_no} of {jsonl_path}")
            convs = item["conversations"]
            if len(convs) < 2 or len(convs) % 2 != 0:
                raise ValueError(f"Invalid conversation turn count on line {line_no} of {jsonl_path}")
            tag_total = 0
            for t_i, turn in enumerate(convs):
                expected_role = "human" if t_i % 2 == 0 else "gpt"
                if turn["from"] != expected_role or not turn["value"].strip():
                    raise ValueError(f"Malformed turn {t_i} on line {line_no} of {jsonl_path}")
                if expected_role == "gpt" and "<image>" in turn["value"]:
                    raise ValueError(f"Unexpected <image> tag in assistant turn on line {line_no} of {jsonl_path}")
                tag_total += turn["value"].count("<image>")
            if tag_total != len(imgs):
                raise ValueError(
                    f"Image count ({len(imgs)}) != <image> tag count ({tag_total}) on line {line_no} of {jsonl_path}"
                )
            count += 1
    if count == 0:
        raise RuntimeError(f"0 valid SFT records in {jsonl_path}")
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description="Assemble 3,000-episode LeRobot v3 + VLM SFT datasets from HF Hub.")
    parser.add_argument("--hf_dataset_repo", type=str, default="darthjaja6z/rokid-mono3d-multihop-3k")
    parser.add_argument("--workspace_root", type=str, default=os.environ.get("ROKID_WORKSPACE_ROOT", str(Path.home() / "gpu-workspace")))
    parser.add_argument("--remote_prefix", type=str, default="completed_shards")
    parser.add_argument("--min_episodes", type=int, default=2950)
    parser.add_argument("--max_episodes", type=int, default=3150)
    parser.add_argument("--dataset_name", type=str, default="mono_multihop_3k_mono3d")
    parser.add_argument(
        "--verify_against",
        type=str,
        default=None,
        help="Optional UniHand_Preview dataset path (defaults to <workspace_root>/track1_beingh05/datasets/unihand_preview/extracted/h2o)",
    )
    parser.add_argument("--out_lerobot_dir", type=str, default=None)
    parser.add_argument("--out_vlm_dir", type=str, default=None)
    args = parser.parse_args()

    ws_root = Path(args.workspace_root).resolve()
    track2_root = ws_root / "track2_monocular3d"
    if str(track2_root) not in sys.path:
        sys.path.insert(0, str(track2_root))
    from export_lerobot_v3 import verify_against_reference

    lerobot_dir = Path(args.out_lerobot_dir) if args.out_lerobot_dir else (ws_root / "scale3k/assembled/mono_multihop_3k_lerobot_v3")
    vlm_dir = Path(args.out_vlm_dir) if args.out_vlm_dir else (ws_root / "scale3k/assembled/vlm_und")
    ref_dir = Path(args.verify_against) if args.verify_against else (ws_root / "track1_beingh05/datasets/unihand_preview/extracted/h2o")

    api = HfApi()
    remote_files = set(hf_call(api.list_repo_files, args.hf_dataset_repo, repo_type="dataset"))

    shard_ids = []
    for rf in sorted(remote_files):
        m = re.match(rf"^{re.escape(args.remote_prefix)}/shard_(\d+)\.json$", rf)
        if m:
            sid = int(m.group(1))
            if f"{args.remote_prefix}/shard_{sid:03d}.tar" in remote_files:
                shard_ids.append(sid)
    shard_ids.sort()
    if not shard_ids:
        raise RuntimeError(f"Found 0 completed shards under {args.remote_prefix}/ on {args.hf_dataset_repo}")

    if lerobot_dir.exists():
        shutil.rmtree(lerobot_dir)
    if vlm_dir.exists():
        shutil.rmtree(vlm_dir)
    lerobot_dir.mkdir(parents=True, exist_ok=True)
    (vlm_dir / "frames").mkdir(parents=True, exist_ok=True)

    # Unpack general spatial grounding SFT bundle
    spatial_tar_rel = "und_general_spatial/und_general_spatial.tar"
    if spatial_tar_rel not in remote_files:
        raise FileNotFoundError(f"Missing {spatial_tar_rel} on {args.hf_dataset_repo}")
    spatial_tar_local = hf_call(hf_hub_download, args.hf_dataset_repo, spatial_tar_rel, repo_type="dataset")
    with tarfile.open(spatial_tar_local, "r") as tf:
        tf.extractall(path=vlm_dir)

    instr_text_to_idx: dict[str, int] = {}
    desc_text_to_idx: dict[str, int] = {}
    instr_rows = []
    desc_rows = []
    stage_und_lines: list[str] = []
    domain_cat_counts: dict[str, int] = defaultdict(int)
    emb_counts: dict[str, int] = defaultdict(int)

    file_id = 0
    row_id = 0

    for sid in shard_ids:
        if file_id >= args.max_episodes:
            break
        tar_rel = f"{args.remote_prefix}/shard_{sid:03d}.tar"
        local_tar = hf_call(hf_hub_download, args.hf_dataset_repo, tar_rel, repo_type="dataset")

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            with tarfile.open(local_tar, "r") as tf:
                tf.extractall(path=tmp_root)

            summary = json.loads((tmp_root / "shard_summary.json").read_text(encoding="utf-8"))
            und_by_ep: dict[str, list[str]] = defaultdict(list)
            for raw_ln in (tmp_root / "und_records.jsonl").read_text(encoding="utf-8").splitlines():
                if not raw_ln.strip():
                    continue
                u_obj = json.loads(raw_ln)
                first_img = u_obj["image"][0] if isinstance(u_obj["image"], list) else u_obj["image"]
                # frames/<ep_id>_f0.jpg -> <ep_id>
                ep_stem = Path(first_img).stem.rsplit("_f", 1)[0]
                und_by_ep[ep_stem].append(raw_ln)

            for ep in summary["episodes"]:
                if file_id >= args.max_episodes:
                    break
                ep_id = ep["episode_id"]
                src_vid = tmp_root / "videos" / f"{ep_id}.mp4"
                src_pq = tmp_root / "data" / f"{ep_id}.parquet"
                if not src_vid.is_file() or not src_pq.is_file():
                    raise FileNotFoundError(f"Missing video or parquet for {ep_id} in shard_{sid:03d}")

                chunk_str = f"chunk-{file_id // 1000:03d}"
                file_str = f"file-{file_id:06d}"
                dst_vid = lerobot_dir / "videos" / "ego-view" / chunk_str / f"{file_str}.mp4"
                dst_pq = lerobot_dir / "data" / chunk_str / f"{file_str}.parquet"
                dst_vid.parent.mkdir(parents=True, exist_ok=True)
                dst_pq.parent.mkdir(parents=True, exist_ok=True)

                shutil.copy2(src_vid, dst_vid)
                shutil.copy2(src_pq, dst_pq)

                table = pq.read_table(dst_pq)
                n_frames = len(table)
                if n_frames != int(ep["num_frames"]):
                    raise RuntimeError(f"Parquet length mismatch on {ep_id}: {n_frames} vs {ep['num_frames']}")

                emb = ep["embodiment"]
                h_col = {"bimanual": "valid.joint_horizon", "right": "valid.right_horizon", "left": "valid.left_horizon"}[emb]
                valid_chunks = int((table[h_col].to_numpy()[: n_frames - 16] >= 16).sum())
                if valid_chunks < 24:
                    raise RuntimeError(f"Episode {ep_id} ({emb}) has only {valid_chunks} (< 24) valid 16-step chunks")

                instr = ep["instruction"].strip()
                desc = ep["description"].strip()
                if instr not in instr_text_to_idx:
                    instr_text_to_idx[instr] = len(instr_text_to_idx)
                if desc not in desc_text_to_idx:
                    desc_text_to_idx[desc] = len(desc_text_to_idx)

                instr_rows.append(
                    {
                        "file_id": file_id,
                        "start_timestep": 0,
                        "end_timestep": n_frames,
                        "embodiment": emb,
                        "task_index": instr_text_to_idx[instr],
                        "row_id": row_id,
                    }
                )
                desc_rows.append(
                    {
                        "file_id": file_id,
                        "start_timestep": 0,
                        "end_timestep": n_frames,
                        "embodiment": emb,
                        "task_index": desc_text_to_idx[desc],
                        "row_id": row_id,
                    }
                )

                for kf_i in range(3):
                    kf_src = tmp_root / "frames" / f"{ep_id}_f{kf_i}.jpg"
                    if not kf_src.is_file():
                        raise FileNotFoundError(f"Missing keyframe {kf_src} in shard_{sid:03d}")
                    shutil.copy2(kf_src, vlm_dir / "frames" / f"{ep_id}_f{kf_i}.jpg")

                if len(und_by_ep[ep_id]) != 2:
                    raise RuntimeError(f"Expected 2 stage-progression SFT records for {ep_id}, got {len(und_by_ep[ep_id])}")
                stage_und_lines.extend(und_by_ep[ep_id])

                domain_cat_counts[f"{ep['domain']}::{ep['category']}"] += 1
                emb_counts[emb] += 1
                file_id += 1
                row_id += 1

    if file_id < args.min_episodes:
        raise RuntimeError(f"Assembled only {file_id} episodes (< min_episodes={args.min_episodes})")

    meta_dir = lerobot_dir / "meta"
    (meta_dir / "episodes" / "instruction" / "chunk-000").mkdir(parents=True, exist_ok=True)
    (meta_dir / "episodes" / "description" / "chunk-000").mkdir(parents=True, exist_ok=True)

    with open(meta_dir / "tasks_instruction.jsonl", "w", encoding="utf-8") as f:
        for text, tid in sorted(instr_text_to_idx.items(), key=lambda kv: kv[1]):
            f.write(json.dumps({"task_index": tid, "task": text}, ensure_ascii=False) + "\n")

    with open(meta_dir / "tasks_description.jsonl", "w", encoding="utf-8") as f:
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
        "base_dataset": args.dataset_name,
        "dataset_variants": [args.dataset_name],
        "fps": 30.0,
        "action_stride": 1,
        "robot_type": "human hand",
        "layout": "file-centric-split-mirror-v4",
        "mirror_video_transform": "horizontal_flip",
        "mirror_text_transform_version": "left-right-clockwise-v1",
        "num_files": file_id,
        "num_episodes": len(instr_rows),
    }
    (meta_dir / "info.json").write_text(json.dumps(info, indent=2), encoding="utf-8")

    if not ref_dir.is_dir():
        raise FileNotFoundError(f"Reference UniHand_Preview directory not found for schema validation: {ref_dir}")
    verify_against_reference(str(lerobot_dir), str(ref_dir))

    stage_jsonl_path = vlm_dir / "multihop_stage_und.jsonl"
    stage_jsonl_path.write_text("\n".join(stage_und_lines) + "\n", encoding="utf-8")
    spatial_jsonl_path = vlm_dir / "general_spatial_und.jsonl"

    n_stage_sft = validate_sft_jsonl(stage_jsonl_path, vlm_dir)
    n_spatial_sft = validate_sft_jsonl(spatial_jsonl_path, vlm_dir)

    assembly_report = {
        "num_episodes": file_id,
        "embodiments": dict(emb_counts),
        "domain_category_breakdown": dict(domain_cat_counts),
        "multihop_stage_und_records": n_stage_sft,
        "general_spatial_und_records": n_spatial_sft,
        "lerobot_dir": str(lerobot_dir),
        "vlm_und_dir": str(vlm_dir),
    }
    (vlm_dir / "assembly_report.json").write_text(json.dumps(assembly_report, indent=2), encoding="utf-8")
    print("[Assembly Complete]", json.dumps(assembly_report, indent=2), flush=True)


if __name__ == "__main__":
    main()
