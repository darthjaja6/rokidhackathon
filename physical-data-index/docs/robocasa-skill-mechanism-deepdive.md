# How Pure Human-Video Distilled Skills Improve RoboCasa Execution

> **Scope**: Behavioral telemetry and trajectory-level attribution across the **40-episode 2×2 factorial evaluation** (`gemini-4-hydrogen` × `{LOW, MEDIUM}` thinking × `{No-Skill, +Wake-31 Pure Distilled Skills}`) on 10 hard RoboCasa kitchen tasks (`pretrain50`, `seed=20` test split). Zero fine-tuning and zero robot-API hand-coding were applied—every injected skill card is pure physical prose distilled from 31 first-person human kitchen demonstrations (Wake).

![Pooled Behavioral Telemetry Shift & Flipped Pairs](assets/robocasa_skill_telemetry_diff.png)

---

## 1. Executive Summary

Across 20 matched `(No-Skill, +Wake-31)` episode pairs (10 tasks × 2 thinking budgets), injecting pure human-video distilled skills raises overall success from **10/20 (50%) → 13/20 (65%)** (`+15 pp`, `+30%` relative) while reducing decision turns by **-9.8%**.

Inspecting the underlying trajectories reveals **why** this happens: distilled physical priors do **not** merely make the agent move faster—they systematically cut **execution friction and blind pose search** across both thinking budgets:

| Behavioral Metric (20 pairs pooled) | `No-Skill` | `+Wake-31` | Pooled Delta | `LOW` Delta | `MED` Delta |
|---|---:|---:|---:|---:|---:|
| **Task Success** | 10 / 20 (50.0%) | **13 / 20 (65.0%)** | **+15 pp (+30.0% rel)** | 4→6 (+50.0% rel) | 6→7 (+16.7% rel) |
| **`NotExecuted` Illegal/Unreachable Calls** | 39 (1.95/ep) | **25 (1.25/ep)** | **-35.9%** | 30→18 (-40.0%) | 9→7 (-22.2%) |
| **Runtime `robot.goto()` Invocations** | 1,498 (74.9/ep) | **1,021 (51.1/ep)** | **-31.8%** | 345→285 (-17.4%) | 1,153→736 (-36.2%) |
| **`BLOCKED` Physical Collisions** | 109 (5.45/ep) | **77 (3.85/ep)** | **-29.4%** | 81→54 (-33.3%) | 28→23 (-17.9%) |
| **`dry_run=True` Pose-Search Probes (code)** | 313 (15.65/ep) | **241 (12.05/ep)** | **-23.0%** | 112→84 (-25.0%) | 201→157 (-21.9%) |
| **Static `robot.goto()` Calls (code)** | 710 (35.5/ep) | **565 (28.3/ep)** | **-20.4%** | 366→266 (-27.3%) | 344→299 (-13.1%) |
| **Decision Turns** | 468 (23.4/ep) | **422 (21.1/ep)** | **-9.8%** | 231→214 (-7.4%) | 237→208 (-12.2%) |
| **Control Steps** | 12,822 (641/ep) | **12,421 (621/ep)** | **-3.1%** | 6,990→6,965 (-0.4%) | 5,832→5,456 (-6.4%) |
| **`robot.look()` Visual Verifications** | 190 (9.5/ep) | **205 (10.3/ep)** | **+7.9%** | 74→84 (+13.5%) | 116→121 (+4.3%) |

> **Honest caveat**: `short of target` warnings rose from `42 → 64` (`+52.4%`), driven almost entirely by a single episode (`LOW PrepareCoffee`, which logged 14 `short of target` warnings on tight coffee-machine placement while still succeeding, vs. `MED` staying flat at `24 → 24`).

---

## 2. Three Behavioral Mechanisms Behind the Gains

Tracing all **5 positive flips (`FLIP+`)** and the **shared solved speedups** points to three repeatable mechanisms—each directly matching a section of the distilled Wake-31 skill cards (`contact strategy`, `kinematic constraints`, and `visual verification`):

