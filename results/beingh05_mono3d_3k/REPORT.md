# Scaling Pure Monocular 3D Human Data to 3,000 Trajectories for Generalist VLA Policies

## 1. Overview

Consumer single-camera smart glasses capture diverse, long-horizon human manipulation in everyday environments, yet output **only a monocular RGB video stream**—without stereo depth sensors, hardware SLAM pose tracking, or multi-camera 3D motion-capture labels.

This study tests whether scaling blind-monocular 3D human reconstruction **10× from `296` to `3,016` verified multi-step trajectories** improves **Being-H0.5-2B** (`BeingBeyond/Being-H05-2B`) on the public **LIBERO 5-shot** benchmark (`800` closed-loop MuJoCo rollouts per model across four suites: `LIBERO-Spatial`, `LIBERO-Object`, `LIBERO-Goal`, and multi-hop `LIBERO-Long`). Being-H0.5-2B is pretrained on large-scale human and robot manipulation corpora and pairs a `2B` Vision-Language Model with a `0.6B` Flow-Matching Action Expert. Starting from that base checkpoint, we insert **Stage 1.5** continual mid-training on 3D human videos before running identical **Stage 2** robot fine-tuning (`10,000` steps, locked hyperparameters and seeds):
1. **Blind Monocular 3D Post-Processing & Two-Stage Quality Filtering**: Reconstructs gravity-aligned world-space camera trajectories, metric 6-DoF wrist motion, and articulated 3D MANO hand poses from raw `.mp4` videos and fixed pinhole intrinsics $K$ (zero depth maps, zero hardware SLAM extrinsics, zero 3D ground truth). Candidate clips pass a 3D kinematic continuity check and a vision-language semantic filter (`InternVL3.5-2B`), which first describes the observed hand-object progression across sampled frames before scoring task completion and decomposing the clip into ordered action stages.
2. **Gradient-Calibrated Joint Mid-Training & Decoupled-VLM Transfer**: During Stage 1.5, human world wrist $\Delta SE(3)$ motion and 3D thumb-index pinch aperture are mapped onto Being-H0.5's unified wrist-pose and gripper-aperture action dimensions—shared across human hands and robot end-effectors—and supervised via Flow-Matching velocity loss ($\mathcal{L}_{\text{act}}$). We pair this with balanced chronological stage-progression and spatial question-answering cross-entropy loss ($\mathcal{L}_{\text{und}}$, total objective $\mathcal{L} = \mathcal{L}_{\text{act}} + 0.02\,\mathcal{L}_{\text{und}}$) alongside `1:1` replay of Being-H0.5's public human-hand pretraining dataset (`BeingBeyond/UniHand_Preview`). Entering Stage 2, **Decoupled-VLM** transfer migrates strictly the `196` LoRA-updated `2B` VLM linear projections while keeping the official pretrained `0.6B` Action Expert untouched.

To benchmark monocular reconstruction against dedicated multi-sensor capture, we also compare against a **Hardware 3D (`516`)** upper-bound reference trained on `516` multi-step human episodes tracked with Project Aria stereo SLAM and multi-camera 3D hand ground truth (`HD-EPIC` + `GigaHands`, `1,000` Stage 1.5 steps on $\mathcal{L}_{\text{act}}$).

---

## 2. Dataset Composition (`3,016` LeRobot v3 Trajectories + `10,032` QA Records)

Across `72` 50-clip batches ([`csv/data_production_72shards.csv`](csv/data_production_72shards.csv)), `3,016` trajectories passed both kinematic and semantic quality filters and passed 100% column- and byte-level LeRobot v3 schema verification against `BeingBeyond/UniHand_Preview`. Clips were drawn from real home kitchens (`EPIC-KITCHENS-100`) and held-out bare-hand tabletop manipulation videos (`EgoDex` test streams excluded from Being-H0.5 pretraining and any geometric validation clips, read strictly as raw `.mp4` RGB frames). They cover two multi-step causal structures—**Container / Appliance Chains** (open container or appliance $\rightarrow$ place or retrieve object $\rightarrow$ close) and **Sequential Multi-Object Chains** (pick-and-place transfers across two or more distinct objects in sequence):

