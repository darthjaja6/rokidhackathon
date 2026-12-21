# Pure Monocular 3D Human Data (3,016 Trajectories) on Being-H0.5-2B & LIBERO 5-Shot

This directory archives the step-by-step training curves, TensorBoard scalar logs, 72-shard monocular 3D data-production history, and 800-rollout closed-loop LIBERO benchmark evaluations for **Being-H0.5-2B** (`BeingBeyond/Being-H05-2B`) across six controlled models (`4,800` closed-loop MuJoCo rollouts total). For detailed methodology, gradient-calibration analysis, and per-task breakdowns, see [`REPORT.md`](REPORT.md).

Here **blind-monocular 3D** means reconstructing 3D camera and hand trajectories solely from raw single-camera `.mp4` RGB videos and fixed camera intrinsics—using zero depth sensors, zero hardware SLAM extrinsics, and zero 3D ground truth. Model weights and full training datasets are stored on HuggingFace Hub (`darthjaja6z/rokid-mono3d-multihop-3k` and `darthjaja6z/rokid-beingh05-mono3d-3k-ckpts`); only lightweight text, CSV, JSON, and TensorBoard scalar files (~2.4 MB uncompressed) are checked in here.

---

## 1. Benchmark Summary (`800` Rollouts / Model, Identical Robot Fine-Tuning Protocol & Seeds)