### Mechanism 1 — Fewer Physical Collisions & Illegal Poses (`BLOCKED -29.4%`, `NotExecuted -35.9%`)
Without physical priors, the agent frequently defaults to naive straight-line or top-down approaches that collide with surrounding appliance geometry or exceed joint limits, wasting hundreds of control steps recovering from `BLOCKED` stops.

- **`TurnOnElectricKettle` (`LOW FLIP+`: `False/413s/19t → True/120s/7t`; `MED BOTH+`: `265s/13t → 73s/6t`)** — the strongest cross-level signal in the entire study:
  - Under `LOW No-Skill`, the robot repeatedly attempted straight top-down `pitch=90` descents directly onto the kettle switch (Turns 3–18), colliding with the kettle body **14 times** (`BLOCKED`) before exhausting 413 steps and calling `finish()`.
  - Under `LOW +Wake-31`, after a single `pitch=90` collision at Turn 3, the agent looked from the right camera (Turn 4), immediately pivoted to a **lateral 45°-pitch side-entry with a clearance waypoint** (`y - 0.12 m, z = 1.15 m`, `pitch=45, yaw=90`), cleared the kettle body, and depressed the lever in **7 turns / 120 steps** (`BLOCKED 14 → 3`). Under `MED`, `+Wake-31` hit **0 collisions** (`3 → 0`) and finished in **6 turns / 73 steps** (`-72%` steps).
- **`PrepareCoffee` (`LOW FLIP+`: `False/42t → True/39t`; `MED BOTH+`: `1117s/45t → 708s/35t`)**:
  - Under `LOW`, `No-Skill` suffered **22 `BLOCKED` collisions**, **108 `goto()` statements**, and **9 base `drive()` calls** fighting counter/machine clearances; `+Wake-31` cut collisions by **-68% (`22 → 7`)**, `goto()` statements by **-55% (`108 → 49`)**, and base `drive()` calls by **-78% (`9 → 2`)**, completing the full multi-step sequence. Under `MED`, it shaved **10 full turns** and **-37% control steps**.

### Mechanism 2 — Pruning Blind Pose-Search Loops (`Runtime goto() -31.8%`, `dry_run -23.0%`)
Under `MEDIUM` thinking in particular, `No-Skill` often writes brute-force Python loops testing dozens of candidate `(x, y, z, pitch, yaw)` poses via `robot.goto(..., dry_run=True)` before committing to a trajectory. Distilled contact and kinematic priors narrow the feasible pose family upfront:

- Across all 10 `MED` episodes, runtime `robot.goto()` calls dropped from **1,153 → 736 (`-36.2%`)**—even on unsolved hard tasks (`OpenDrawer`: `177 → 102`, `TurnOffStove`: `604 → 357`), showing the agent searches a much tighter candidate space.
- **`CloseToasterOvenDoor` (`MED FLIP+`: `False/450s/24t → True/345s/14t`)**:
  - `No-Skill` burned 24 turns running `4 × arc` + `3 × push_arc` + `25 × dry_run`, repeatedly hitting elbow limits while sweeping the hinged door.
  - `+Wake-31` backed the base up `0.25 m` early at Turn 4 for sweep clearance, executed a single clean `push_arc`, and finished with a flush front push against the door stop at Turn 14 (**-10 turns**, `-23%` steps).

### Mechanism 3 — Proactive Spatial Clearance & Post-Action Verification (`robot.look() +7.9%`)
Even though `+Wake-31` finishes in fewer total turns, it invokes `robot.look()` **+7.9% more often** (`190 → 205`), matching the distilled cards' explicit *visual verification* stage:

- **`PickPlaceDrawerToCounter` (`MED FLIP+`: `False/630s/26t → True/501s/18t`)**:
  - `+Wake-31` measured counter height and drawer-edge rim geometry right at Turns 1–3 (echoing the distilled rim-clearance prior) and backed the mobile base at Turns 10–11 to clear the counter overhang before lifting out (`goto` `34 → 21`, `dry_run` `17 → 9`). `No-Skill` measured only the spoon and wedged itself near a joint limit with 120 steps left.