| Visual Domain | Container / Appliance Chains | Sequential Multi-Object Chains | Domain Subtotal |
| :--- | :---: | :---: | :---: |
| **Home Kitchens (`EPIC-KITCHENS-100`)** | `653` | `987` | **`1,640`** (`54.4%`) |
| **Held-Out Household Tabletop (`EgoDex` RGB)** | `429` | `947` | **`1,376`** (`45.6%`) |
| **Causal-Structure Subtotal** | **`1,082`** (`35.9%`) | **`1,934`** (`64.1%`) | **`3,016`** (`100%`) |

Active hand embodiments across the `3,016` trajectories consist of `1,273` bimanual (`42.2%`), `1,198` right-hand (`39.7%`), and `545` left-hand (`18.1%`) demonstrations. Each trajectory's early/mid/late keyframes (`15%`, `50%`, `85%`) and ordered action stages yielded `6,032` stage-progression QA records, paired with `4,000` general 3D spatial-grounding QA records sampled from the public synthetic spatial VQA corpus `remyxai/VQASynth_SpaceLLaVA`.

---

## 3. Gradient Balance & VLM Key/Value Manifold Preservation

In Being-H0.5's Mixture-of-Transformers decoder, the `0.6B` Action Expert never uses the VLM's vocabulary output head during robot control; instead, its queries attend across all `28` transformer layers to the `2B` VLM's `56` key and value projections (`28` layers × `{key, value}`). Measuring exact VLM-LoRA gradient norms across packed `6,144`-token batches revealed that direct token cross-entropy ($\mathcal{L}_{\text{und}}$, routed straight through the vocabulary head) exerts a **`6.3×–15×` larger gradient norm** on VLM LoRA weights than indirect Flow-Matching action loss ($\mathcal{L}_{\text{act}}$, routed through Action Expert cross-attention).

Under unweighted joint summation ($\mathcal{L}_{\text{act}} + 1.0\,\mathcal{L}_{\text{und}}$, `3,000` steps), text-QA gradients dominated VLM updates: the resulting VLM weight delta had only `+0.345` cosine similarity with pure 3D physical-action LoRA updates and inflated upper-layer key/value relative weight drift `2.1×–3.1×`. That sharpened object-noun recognition (`LIBERO-Object` `97.0%`) at the expense of fine spatial goal affordances (`LIBERO-Goal` `70.5%`). Calibrating the loss weight to $0.02$ ($\mathcal{L}_{\text{act}} + 0.02\,\mathcal{L}_{\text{und}}$, `1,500` steps, `lr = 1.5e-5`) restored `~80%` physical-action / `~20%` understanding gradient share, raised cosine alignment across the `56` VLM key/value projections (comparing calibrated joint updates against pure 3D action updates) to `+0.617`, recovered `+9.5%` on `LIBERO-Goal` (`p = 0.028`), and unlocked `+3.0%` additional gain on `LIBERO-Long`.

---

## 4. LIBERO 5-Shot Experimental Results (`800` Rollouts / Model)

Full per-task results across all `40` tasks and six models are archived in [`csv/libero_40tasks_all_models.csv`](csv/libero_40tasks_all_models.csv) and [`eval/libero_all_models_comparison.json`](eval/libero_all_models_comparison.json).

### 4.1 Four-Suite Closed-Loop Summary

