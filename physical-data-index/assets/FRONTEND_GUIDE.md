# PDI Wake-31 Frontend Reproduction Guide (For Coding Agents)

This directory contains the final extracted dataset assets required to build and reproduce the **PDI // WAKE-31** interactive web interface (`https://haowen.io/pdi-wake31/`), plus the newly added **22 Cross-Demonstration Distilled Skills**.

```mermaid
flowchart LR
    E["episodes.jsonl<br/>(31 Clips · 435 Timed Slices<br/>863 Physical Assertions · MP4 URLs)"] --> UI["PDI // WAKE-31 Web UI<br/>(01 GRID · 02 DETAIL · 04 STATS)"]
    L["library.json<br/>(39 Streaming Candidate Skills<br/>2 Seed + 37 Discovered)"] --> UI
    D["distilled-skills.json<br/>(22 Canonical Distilled Skills<br/>Invariants · Constraints · Variants)"] --> UI
    T["thumbs/wake-*.jpg<br/>(31 Episode Thumbnails)"] --> UI
```

---

## 1. Files & How They Join

No preprocessing service or backend is required. Load the three data files once at startup (or at build time in Vite / Next.js) and join them in memory:

### `episodes.jsonl` (31 lines, 1 JSON object per Wake episode)
- **Episode metadata & video URL**:
  - `episode_id`: e.g. `"wake-152"`
  - `media.source_duration_s`: episode duration in seconds (`1,502.5 s` / `25.04 min` total across 31 clips)
  - `provenance.task_hint`: raw dataset task description
  - `provenance.media_uri`: official pinned HuggingFace H.264 `.mp4` URL (`1920×1080`, supports HTTP `206` byte-range seeking directly in `<video>`). Normalized lightweight `640×360 @ 30fps` web mirrors follow `https://haowen.io/pdi-demo/media/${episode_id}.mp4`.
- **Grounded manipulation slices (`annotation.segments`, 435 total)**:
  - `id`: segment ID within the episode, e.g. `"w000-e1"`
  - `start_s`, `end_s`: slice time bounds in seconds
  - `skill_id`: references `library.json → skills[*].id` (`39` raw skills)
  - `task`: short natural-language description of the slice
  - `bindings`: `[{ role, value }]` where `value` resolves via `annotation.objects` (`{ id, label }`)
  - `properties` (`863` total across corpus: `711` `observed` / `152` `inferred`):
    - `kind`: `"contact_region"` (`413`) | `"relation"` (`304`) | `"affordance"` (`82`) | `"constraint"` (`64`)
    - `claim`: `{ text, epistemic: "observed" | "inferred", evidence_ids }`
- **Pre / Action / Post state transitions (`annotation.experiences`)**:
  - Matched `1:1` to `annotation.segments` via `segment_id === segment.id`.
  - Contains `pre_state`, `action`, and `post_state` (`{ text, epistemic: "observed", evidence_ids }`).
  - **Computing sub-phase time spans (`pre_range`, `act_range`, `post_range`)**: Build `frameTs = Object.fromEntries(ep.evidence.map(f => [f.id, f.timestamp_s]))`. For each of `pre_state`, `action`, `post_state`, collect `ts = claim.evidence_ids.map(id => frameTs[id]).filter(Number.isFinite)` and set `[Math.min(...ts), Math.max(...ts)]` (or `[segment.start_s, segment.end_s]` if `ts` is empty).

### `library.json` (39 raw streaming candidate skills)
- `skills[*]`: `{ id, origin: "seed" | "vlm", description, precondition, effect, roles, supporting_events }`.
- **Joining `supporting_events` & deriving `REUSE` vs. `CREATE`**:
  - `supporting_events` entries use `"<episode_id>/<window_id>/<event_id>"` (e.g. `"wake-152/w000/e1"`), which corresponds to `segment.id = "w000-e1"` (`"${episode_id}/${segment.id.replace('-', '/')}"`).
  - `2` skills (`pick`, `place`) have `origin === "seed"`. For each of the `37` skills with `origin === "vlm"`, its first occurrence `supporting_events[0]` is the exact `CREATE` slice (`37` `CREATE` slices total); all other `398` slices across the 435 segments are cross-video `REUSE` (`398 / 435 = 91.5%` reuse).