- **`PickPlaceCounterToCabinet` (`LOW FLIP+`: `False/750s/22t → True/657s/18t`)**:
  - `No-Skill` dropped the narrow brush handle three times (`T06`, `T11`, `T19`) while pitching directly into the upper cabinet and ran out of steps.
  - `+Wake-31` re-grasped the wider `4.6 cm` brush head (`T11`), retracted `-x` (`x=0.25`) to clear the cabinet overhang before elevating (`T13`), placed the brush on the shelf (`T14`), and **visually verified via `robot.look('left')` (`T15`) that the brush sat too close to the shelf lip—then nudged it deeper inside (`T16–T18`) to trigger success**.

---

## 3. Honest Analysis of Negative Flips (`FLIP-`)

Two of the 20 pairs regressed under `+Wake-31`. Examining both transcripts shows two completely different root causes—one genuine prior-vs-workspace trade-off, and one non-manipulation semantic error:

1. **`OpenCabinet` (`MED FLIP-`: `True/782s/23t → False/1050s/21t`) — Over-Conservative Clearance Trade-Off**:
   - Echoing the distilled `open` prior (*maintain unobstructed front clearance for door swing*), `+Wake-31` backed the mobile base up `0.20 m` at Turn 3.
   - Because the upper cabinet handles sit high (`z = 1.52 m`), that extra `0.20 m` setback pushed the upper handles near the top boundary of the Franka Panda workspace, forcing an extra `drive forward 0.08 m` correction at Turn 8 and extra left-door repositions. Both doors were engaged cleanly (`BLOCKED 2 → 1`), the right door swung wide open (~78°), and the left door reached ~45°—just short of the threshold when the 1,050-step budget expired.
   - **Takeaway**: Human-scale clearance priors lack robot arm-reach awareness. A concise reach-envelope check before backing up (or adaptive retrieval) avoids trading workspace margin for sweep room.

2. **`CuttingToolSelection` (`LOW FLIP-`: `True/910s/23t → False/1124s/26t`) — Semantic Tool-Choice Error, Not Manipulation Failure**:
   - The benchmark instruction is *"Place the appropriate cutting tool for cutting the eggplant skin on the cutting board"*, where RoboCasa expects the **peeler** rather than the **knife**.
   - Under `MEDIUM` thinking, both `No-Skill` and `+Wake-31` correctly selected the peeler and succeeded (`True / True`).
   - Under `LOW` thinking, `No-Skill` happened to pick the peeler (`T06–T07`) and succeeded, whereas `+Wake-31` immediately committed to the **knife** at Turn 1, carried it cleanly across the kitchen, placed it squarely onto the cutting board (`T24–T25`), and called `finish()` (`T26`). The failure is purely semantic tool disambiguation under low thinking budget—orthogonal to physical manipulation priors.

---

## 4. Complete 20-Pair Telemetry Breakdown