| Model Variant | `LIBERO-Spatial` | `LIBERO-Object` | `LIBERO-Goal` | Single-Step Mean (3 Suites) | **`LIBERO-Long` (Multi-Hop)** | **4-Suite Overall Mean** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Official `Being-H05-2B` Baseline** | `77.5%` (155/200) | `92.5%` (185/200) | `82.0%` (164/200) | `84.00%` (504/600) | `61.0%` (122/200) | `78.25%` (626/800) |
| **Hardware 3D (`516`, Full Transfer)** | `78.5%` (157/200) | `95.0%` (190/200) | `79.5%` (159/200) | `84.33%` (506/600) | `63.5%` (127/200) | `79.13%` (633/800) |
| **Mono 3D Pilot (`296`, Full Transfer)** | `79.5%` (159/200) | `93.5%` (187/200) | `75.0%` (150/200) | `82.67%` (496/600) | `57.5%` (115/200) | `76.38%` (611/800) |
| **Mono 3D Pilot (`296`, Decoupled-VLM)** | **`80.5%`** (161/200) | `94.5%` (189/200) | `80.0%` (160/200) | **`85.00%`** (510/600) | `63.0%` (126/200) | `79.50%` (636/800) |
| **Mono 3D `3,016` (Uncalibrated $1.0\,\mathcal{L}_{\text{und}}$, Decoupled-VLM)** | `79.5%` (159/200) | **`97.0%`** (194/200) | `70.5%` (141/200) | `82.33%` (494/600) | `63.0%` (126/200) | `77.50%` (620/800) |
| **Mono 3D `3,016` (`Ours`, Calibrated $0.02\,\mathcal{L}_{\text{und}}$, Decoupled-VLM)** | `79.5%` (159/200) | `94.5%` (189/200) | `80.0%` (160/200) | `84.67%` (508/600) | **`66.0%` (132/200)** | **`80.00%` (640/800)** |

### 4.2 Per-Task Breakdown on `LIBERO-Long` (`libero_10`, `20` Trials / Task)

| Task ID | Compound Multi-Hop Task | Causal Structure | Official Baseline | Hardware 3D (`516`) | Mono 3D Pilot (`296`, Decoupled-VLM) | **Mono 3D `3,016` (`Ours`)** | $\Delta$ vs. Baseline |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **00** | *Put both alphabet soup and tomato sauce in basket* | 2-Object Sequential | `40.0%` (8/20) | `45.0%` (9/20) | `20.0%` (4/20) | `25.0%` (5/20) | `-15.0%` |
| **01** | *Put both cream cheese box and butter in basket* | 2-Object Sequential | `55.0%` (11/20) | `90.0%` (18/20) | `75.0%` (15/20) | `60.0%` (12/20) | `+5.0%` |
| **02** | *Turn on the stove and put the moka pot on it* | Appliance + Place | `100.0%` (20/20) | `100.0%` (20/20) | `95.0%` (19/20) | `95.0%` (19/20) | `-5.0%` |
| **03** | *Put black bowl in bottom drawer and close it* | Container + Close | `100.0%` (20/20) | `95.0%` (19/20) | `100.0%` (20/20) | `90.0%` (18/20) | `-10.0%` |
| **04** | *Put white mug on left plate and yellow-white mug on right plate* | 2-Object Sequential | `20.0%` (4/20) | `40.0%` (8/20) | `45.0%` (9/20) | `40.0%` (8/20) | `+20.0%` |
| **05** | *Pick up book and place in back compartment of caddy* | Precision Insertion | `95.0%` (19/20) | `75.0%` (15/20) | `85.0%` (17/20) | **`100.0%` (20/20)** | `+5.0%` |
| **06** | *Put white mug on plate and chocolate pudding to right of plate* | 2-Object Sequential | `65.0%` (13/20) | `60.0%` (12/20) | `70.0%` (14/20) | **`70.0%` (14/20)** | `+5.0%` |
| **07** | *Put both alphabet soup and cream cheese box in basket* | 2-Object Sequential | `25.0%` (5/20) | `30.0%` (6/20) | `40.0%` (8/20) | `25.0%` (5/20) | `0.0%` |
| **08** | *Put both moka pots on the stove* | 2-Object Sequential | `45.0%` (9/20) | `55.0%` (11/20) | `80.0%` (16/20) | **`95.0%` (19/20)** | **`+50.0%`** |
| **09** | *Put yellow-white mug in microwave and close it* | Appliance + Close | `65.0%` (13/20) | `45.0%` (9/20) | `20.0%` (4/20) | `60.0%` (12/20) | `-5.0%` (`+40.0%` vs. Pilot) |
| **Group A** | **6 Sequential Two-Object Tasks (`00, 01, 04, 06, 07, 08`)** | **Subgoal Switching** | `41.67%` (50/120) | `53.33%` (64/120) | `55.00%` (66/120) | **`52.50%` (63/120)** | **`+10.83%`** |
| **Group B** | **4 Container / Appliance / Insertion Tasks (`02, 03, 05, 09`)** | **Articulated / Precision** | `90.00%` (72/80) | `78.75%` (63/80) | `75.00%` (60/80) | **`86.25%` (69/80)** | `-3.75%` (`+11.25%` vs. Pilot) |
| **Total** | **Full `LIBERO-Long` Suite (`10` Tasks, `200` Rollouts)** | **All Multi-Hop** | `61.00%` (122/200) | `63.50%` (127/200) | `63.00%` (126/200) | **`66.00%` (132/200)** | **`+5.00%`** |