### `distilled-skills.json` (22 cross-demonstration canonical skills)
- Consolidates near-duplicate or composite streaming skills from `library.json` into **22 canonical physical skills**.
- `skills[*]`:
  - `canonical_id`, `description`, `summary`
  - `source_skill_ids`: array of `library.json` skill IDs merged into this canonical skill (`39 → 22` exact partition; invert this array to map any slice's `skill_id` → `canonical_id`).
  - `demonstration_count`, `sampled_demonstration_count`, `episode_count`, `episode_ids`
  - `invariants` (`74`), `physical_constraints` (`80`), `affordances_and_contacts` (`78`), `verification_cues` (`71`): each `{ text, epistemic: "observed" | "inferred", demo_refs }`
  - `strategy_variants` (`76`): each `{ name, when_used, mechanism, demo_refs }`
- **Joining `demo_refs`**: Every `demo_ref` uses `"<episode_id>/<segment.id>"` (e.g. `"wake-152/w000-e1"`), resolving directly to that episode and slice's `start_s` for one-click video jump.

### `thumbs/wake-*.jpg` (31 JPEG thumbnails, `640×360`)
- Keyed directly by `thumbs/${episode_id}.jpg`.

### `index.html` (Standalone working reference page)
- Self-contained reference implementation of `01 GRID`, `02 DETAIL`, and `04 STATS` wired to local `thumbs/wake-*.jpg` and direct HuggingFace `.mp4` streams—open directly in a browser (or via any static server) to preview the exact target layout, colors, and interactive behavior.

---

## 2. Display Titles, Scene Domains & Curated `4×3` Grid

To match `https://haowen.io/pdi-wake31/`, order episodes with the 24 expansion clips first followed by the original 7 clips (`wake-141, 142, 143, 147, 148, 198, 199`), and attach these display labels and domains:

- **Default `4×3 FEATURED (12)` episode IDs** (12 distinct manipulation families across all 6 domains):
  `["wake-152", "wake-154", "wake-222", "wake-174", "wake-177", "wake-236", "wake-119", "wake-092", "wake-208", "wake-207", "wake-142", "wake-148"]`
- **6 Scene Domains (filter tab order)**:
  1. `Drawers & Cabinets` (`7`): `wake-151` (*Drawer Put-In & Close I* / *Drawer I*), `wake-152` (*II* / *Drawer II*), `wake-153` (*III* / *Drawer III*), `wake-154` (*Cabinet Cup → Shelf I* / *Cabinet I*), `wake-155` (*II* / *Cabinet II*), `wake-121` (*Folded Laundry → Drawer I* / *Laundry Drawer I*), `wake-122` (*II* / *Laundry Drawer II*)
  2. `Controls & Closures` (`9`): `wake-221` (*Turn Knobs & Dials I* / *Knobs & Dials I*), `wake-222` (*II* / *Knobs & Dials II*), `wake-174` (*Press Buttons & Flip Switches* / *Buttons & Switches*), `wake-177` (*Container Put-In & Lid I* / *Container Lid I*), `wake-178` (*II* / *Container Lid II*), `wake-179` (*III* / *Container Lid III*), `wake-197` (*Screw & Unscrew Cap* / *Screw Cap*), `wake-236` (*Screw Lid onto Jar* / *Jar Lid*), `wake-140` (*Snap Plastic Lid Shut* / *Snap Lid*)
  3. `Stacking & Sorting` (`5`): `wake-208` (*Stack & Unstack Blocks I* / *Blocks I*), `wake-209` (*II* / *Blocks II*), `wake-210` (*III* / *Blocks III*), `wake-206` (*Sort Cutlery Sections I* / *Cutlery I*), `wake-207` (*II* / *Cutlery II*)
  4. `Containers & Pouring` (`3`): `wake-119` (*Nest Two Containers I* / *Nest Containers I*), `wake-120` (*II* / *Nest Containers II*), `wake-092` (*Pour Water to Fill Line* / *Pour Water*)
  5. `Workbench & Tooling` (`3`, batch `wake-7`): `wake-141` (*Tool Rack Sorting I* / *Tool Rack I*), `wake-142` (*II* / *Tool Rack II*), `wake-143` (*Cordless Drill → Case* / *Drill → Case*)
  6. `Dining & Counter` (`4`, batch `wake-7`): `wake-147` (*Dishes → Tray I*), `wake-148` (*Dishes → Tray II*), `wake-198` (*Cup Orientation I* / *Cup Orient I*), `wake-199` (*Cup Orientation II* / *Cup Orient II*)

---

## 3. Visual Design Tokens (Night Deck Terminal Theme)

Matches `rokid-bounty-board.vercel.app/admin` (`user-web` Night Deck design system):
- **Palette**: `--ground: #080a0f`, `--ground-alt: #111621`, `--ink: #f1f5f9`, `--ink-soft: #94a3b8`, `--ink-dim: #64748b`, `--hairline: #232d3f`, `--accent: #fcee09` (`--on-accent: #080a0f`), sharp `border-radius: 0px`.
- **Typography**: Display `"Chakra Petch", system-ui, sans-serif`; telemetry/badges/timestamps `"JetBrains Mono", ui-monospace, monospace` with `font-variant-numeric: tabular-nums`.
- **Semantic Colors**:
  - Phases: `PRE-STATE #38bdf8` · `ACTION #fbbf24` · `POST-STATE #34d399` · `CREATE #fb923c`
  - Assertions: `contact_region #fbbf24` · `relation #38bdf8` · `affordance #a78bfa` · `constraint #fb7185`
  - Epistemic: `observed #34d399` · `inferred #e879f9`
  - Skill palette (assign deterministically to skills sorted by frequency descending): `["#38bdf8", "#fb923c", "#fb7185", "#34d399", "#a78bfa", "#facc15", "#2dd4bf", "#f472b6", "#60a5fa", "#a3e635", "#e879f9", "#fdba74"]`.

---

## 4. Page Structure & Interactive Views

### Sticky Topbar
- Left wordmark: yellow `6×6` square + `PDI // WAKE-31` (clicks back to `01 GRID`).
- Center segmented nav: `01 GRID` · `02 DETAIL` · `04 STATS` (active tab shows the yellow `6×6` square). Switching away from `02 DETAIL` pauses `<video>`.
- Right telemetry pill: `31 EPS · 25.04M · WAKE 10H`.

### Tab `01 GRID` — `4×3` Featured & Domain Browser
- **Filter strip**: `4×3 FEATURED (12)` (default active), `ALL WAKE (31)`, and the 6 domain filter buttons with clip counts, followed by live summary `<N> CLIPS SHOWN · <M> SLICES · <K> SKILLS`.
- **4-column card grid** (`grid-template-columns: repeat(4, minmax(0, 1fr))`):
  - `16:9` thumbnail (`thumbs/<episode_id>.jpg`) with top-left `WAKE 10H` badge, bottom-right `<N> slices · <m:ss>` badge, and a `5px` bottom mini-timeline rendering each segment proportionally (`left: start_s / duration_s * 100%`, `width: (end_s - start_s) / duration_s * 100%`, colored by skill).
  - Card body: episode display title + top 2 most frequent skill tags in that clip + `+<remaining>` overflow tag.
  - Clicking any card opens `02 DETAIL` on that episode at slice `0`.

### Tab `02 DETAIL` — Live-Sync Dual-Column Inspector
- **Single-row top bar**: `← 01 GRID` button alongside a horizontally scrollable 31-clip pill bar (`34×20` thumbnail + `short_title` + slice count; active pill highlighted in `--accent` yellow and scrolled into view).
- **Left Column (`wf-panel`: Synchronized Video + Scrubber + Grounding)**:
  1. **Video & floating HUD**: `<video controls playsinline preload="metadata">` overlaid at top-left with active skill pill (dot colored by skill, or `#fb923c` if `CREATE`) and top-right with active phase pill (`PRE-STATE` / `ACTION` / `POST-STATE`, or `OBSERVING` / `IDLE` between segments).
  2. **Transport controls**: `▶ PLAY / ⏸ PAUSE` (`--accent` yellow button), `← PREV` (seeks to previous segment `start_s`), `NEXT →` (seeks to next segment `start_s`), keyboard shortcuts (`Space`, `ArrowLeft`, `ArrowRight` scoped to `02 DETAIL`), and `<current.toFixed(1)>s / <duration.toFixed(1)>s`.
  3. **Tri-phase timeline scrubber**: Click-to-seek rail displaying proportional segment blocks (`.active` highlighted in `--accent` yellow); inside the bottom of each block, render 3 colored sub-bars for `pre_range` (`#38bdf8`), `act_range` (`#fbbf24`), and `post_range` (`#34d399`), plus a live `--accent` vertical playhead.
  4. **Live 3-column phase cards (`PRE-STATE`, `ACTION`, `POST-STATE`)**: Updated via `requestAnimationFrame` during playback (`t < act_range[0]` → `pre`; `t < post_range[0]` → `act`; else `post`). Active card gets full opacity and colored top inset border; completed phases dim to `0.78`; upcoming to `0.45`.
  5. **Stacked physical grounding strip**: Render up to 2 `properties` of the active slice (prioritized `contact_region` → `affordance` → `constraint` → `relation`), one per row with colored uppercase kind badge + `claim.text`.
- **Right Column (`wf-panel`: Emergent & Distilled Skill Library)**:
  1. **Header & mode toggle**: KPI badges (`2 SEED → 39 SKILLS`, `22 DISTILLED`, `91% REUSE (398/435)`) and a toggle between **Distilled Canonical Skills (22)** and **Raw Streaming Skills (39)**.
  2. **Live Skill Spotlight** (auto-updates as `<video>` crosses into each slice):
     - *Raw (39) view*: skill `id`, `● LIVE REUSE` / `★ NEW SKILL CREATED` badge, `SEED` / `DISCOVERED` badge, `description`, 2-column `Precondition` & `Effect` boxes, and `OBSERVED ACROSS N VIDEOS` cross-video jump buttons (`short_title ×count`).
     - *Distilled (22) view*: active slice's `canonical_id`, merged `source_skill_ids` tags, `summary`, `invariants`, `physical_constraints`, `affordances_and_contacts`, `strategy_variants` (`name`: `when_used` → `mechanism`), and `verification_cues`, with clickable `demo_refs` chips that jump straight to the cited episode and slice `start_s`.
  3. **Scrollable 2-column skill grid**: All skills (22 distilled or 39 raw) sorted by demonstration count descending, showing `×count`, video count, proportional frequency bar, and live yellow/orange border highlight synced to playback. Clicking any skill card jumps to its first occurrence in the current episode (or switches episodes and seeks after `loadedmetadata`).

### Tab `04 STATS` — Two-Panel Raw → Distilled Consolidation Flow
- **Scope filter**: `ALL WAKE CORPUS (31)` (default) · `NEW EXPANSION ONLY (24)` · `4×3 FEATURED SLICE (12)`.
- **4-card KPI strip**:
  1. `WAKE 10H CORPUS`: `31 Eps · 25.04m` (`1503s normalized @ 30fps · 100% SHA256`)
  2. `SAMPLED SLICES`: `435 (91.5% Reuse)` (`398 REUSE · 37 CREATE`)
  3. `PHYSICAL ASSERTIONS`: `863 (82.4% Obs)` (`711 observed · 152 inferred`)
  4. `CONSOLIDATION RATIO`: `39 Raw → 22 Distilled` (`26 raw merged into 9 skills (-44%)`)
- **Vertical 2-Panel + Visual Bridge Layout** (clicking any raw skill chip, SVG ribbon/node, or distilled skill card synchronizes selection across all three layers; default selected canonical skill: `reorient`, the `6→1` merge):
  1. **Top Panel (`TOP · STAGE 1 · RAW STREAMING SKILLS`)**:
     - Filter strip: `ALL (39)` · `MERGED (26→9)` · `1:1 ATOMIC (13)`.
     - Dense responsive grid of all 39 raw skill chips colored by their target canonical skill hue, showing raw `skill_id`, `×count`, `SEED` / `VLM` origin, `→ canonical_id` (or `＝ 1:1`), and mini frequency bar. Chips belonging to the selected canonical lineage glow bright while unrelated chips dim to `0.42`.
  2. **Middle Visual Flow Bridge (`CONSOLIDATION & CROSS-DEMO DISTILLATION FLOW · 39 RAW → 22 CANONICAL`)**:
     - Zero-crossing clustered **SVG Bezier Funnel diagram**: 9 merged multi-source funnels on the left (`relocate 3→1`, `insert_and_seat 2→1`, `reorient 6→1`, `detach 4→1`, `attach 2→1`, `screw_closed 3→1`, `unscrew 2→1`, `fold 2→1`, `spread_and_flatten 2→1`) separated by a vertical dashed divider from the 13 `1:1` atomic primitives on the right.
     - Smooth cubic-bezier ribbons connect each top raw slot down into its bottom canonical bar, with waist merge badges (`6→1`, `4→1`, `3→1`, `2→1`) and animated dashed yellow flow lines pulsing downward along the active lineage.
     - Directly beneath the SVG: an **Active Lineage Equation bar** (`[raw_1 ×N] + [raw_2 ×M] ══▶ [canonical_id]`) with demonstration/video counts.
  3. **Bottom Panel (`BOTTOM · STAGE 2 · CROSS-DEMONSTRATION DISTILLED SKILLS (22)`)**:
     - Header KPI chips: `74 INVARIANTS` · `80 CONSTRAINTS` · `78 AFFORDANCES` · `76 VARIANTS` · `71 VERIFY CUES`.
     - 2-column master-detail layout: left scrollable 2-column grid of all 22 canonical skill cards (with `← N RAW` yellow merge badge or `1:1 ATOMIC` tag, merged `source_skill_ids` chips, and frequency bar); right live **Distilled Skill Inspector** displaying `description`, `summary`, `INVARIANTS`, `PHYSICAL CONSTRAINTS`, `AFFORDANCES & CONTACTS`, `STRATEGY VARIANTS` (`when_used` / `mechanism`), and `VERIFICATION CUES`, where every `demo_ref ↗` chip jumps straight into `02 DETAIL` at that exact episode and timestamp.