| Task | Level | Outcome | Turns (`No → +Sk`) | Steps (`No → +Sk`) | `BLOCKED` | `NotExec` | `dry_run` | Runtime `goto()` |
|---|---|---|---:|---:|---:|---:|---:|---:|
| `TurnOnElectricKettle` | `LOW` | **`FLIP+`** | 19 → **7** | 413 → **120** | 14 → **3** | 0 → 0 | 7 → **5** | 22 → **12** |
| `TurnOnElectricKettle` | `MED` | `BOTH+` | 13 → **6** | 265 → **73** | 3 → **0** | 0 → 0 | 12 → **3** | 36 → **17** |
| `PrepareCoffee` | `LOW` | **`FLIP+`** | 42 → **39** | 1434 → 1495 | 22 → **7** | 5 → **3** | 28 → **14** | 78 → **63** |
| `PrepareCoffee` | `MED` | `BOTH+` | 45 → **35** | 1117 → **708** | 2 → **1** | 2 → 3 | 35 → **29** | 110 → **72** |
| `CloseToasterOvenDoor` | `MED` | **`FLIP+`** | 24 → **14** | 450 → **345** | 1 → 2 | 1 → 1 | 25 → **19** | 41 → **37** |
| `CloseToasterOvenDoor` | `LOW` | `BOTH+` | 12 → 13 | 406 → **399** | 1 → **0** | 0 → 2 | 5 → 7 | 15 → **13** |
| `PickPlaceDrawerToCounter` | `MED` | **`FLIP+`** | 26 → **18** | 630 → **501** | 5 → **3** | 1 → **0** | 17 → **9** | 46 → **21** |
| `PickPlaceDrawerToCounter` | `LOW` | `BOTH+` | 18 → 21 | 676 → **586** | 5 → 8 | 1 → **0** | 3 → 5 | 23 → 31 |
| `PickPlaceCounterToCabinet` | `LOW` | **`FLIP+`** | 22 → **18** | 750 → **657** | 6 → **5** | 0 → 0 | 10 → **6** | 34 → **27** |
| `PickPlaceCounterToCabinet` | `MED` | `BOTH+` | 8 → 14 | 283 → 328 | 0 → 3 | 0 → 0 | 7 → 18 | 23 → 30 |
| `SlideDishwasherRack` | `LOW` | `BOTH+` | 20 → **15** | 292 → 313 | 3 → 5 | 3 → **2** | 11 → **1** | 26 → **8** |
| `SlideDishwasherRack` | `MED` | `BOTH+` | 18 → **15** | 287 → **165** | 0 → 0 | 0 → 0 | 18 → **11** | 51 → **29** |
| `CuttingToolSelection` | `MED` | `BOTH+` | 20 → 25 | 762 → 917 | 0 → 2 | 0 → 0 | 8 → 11 | 19 → 30 |
| `CuttingToolSelection` | `LOW` | **`FLIP-`**\* | 23 → 26 | 910 → 1124 | 10 → 12 | 3 → **0** | 0 → 2 | 11 → 24 |
| `OpenCabinet` | `MED` | **`FLIP-`** | 23 → **21** | 782 → 1050 | 2 → **1** | 1 → **0** | 8 → 13 | 46 → **41** |
| `OpenCabinet` | `LOW` | `BOTH-` | 17 → 25 | 955 → 1005 | 4 → **1** | 0 → 2 | 4 → 8 | 15 → 22 |
| `OpenDrawer` | `LOW` | `BOTH-` | 28 → **20** | 509 → 674 | 12 → **8** | 9 → **1** | 26 → **14** | 46 → **27** |
| `OpenDrawer` | `MED` | `BOTH-` | 30 → 30 | 574 → 682 | 7 → **5** | 2 → **0** | 47 → **23** | 177 → **102** |
| `TurnOffStove` | `LOW` | `BOTH-` | 30 → 30 | 645 → **592** | 4 → 5 | 9 → **8** | 18 → 22 | 75 → **58** |
| `TurnOffStove` | `MED` | `BOTH-` | 30 → 30 | 682 → 687 | 8 → **6** | 2 → 3 | 24 → **21** | 604 → **357** |

---

## 5. Methodological Boundaries & Next Causal Experiments

While the behavioral telemetry is remarkably consistent across both `LOW` and `MED` thinking budgets (all five search/collision friction metrics drop in both regimes), `n=10` single-seed tasks cannot yet separate **specific Wake-31 physical knowledge** from **generic structured prompting** with high statistical power. To establish strict causality at low cost (~\$3/arm on `LOW` thinking):

1. **Placebo / Generic Prompt Control**: Replace the Wake-31 skill card with a length-matched generic manipulation checklist (*"check clearance, plan approach, verify visually"*) to isolate Wake-specific physical content from prompt-structure effects.
2. **Skill-Card Component Ablation**: Inject only one section at a time (`kinematic constraints` vs. `contact strategy` vs. `visual verification`) to identify which distilled fields drive the `-30%` collision drop.
3. **Multi-Seed / Expanded Task Validation**: Re-run the winning configuration across 30–50 `(task, seed)` episodes to tighten confidence intervals and confirm whether `OpenCabinet`-style over-backing recurs on tall fixtures.