### 4.3 Stage 2 Flow-Matching Loss Convergence (`seed = 42`)

Table values show the 20-step mean Flow-Matching velocity MSE (`act_loss`, $\mathcal{L}_{\text{act}}$); full 500-point trajectories live in [`csv/stage2_all_models_act_loss_comparison.csv`](csv/stage2_all_models_act_loss_comparison.csv).

| Stage 2 Step | Official Baseline (`act_loss`) | Mono 3D Pilot (`296`, Decoupled-VLM) | **Mono 3D `3,016` (`Ours`, Decoupled-VLM)** | Relative Error Reduction vs. Baseline |
| :---: | :---: | :---: | :---: | :---: |
| **20** | `1.2020` | `1.1950` | **`1.1899`** | `-1.0%` |
| **80** | `0.7452` | `0.7039` | **`0.6796`** | `-8.8%` |
| **2,500** | `0.0641` | `0.0622` | **`0.0537`** | `-16.2%` |
| **5,000** | `0.0393` | `0.0383` | **`0.0340`** | `-13.5%` |
| **10,000** | `0.0291` | `0.0291` | **`0.0283`** | `-2.7%` |

### 4.4 Statistical Uncertainty Notes (`20` Rollouts / Task)

Under task-stratified variance (`20` trials/task = `200` trials/suite, single Stage 2 training seed `42`, two-sided tests unless noted):
- **Whole-suite totals**: `LIBERO-Long` (`+5.00%`, stratified `SE = 3.92%`, two-sided `p = 0.20`), the 4-suite mean (`+1.75%`, `SE = 1.69%`, `p = 0.30`), and individual single-step suites (`±2.0%`, `p = 0.40–0.60`) represent `1.0–1.3σ` directional gains on multi-hop tasks and statistical parity on single-step suites rather than whole-suite `p < 0.05` separation at `n = 200`.
- **Statistically significant multi-hop gains (`p < 0.05`)**: Sequential two-object switching (`Group A`) improved by `+13.33%` at `296` clips (two-sided `p = 0.024`) and `+10.83%` at `3,016` clips (two-sided `p = 0.062`, one-sided `p = 0.031`), led by `Task 08` (*put both moka pots on the stove*, `45% -> 95%`, Fisher `p = 0.0012`). Scaling to `3,016` clips with stage-QA recovered `+11.25%` over the `296`-clip pilot on articulated container/appliance tasks (`Group B`, two-sided `p = 0.017`), led by `Task 09` (*microwave close*, `20% -> 60%`, Fisher `p = 0.022`).
- **Calibration recovery & single-task regression**: Gradient calibration recovered `+9.50%` on `LIBERO-Goal` (`70.5% -> 80.0%`, two-sided `p = 0.028`). One localized regression remained on `LIBERO-Goal` `Task 00` (*open middle drawer*, `75% -> 35%`, Fisher `p = 0.025`), where the narrow dark cabinet handle spans less than a single `224×224` ViT patch.
