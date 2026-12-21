# Physical Data Index (`pdi`)

Offline batch pipeline for turning first-person manipulation videos (such as Rokid Glasses recordings) into **grounded manipulation events**, an **emergent skill library**, and **distilled canonical physical priors** for robotics foundation models.

```mermaid
flowchart LR
    A["Raw Egocentric MP4s"] --> B["1. Ingest & QC<br/>pdi ingest"]
    B --> C["2. Frame Sampling<br/>pdi prepare-semantics"]
    C --> D["3. Skill Extraction<br/>pdi extract"]
    D --> E["4. Skill Distillation<br/>pdi distill"]
    E --> F["Skill-Indexed Corpus &<br/>Canonical Skill Library"]
```

## Overview

Raw egocentric recordings are hard for downstream models to search or learn from directly. `pdi` processes uploaded videos offline in four reproducible stages:

1. **Ingest & Quality Control (`pdi ingest`)** — Verifies file SHA-256 checksums, normalizes video streams via FFmpeg, records exact source-frame presentation timestamps (PTS), and rejects clips that fail duration, resolution, dark-frame, or flat-frame checks.
2. **Sliding-Window Preparation (`pdi prepare-semantics`)** — Samples accepted clips at 2 FPS using exact source timestamps and partitions them into overlapping 16 s ownership windows (±2 s boundary context) so actions crossing window edges are never split cleanly in half.
3. **Raw Skill Extraction (`pdi extract`)** — Runs a two-stage vision-language pass (e.g., `gemini-4-hydrogen`) over each window:
   - **Event Grounding**: Identifies participating objects, temporal state transitions (`pre_state → action → post_state` anchored to exact source frame IDs), and four grounded physical attributes (`contact_region`, `relation`, `constraint`, `affordance`), distinguishing directly `observed` facts from `inferred` physical hypotheses.
   - **Emergent Skill Assignment**: Maps each grounded event against a persistent skill library (`REUSE` an existing skill, `CREATE` a new object-agnostic skill, or mark `UNCERTAIN`), snapshotting and reloading the library after every window.
4. **Skill Distillation (`pdi distill`)** — Consolidates fragmented candidate skills discovered across clips into clean canonical skills, then distills cross-demonstration physical priors (`invariants`, `physical_constraints`, `affordances_and_contacts`, `strategy_variants`, and `verification_cues`) with traceable `demo_ref` citations.

See [docs/skill-extraction-and-distillation.md](docs/skill-extraction-and-distillation.md) for the full schema contract and design details, and [docs/robocasa-skill-mechanism-deepdive.md](docs/robocasa-skill-mechanism-deepdive.md) for behavioral analysis on RoboCasa.

## Setup

Requires **Python ≥ 3.11**, **[uv](https://docs.astral.sh/uv/)**, and **FFmpeg / ffprobe**. Run from `physical-data-index/`:

```sh
uv sync --frozen --extra gemini
source .venv/bin/activate
pdi --help
```

Set `GEMINI_API_KEY` in your local environment before executing live Gemini API calls (never commit keys to the repository):

```sh
export GEMINI_API_KEY="your-api-key"
```

## End-to-End Usage

### 1. Ingest a Video Manifest

Prepare a JSON manifest pointing to your local MP4 files (paths relative to `physical-data-index/`):

```json
{
  "dataset": "rokid",
  "source_url": "local",
  "license": "internal",
  "license_url": "local",
  "usage": "robotics-training",
  "episodes": [
    {
      "episode_id": "rokid-001-orange",
      "video_path": "data/rokid-001-orange.mp4",
      "sha256": "<64-char-sha256>",
      "task": "Slice an orange",
      "task_hint_origin": "user",
      "source_split": "train",
      "media_uri": "data/rokid-001-orange.mp4"
    }
  ]
}
```

Run quality control and ingestion:

```sh
pdi ingest --manifest manifests/rokid.json --output runs/ingested
```

### 2. Sample Frames & Build Semantic Windows

```sh
pdi prepare-semantics \
  --episodes runs/ingested/episodes.jsonl \
  --output runs/prepared
```

### 3. Extract Grounded Events & Emergent Skills

Without `--execute`, `pdi extract` runs a local dry run and writes the request preview without making billable API calls. Pass `--execute` to call Gemini (`--resume` verifies saved checkpoints and avoids repeating completed calls):

```sh
# Dry run (no API calls)
pdi extract \
  --prepared runs/prepared \
  --library configs/skill-seed.json \
  --model gemini-4-hydrogen \
  --output runs/extracted-plan

# Live extraction
pdi extract \
  --prepared runs/prepared \
  --library configs/skill-seed.json \
  --model gemini-4-hydrogen \
  --thinking-level MEDIUM \
  --execute \
  --output runs/extracted
```

Key outputs in `runs/extracted/`:
- `episodes.jsonl` — Unified episode records with grounded events, typed object bindings, and physical attributes.
- `library.json` — Emergent skill library updated across all windows.
- `decision-log.json` & `summary.json` — Ordered `REUSE` / `CREATE` / `UNCERTAIN` audit trail and counts.
- `<episode>/<window>/contact-sheet.jpg` — Annotated frame grids for visual review.

### 4. Consolidate & Distill Canonical Skills

Without `--execute`, `pdi distill` writes a local dry-run `plan.json` without making billable API calls. Pass `--execute` to run live consolidation and distillation (`--resume` reuses verified checkpoints):

```sh
pdi distill \
  --episodes runs/extracted/episodes.jsonl \
  --library runs/extracted/library.json \
  --model gemini-4-hydrogen \
  --thinking-level MEDIUM \
  --execute \
  --output runs/distilled
```

Key outputs in `runs/distilled/`:
- `consolidation.json` — Mapping from noisy raw candidate skills to canonical skill groups with rationale.
- `distilled-skills.json` — Structured distilled skill library containing invariants, physical constraints, affordances/contacts, strategy variants, and verification cues.
- `distilled-skills.md` — Human-readable Markdown skill cards rendered from `distilled-skills.json` for review and prompt injection.
- `summary.json` — Coverage counts across demonstrations and distilled attributes.

### 5. Review, Index & Validate

```sh
pdi annotate --episodes runs/extracted/episodes.jsonl --annotations reviewed.json --skills runs/extracted/library.json --output runs/reviewed.jsonl
pdi index --episodes runs/reviewed.jsonl --skills runs/extracted/library.json --output runs/index.json
pdi validate --episodes runs/reviewed.jsonl
```

## Project Layout

```text
physical-data-index/
├── configs/        # Default QC, sampling, and seed-skill configurations
├── docs/           # Pipeline specification and RoboCasa mechanism analysis
├── schemas/        # JSON Schemas for episodes, grounding, decisions, and libraries
├── src/pdi/        # Core Python package (ingest, sampling, extract, distill, CLI)
├── tests/          # Offline unit tests (no network or API key required)
├── assets/         # Pre-built corpus exports consumed by the web showcase
└── benchmark/      # Interactive RoboCasa benchmark comparison viewer
```

## Verification

Run the offline unit test suite (requires FFmpeg on `PATH`, no API key or GPU):

```sh
python -m unittest discover -s tests -v
```