Starting from the public **Being-H0.5-2B** checkpoint (pretrained on large-scale human and robot manipulation data, combining a `2B` Vision-Language Model with a `0.6B` Flow-Matching Action Expert), each experiment runs up to two stages:
1. **Human Mid-Training (`Stage 1.5`)**: Optional continual LoRA mid-training on 3D human manipulation videos inserted between base pretraining and robot adaptation. Training optimizes Flow-Matching 3D physical action loss ($\mathcal{L}_{\text{act}}$) alone or jointly with vision-language text cross-entropy loss ($\mathcal{L}_{\text{und}}$). As a multi-sensor reference upper bound, `hardware3d_516_full` uses `516` multi-step episodes tracked with Project Aria stereo SLAM and multi-camera 3D hand ground truth (`HD-EPIC` + `GigaHands`).
2. **Downstream Robot Fine-Tuning (`Stage 2`)**: Identical LIBERO 5-shot adaptation (`5` demos/task = `200` demos, `10,000` steps, `lr = 1e-4`, training seed `42`, frozen `2B` VLM, trainable `0.6B` Action Expert + visual connector + Being-H0.5's Manifold-Preserving Gating action-refinement module `MPG`). Stage 2 starts either from the **Full Checkpoint** (transferring both VLM and Action Expert from Stage 1.5) or **Decoupled-VLM** (transferring strictly the updated `2B` VLM weights while keeping the official pretrained `0.6B` Action Expert intact), and is evaluated over `20` closed-loop rollouts per task (evaluation seed `41`).

| Model Variant | Stage 1.5 Human Data & Objective | Stage 2 Init | `LIBERO-Spatial` | `LIBERO-Object` | `LIBERO-Goal` | Single-Step Mean | `LIBERO-Long` | **4-Suite Mean** |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `official_baseline` | None | Official Base | `77.5%` (155/200) | `92.5%` (185/200) | `82.0%` (164/200) | `84.00%` (504/600) | `61.0%` (122/200) | `78.25%` (626/800) |
| `hardware3d_516_full` | `516` Project Aria SLAM + 3D ground-truth episodes (`1k` steps, $\mathcal{L}_{\text{act}}$) | Full Checkpoint | `78.5%` (157/200) | `95.0%` (190/200) | `79.5%` (159/200) | `84.33%` (506/600) | `63.5%` (127/200) | `79.13%` (633/800) |
| `mono3d_296_pilot_full` | `296` Blind Monocular 3D episodes (`1k` steps, $\mathcal{L}_{\text{act}}$) | Full Checkpoint | `79.5%` (159/200) | `93.5%` (187/200) | `75.0%` (150/200) | `82.67%` (496/600) | `57.5%` (115/200) | `76.38%` (611/800) |
| `mono3d_296_pilot_decoupled` | `296` Blind Monocular 3D episodes (`1k` steps, $\mathcal{L}_{\text{act}}$) | Decoupled-VLM | **`80.5%`** (161/200) | `94.5%` (189/200) | `80.0%` (160/200) | **`85.00%`** (510/600) | `63.0%` (126/200) | `79.50%` (636/800) |
| `mono3d_3016_uncalibrated_decoupled` | `3,016` Blind Monocular 3D episodes (`3k` steps, $\mathcal{L}_{\text{act}} + 1.0\,\mathcal{L}_{\text{und}}$) | Decoupled-VLM | `79.5%` (159/200) | **`97.0%`** (194/200) | `70.5%` (141/200) | `82.33%` (494/600) | `63.0%` (126/200) | `77.50%` (620/800) |
| **`mono3d_3016_calibrated_decoupled`** | **`3,016` Blind Monocular 3D episodes (`1.5k` steps, $\mathcal{L}_{\text{act}} + 0.02\,\mathcal{L}_{\text{und}}$)** | **Decoupled-VLM** | `79.5%` (159/200) | `94.5%` (189/200) | `80.0%` (160/200) | `84.67%` (508/600) | **`66.0%` (132/200)** | **`80.00%` (640/800)** |

---

## 2. Directory Layout & File Schemas

### `csv/` and `json/` — Step-by-Step Training & Data Production Curves
Every training run logs at `20`-step intervals with zero gaps (`75` records for `1,500`-step Stage 1.5; `50` records for `1,000`-step Stage 1.5; `500` records for `10,000`-step Stage 2):
- [`csv/stage15_3k_calibrated_joint_steps.csv`](csv/stage15_3k_calibrated_joint_steps.csv) / [`json/stage15_3k_calibrated_joint_steps.json`](json/stage15_3k_calibrated_joint_steps.json): Calibrated joint Stage 1.5 mid-training (`steps 20..1,500`).
- [`csv/stage2_3k_calibrated_decoupled_libero5shot_steps.csv`](csv/stage2_3k_calibrated_decoupled_libero5shot_steps.csv) / [`json/stage2_3k_calibrated_decoupled_libero5shot_steps.json`](json/stage2_3k_calibrated_decoupled_libero5shot_steps.json): Stage 2 LIBERO 5-shot training (`steps 20..10,000`) initialized from Decoupled-VLM.
- [`csv/stage2_all_models_act_loss_comparison.csv`](csv/stage2_all_models_act_loss_comparison.csv): Side-by-side 20-step mean `act_loss` from step `20` to `10,000` across Official Baseline, Hardware 3D (`516`), Monocular Pilot (`296` Full & Decoupled), and Monocular `3,016` Calibrated.
- Comparison step histories (`csv/*_steps.csv` and `json/*_steps.json`): `stage2_official_baseline_libero5shot`, `stage15_hardware3d_516`, `stage2_hardware3d_516_full_libero5shot`, `stage15_mono3d_296_pilot`, `stage2_mono3d_296_pilot_decoupled_libero5shot`, and `stage2_mono3d_296_pilot_full_libero5shot`.
- [`csv/data_production_72shards.csv`](csv/data_production_72shards.csv) / [`json/data_production_72shards.json`](json/data_production_72shards.json): Per-shard reconstruction and two-stage quality filtering progress (3D kinematic continuity check followed by vision-language semantic completion scoring) across `72` 50-clip batches (`3,016` accepted trajectories + `6,032` multi-frame stage-progression QA records).
- [`csv/libero_40tasks_all_models.csv`](csv/libero_40tasks_all_models.csv): Side-by-side per-task success counts and rates across all `40` LIBERO tasks (`10` tasks × `4` suites) for all six models.

**Columns in `*_steps.csv`**:
- `step`, `max_steps`, `timestamp`, `wall_time`: Training step index and wall-clock timestamps.
- `act_loss`, `und_loss`: 20-step window mean Flow-Matching velocity MSE ($\mathcal{L}_{\text{act}}$) and vision-language token cross-entropy loss ($\mathcal{L}_{\text{und}}$).
- `lr`, `steps_per_sec`, `eta`, `max_mem_mb`: Cosine learning rate, throughput, remaining time estimate, and peak CUDA reserved memory.
- `tb_batch_act_loss`, `tb_batch_und_loss`, `tb_grad_norm`, `tb_mpg_gate`, `tb_mpg_transport_cost`: Instantaneous step scalars extracted directly from TensorBoard event logs (pre-clipping L2 gradient norm and Manifold-Preserving Gating metrics).

### `eval/` — Closed-Loop LIBERO Rollout Summaries
- [`eval/libero_all_models_comparison.json`](eval/libero_all_models_comparison.json): Unified JSON containing suite totals, per-task counts, and 20-episode progressive rollout curves (`20, 40, ..., 200` episodes) for all six models.
- `eval/<model>_800rollouts.json`: Per-model 4-suite breakdown.
- `eval/EVAL-*.txt`: Verbatim evaluator output summaries for the final calibrated `3,016`-trajectory model.

### `raw_logs/` and `tensorboard/`
- `raw_logs/*.log`: Console logs for each Stage 1.5 and Stage 2 run. ANSI codes are removed and the training machine’s home directory is shown as `~`.
- `tensorboard/`: Raw `events.out.tfevents.*` files for `stage15_3k_calibrated_joint` and `stage2_3k_calibrated_decoupled_libero5shot` (launch from this directory with `tensorboard --logdir tensorboard`).
