# Skill Extraction & Distillation Pipeline

`pdi` converts raw first-person human manipulation videos into structured, skill-indexed episodes and canonical physical priors through a deterministic offline batch workflow.

## 1. Ingestion & Temporal Sampling

1. **Checksum-Verified Ingestion (`pdi ingest`)**
   - Every input video is verified against its manifest SHA-256 checksum, fully decoded and normalized via FFmpeg (`30 fps`, max dimension `640 px`), and probed for strictly increasing source presentation timestamps (PTS).
   - Appearance quality checks inspect evenly sampled frames for minimum duration, minimum resolution, dark-frame fraction, and flat-frame fraction.
   - Outputs never overwrite existing run directories (`FileExistsError` on collision).

2. **Sliding-Window Preparation (`pdi prepare-semantics`)**
   - Source videos are sampled at **2 FPS** (`configs/semantic.json`), retaining original frame IDs (`f0`, `f15`, ...) and exact PTS timestamps.
   - Each clip is partitioned into consecutive **16 s ownership intervals** padded with **±2 s of context frames** on both sides so manipulations straddling a window boundary remain visible in full.

## 2. Two-Stage Raw Skill Extraction (`pdi extract`)

Inspired by streaming skill discovery ([Video2Skill](https://andyzworks.github.io/video2skill/)), extraction splits perception from taxonomy management so visual evidence stays grounded while the skill vocabulary evolves cleanly across clips.

### Stage A — Event Grounding

For each window, chronological frames and their source frame IDs are sent to the vision-language model (`GROUND_PROMPT` in `src/pdi/semantic.py`) to produce a strict JSON `Grounding` record:

- **`objects`**: Every participating manipulated item, tool, container, or support surface, each linked to visible `evidence_ids`.
- **`events`**: Atomic state transitions rather than whole-task summaries:
  - **`pre_state`**: Scene state before hand/tool contact (`epistemic: "observed"`).
  - **`action`**: The manipulation performed (`epistemic: "observed"`).
  - **`post_state`**: Stable resulting state after completion (`epistemic: "observed"`).
  - **`bindings`**: Typed semantic roles (`object`, `source`, `destination`, `instrument` bound to object IDs; `direction`, `substance`, `state` bound to grounded text).
  - **`properties`**: Grounded physical attributes attached to the event:
    - `contact_region` — 2D description of where hands or tools touch the object.
    - `relation` — Spatial/support relationship between objects and surfaces.
    - `constraint` — Physical limits, clearance requirements, or backing forces.
    - `affordance` — Functional interaction supported by an object's geometry.
- **`uncertainties`**: Occluded, incomplete, or ambiguous transitions logged explicitly at the top level of `Grounding` instead of guessed.

**Temporal Ownership & Validation (`src/pdi/skills.py`)**:
- All `pre_state` frame citations must precede or coincide with `action`, and `action` must precede or coincide with `post_state`, with a strict positive gap between `pre_state` and `post_state`.
- Each event is anchored to its earliest `post_state` frame; only events whose anchor falls inside the window's half-open `[owner_start_s, owner_end_s)` interval are kept, preventing double-counting across overlapping windows.
- Observed facts and inferred physical hypotheses are explicitly separated (`observed` vs. `inferred`).

### Stage B — Emergent Skill Assignment

Starting from a minimal seed library (`pick` and `place` in `configs/skill-seed.json`), Stage B reviews the window frames, grounded events, and current library in chronological order and emits one decision per event:

- **`REUSE`**: Match an existing skill whose transformation semantics and role schema fit.
- **`CREATE`**: Register a new object-agnostic skill (snake_case ID, required/optional roles, generic precondition and effect) when a genuinely distinct manipulation appears (for example, `cut`).
- **`UNCERTAIN`**: Preserve the event without assigning a skill or mutating the library.

A deterministic reducer validates every decision, writes `library-seed.json` once at initialization, persists `library-after.json` after each window, appends before/after hashes to `decision-log.json`, and reloads the updated library for subsequent windows so newly discovered skills can be reused immediately.

## 3. Cross-Demonstration Skill Distillation (`pdi distill`)

Sequential extraction across many videos naturally produces overlapping or overly composite skill labels (for example, `relocate`, `relocate_into_container`, and `relocate_from_container`). Distillation turns those noisy raw candidates into compact physical priors in two stages (`src/pdi/distill.py`):

1. **Canonical Consolidation (`CONSOLIDATE_PROMPT`)**
   - Reviews all candidate skills, descriptions, and demonstration counts across the corpus.
   - Merges semantically equivalent transformations into clean canonical skill groups while keeping mechanically distinct actions separate (for example, linear track sliding vs. threaded unscrewing).
   - Enforces an exact partition: every input candidate skill ID must map to exactly one canonical group with no omissions or duplicates.

2. **Physical Prior Synthesis (`DISTILL_PROMPT`)**
   - Aggregates supporting demonstrations (`pre_state`, `action`, `post_state`, typed bindings, and extracted physical properties) for each canonical skill.
   - Synthesizes five structured knowledge categories:
     - **`invariants`** — Preconditions, core mechanics, and post-state criteria holding across scenes.
     - **`physical_constraints`** — Alignment, kinematic path, clearance, support, and stability rules.
     - **`affordances_and_contacts`** — Recurring grasp regions and object-part affordances.
     - **`strategy_variants`** — Conditional execution branches driven by object geometry, weight, or layout.
     - **`verification_cues`** — Observable post-action completion signals and failure indicators.
   - Every synthesized claim must cite valid `<episode_id>/<segment_id>` `demo_ref` values from the input demonstrations and retain its `observed` / `inferred` epistemic label.

## 4. Reproducibility & Checkpointing

- Both `pdi extract` and `pdi distill` persist request/response payloads, code and input SHA-256 digests, and per-stage checkpoints.
- Passing `--resume` validates that inputs, model, and code match the original run before reusing saved responses, preventing duplicate API calls.
- Invalid or incomplete model outputs fail fast rather than being silently repaired.