---

## 6. Cross-Kitchen Replication Update (`seed=21`, 80-Episode Pooled Verdict)

Executing Item 3 above across a brand-new unseen test kitchen (**`seed=21`**, `layout_id=36, style_id=41`, full `2×2` factorial = 40 new episodes, **80 total episodes / 40 matched pairs**, `0 errors`) sharpened the causal picture substantially:

1. **Execution-Friction Reductions Replicated Across Both Kitchens (`80` episodes pooled)**:
   - `BLOCKED` physical collisions dropped **`212 → 166 (-21.7%)`** (`seed=20: -29.4%`, `seed=21: -13.6%`).
   - Runtime `robot.goto()` calls dropped **`2,423 → 1,798 (-25.8%)`** (`seed=20: -31.8%`, `seed=21: -16.0%`).
   - `NotExecuted` errors dropped **`63 → 55 (-12.7%)`**, `dry_run` probes dropped **`518 → 460 (-11.2%)`**, and decision turns dropped **`22.30 → 21.32 (-4.4%)`**.
   - `TurnOnElectricKettle` passed **`4/4 (100%)`** with `+Wake-31` across both kitchens and thinking levels (`seed=21 MED`: `12t/225s → 8t/128s`, `-43%` steps), and `TurnOffStove` was solved under `LOW` for the first time (`seed=21 LOW FLIP+`: `False/29t/6 blk → True/20t/0 blk`).

2. **Binary Task Success Neutralized to Parity (`21/40 [52.5%]` No-Skill vs. `19/40 [47.5%]` +Wake-31, McNemar `p = 0.79`) Due to Open-Tabletop vs. Enclosed-Alcove Geometry Mismatch**:
   - While `Thinking Effort` (`LOW → MEDIUM`) lifted pooled success by **`+20.0 pp`** (`16/40 [40.0%] → 24/40 [60.0%]`, positive in both kitchens), `+Wake-31` went from `+15.0 pp` on `seed=20` (`10/20 → 13/20`) to `-25.0 pp` on `seed=21` (`11/20 → 6/20`).
   - Four of the six `seed=21` regressions came from just **two tasks flipping negative on both `LOW` and `MEDIUM`**:
     - **`PrepareCoffee` (`layout=36` tight coffee-machine alcove)**: Under `seed=21`, the upper cabinet shelf (`z = 1.420 m`) sits tightly above the coffee machine (`top z = 1.245 m`). Both `No-Skill` runs used a flat horizontal side-grasp (`pitch = 0`) and slid the mug smoothly onto the drip tray with **0 collisions**. Both `+Wake-31` runs followed the open-tabletop `place` prior (*"lowers a held object along a downward trajectory... circular rims"*) using steep top-down rim grasps (`pitch = 55..75, roll = 90`), colliding vertically with the coffee-machine housing (`13` `BLOCKED` on `LOW`, knocking the mug onto the machine roof; `8` `BLOCKED` on `MED`, hitting the 45-turn limit).
     - **`PickPlaceDrawerToCounter` (`layout=36` thin wire whisk under `z = 0.912 m` counter overhang)**: `No-Skill` plunged straight to the whisk center/handle at `pitch = 90` and succeeded (`10t` `LOW`, `20t` `MED`), whereas `+Wake-31`'s overhang-avoidance tilt/clearance margin stopped `~3 cm` shallow and slipped off the thin wire handle.
   - **Design Lesson**: Unconditional human priors distilled predominantly from open tabletops create negative transfer inside overhanging alcoves. Skill cards should express **geometry-conditioned branches** (e.g., top-down lowering on open surfaces vs. horizontal `pitch = 0` side-entry beneath overhanging shelves/hoods) or trigger selectively upon collision/stagnation.
