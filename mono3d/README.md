# Monocular 3D hand reconstruction

This directory contains the recovered data processing scripts for the [Being-H0.5 experiments](../results/beingh05_mono3d_3k/REPORT.md). The reconstruction takes monocular RGB video and camera intrinsics. It estimates hand motion with HaWoR and WiLoR, tracks the camera with DROID-SLAM and Metric3D, then expresses both hands in a gravity-aligned world frame.

## Reconstruct a clip

Use a Linux CUDA environment with PyTorch, NumPy, SciPy, OpenCV and Ultralytics. Set `ROKID_TRACK2_ROOT` to the directory containing the HaWoR and WiLoR checkouts. HaWoR needs its compiled DROID-SLAM extension, Metric3D, detector and model weights, and left and right MANO assets. WiLoR needs its pretrained config and checkpoint. These external assets are outside this repository.

From this directory, supply the calibrated focal lengths and principal point in pixels for the input resolution. Omitting them uses the EgoDex defaults.

```bash
python track2_monocular3d/pipeline_mono3d.py \
  --video_dir "$VIDEO_DIR" --out_dir "$PRED_DIR" \
  --fx "$FX" --fy "$FY" --cx "$CX" --cy "$CY"
```

Each MP4 produces a 30 Hz NPZ with camera poses, wrist transforms, MANO parameters, joints and validity masks. For EgoDex evaluation, `eval_egodex.py` compares the predictions with paired HDF5 ground truth.

## Prepare training data

The pilot used `curate_mono_multihop_cpu.py`, `run_blind_mono3d_batch.py` and `vlm_semantic_qc_and_manifest.py` to select clips, reconstruct them and filter them for motion continuity and task completion. The [exporter](track2_monocular3d/export_lerobot_v3.py) documents the JSONL manifest format. It requires FFmpeg with libx264, OpenCV, NumPy, pandas and PyArrow.

```bash
python track2_monocular3d/export_lerobot_v3.py --manifest "$MANIFEST" --out_dir "$DATASET_DIR"
```

For the 3,016-trajectory run, `scale3k/prepare_3k_plan_and_spatial_cpu.py` builds candidate shards. `mono3d_shard_worker.py` runs reconstruction in subbatches and applies kinematic and InternVL checks. `assemble_3k_dataset.py` combines accepted shards into LeRobot v3 and visual question-answer datasets.

### Before running a batch

- The pilot curator reads `ROKID_TRACK2_ROOT` and defaults to `~/gpu-workspace/track2_monocular3d`. Check each batch script's path arguments before running it. Both selection runs need the original `data/dev16_split.txt` and `data/heldout32_split.txt` under the track root to exclude evaluation clips. The split lists and source datasets are external.
- For the 3K run, pass this directory as `--workspace_root` to the assembler and its `track2_monocular3d` subdirectory as `--track2_root` to the planner and worker. Place or link HaWoR and WiLoR directly under that subdirectory. The reconstruction subprocess sets `ROKID_TRACK2_ROOT` from that argument.
- The planner and worker write to the Hugging Face dataset selected by `--hf_dataset_repo`. The worker checks the GPU log at `--idle_samples_jsonl` for 20 minutes of idle time by default and exits with code 75 if the check fails.
- **Use dedicated output directories.** The assembler deletes and recreates both `--out_lerobot_dir` and `--out_vlm_dir`. It uses UniHand_Preview for validation (`--verify_against`).
