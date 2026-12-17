# Egocentric Policy Training & Closed-Loop Evaluation Results

This directory archives the training convergence curves and closed-loop robot simulation results reproduced from scratch on a single NVIDIA RTX 4090 (24 GB VRAM) using **HumanEgo** ([arXiv:2605.24934](https://arxiv.org/abs/2605.24934)).

## 1. Training & Validation Convergence (Epochs 1–400)

The Flow Matching policy was trained from scratch for 400 epochs on 60 first-person human recordings (46,272 multimodal frames) and evaluated every 4 epochs on a held-out recording (`mps_serve_bread_000_vrs`, 864 frames, 50-step prediction horizon, 20 ODE steps):

- **Single-step position error (`k=1`)**: converged from `71.99 mm` (Epoch 1) to **`2.40 mm`** (Epoch 400; best `1.95 mm` at Epoch 336), a **96.7% reduction**.
- **50-step horizon mean position error (`k=1..50`)**: converged from `74.02 mm` to **`14.48 mm`**.
- **Single-step geodesic rotation error (`k=1`)**: converged from `16.40°` to **`0.77°`** (best `0.69°`).
- **Grasp state F1 & termination accuracy**: reached **`89.1%`** grasp F1 (`93.0%` peak) and **`97.11%`** task completion accuracy.
- **Training throughput**: reduced per-epoch wall time on a single RTX 4090 from `124.5 s` to **`26.2 s`** (`4.8×` speedup) via shared-memory tensor preloading, batched GPU photometric augmentation, and full-graph CUDA Graphs.

![400-Epoch Validation Convergence](figures/full_400ep_eval_curve.png)

## 2. Zero-Shot Bimanual MuJoCo Closed-Loop Evaluation

Evaluated under identical closed-loop physics settings (`--profile tuned --n 32 --seed 7777`, 32 randomized table scenes / 64 bimanual soft-bread serving trials on Trossen WidowX AI arms). All human demonstrations are right-handed; left-arm execution is transferred zero-shot via camera and $SE(3)$ pose mirroring.

| Metric (32 Scenes / 64 Arm Trials, `seed=7777`) | Official Checkpoint | Reproduced (400 Epochs From Scratch) |
| :--- | :---: | :---: |
| **Per-Arm Success Rate** | **81.25%** (52/64) | **78.13%** (50/64) |
| **Wilson 95% Confidence Interval** | `[70.0%, 88.9%]` | `[66.6%, 86.5%]` |
| **Right Arm (Native Demonstration Side)** | **96.88%** (31/32) | **84.38%** (27/32) |
| **Left Arm (Zero-Shot Mirrored Transfer)** | **65.63%** (21/32) | **71.88%** (23/32) |
| **Both Arms Succeeded in Same Scene** | **62.50%** (20/32) | **59.38%** (19/32) |

## 3. Files in This Directory

- `convergence_epochs_1_400.csv` — Tabular validation metrics across Epochs 1–400 (`pos_err_k1_mm`, `pos_err_horizon50_mm`, `rot_err_k1_deg`, `grasp_f1_k1_pct`, `done_acc_pct`).
- `convergence_epochs_1_400.json` — Full experiment metadata, Epoch 1–400 validation curve, late-stage Flow Matching loss checkpoints, and full-precision Epoch 400 snapshot.
- `mujoco_closed_loop_eval.json` — Raw closed-loop evaluation outputs, confidence intervals, and failure-mode breakdowns for both checkpoints.
- `training_curves.html` — Standalone offline interactive chart viewer for all convergence curves and closed-loop comparisons.
- `figures/full_400ep_eval_curve.png` — Epochs 1–400 validation trajectory and orientation/grasp convergence plots.
- `figures/train_loss_curve.png` — Multi-task Flow Matching training loss curve (`Total Loss` & `Flow Loss`).
- `figures/eval_curve_tail.png` — High-resolution late-stage convergence plot.
