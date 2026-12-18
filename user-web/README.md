# Rokid Bounty Web, Live Glasses LAN Bridge & Admin Console (`user-web`)

`user-web` powers the mobile-first contributor bounty experience (`/`), the internal Wake-31 post-processing and dataset operations console (`/admin`), and the local Rokid Glasses Wi-Fi bridge server (`server/bridge.mjs`) for **Rokid Bounty**, a crowdsourced embodied AI data platform built around **Rokid Glasses**.

When running locally with hardware (`npm run bridge` + `rokid-glasses-app/`), Rokid Glasses scan a single-task `RB1`/`RB2` QR code on the web dashboard, stream headset telemetry and 100Hz hardware IMU recordings over LAN Wi-Fi, and mirror POV + HUD frames into the `Shift+D` AR debug dock (`server/arMp4Writer.swift`). When hosted statically on Vercel without a LAN bridge, the web app runs cleanly in interactive standalone demo mode with zero console errors.

## Visual System

All surfaces consume [`design/spec/tokens.css`](./design/spec/tokens.css) (`Night Deck`: `#080a0f` ground, `#111621` elevated deck, `#f1f5f9` primary ink, `#94a3b8` secondary slate, `#232d3f` structural hairlines, `#fcee09` high-voltage accent, `Chakra Petch` + `JetBrains Mono`, and `0px` sharp geometry). The contributor swipe feed follows [`design/STYLE-reel.md`](./design/STYLE-reel.md), the scene leaderboard follows [`design/STYLE-leaderboard.md`](./design/STYLE-leaderboard.md), and the `/admin` console extends `tokens.css` with a 12-color WCAG AA/AAA categorical skill palette documented in [`design/STYLE-admin.md`](./design/STYLE-admin.md).

## Application Routes

### 1. Contributor App (`/`)
Designed around low-density mobile usability and hands-free headset capture:
- **Short-Video Vertical Task Feed (`FEED`)**: Default full-screen vertical snap-scroll stream (`1` task per viewport) displaying live 109° POV video/imagery, scene filters, compact `$PAYOUT` and prop glimpse, and a tap/button slide-up `TaskDetailSheet` revealing required setup props, `01–03` HUD steps, auto-QC pass gates, and one-tap QR claim.
- **3D Spatial Scenes & Counter-Photo Matcher (`3D SCENES`)**: Full-viewport Three.js PBR stage (`HDRLoader` studio IBL + `PCFShadowMap` shadows) across 6 Blender CAD scenes (`Home Kitchen`, `Dining & Counter`, `Retail Shop`, `Smart Factory`, plus 2 upcoming sectors) with counter setup prop matching.
- **PDI-Grounded Leaderboard & 3D Asset Turntable (`LEADERBOARD` / `ASSETS`)**: Scene-by-scene `#01` Wake-31 egocentric recordings with synchronized below-video `Slice → Skill` tri-phase timelines, frame-observed physical claims, and contributor rankings alongside an 18-assembly CAD inspector.
- **Live Status & Step-Level Rework (`MY STATUS`)**: Receives real Rokid Glasses MP4 + 100Hz IMU recordings (or standalone demo simulations), checks segmented steps (`01–03`), settles payouts immediately, and re-dispatches partial rework only for failed steps.
- **Hidden AR Through-the-Lens Monitor (`Shift+D`)**: Live waveguide HUD + camera preview dock with one-click macOS `arMp4Writer.swift` clip recording when the LAN bridge is running.

### 2. Internal Post-Processing & Admin Console (`/admin`)
Isolated internal operations and robotics skill distillation console synchronized with `/` via `BroadcastChannel` and SSE:
- **`01 · Video Grid`**: 4-column visual gallery across the 31-episode Wake Egocentric 10h Physical Data Index (`435` timed slices, `39` raw skills), with thumbnail slice bars, scene filters, and `+ INGEST MP4`.
- **`02 · Slice → Skill Detail`**: Multi-color below-video `Slice → Skill` timeline, `Pre / Act / Post` sub-bars, horizontal slice stream, typed role bindings, physical property assertions, and per-slice skill readiness lift (`+Δ%`).
- **`03 · Policy Convergence & MuJoCo Eval`**: 400-epoch Flow Matching validation convergence (`71.99 → 2.40 mm` wrist error, `16.40° → 0.77°` geodesic rotation error, `89.1%` grasp F1, `97.1%` completion accuracy) and 64-arm zero-shot bimanual MuJoCo evaluation (`78.1%` per-arm, `71.9%` mirrored left-arm transfer with 95% Wilson CIs).
- **`04 · Skill Consolidation (`39 Raw → 22 Distilled`)`**: Switchable **3-Stage Horizontal Sankey Flow**, **Three.js 3D Spatial Convergence Stage**, and **Clustered Bezier Merge Funnels**, paired with a 5-tab distilled rule inspector and `demo_ref ↗` slice jumps.
- **`05 · Bounty & Stage Ops`**: Maps physical manipulation deficits to contributor tasks with `+$1.00` priority boosts and monitors live Rokid Glasses sessions.

Static post-processing bundles (`public/pdi/corpus.json` and `public/pdi/training_eval.json`) are built deterministically by [`scripts/build_pdi_corpus.py`](./scripts/build_pdi_corpus.py) from [`../physical-data-index/assets/`](../physical-data-index/assets) and [`../results/`](../results).

## LAN Bridge API (`server/bridge.mjs`)

Run locally alongside Vite (`npm run bridge` on port `8787`, proxied via [`vite.config.ts`](./vite.config.ts) on `/api` and `/uploads`):

| Endpoint | Caller | Purpose |
| :--- | :--- | :--- |
| `POST /api/session/prepare_claim` | Web `/` | Locks a single-task `RB1`/`RB2` QR claim token |
| `POST /api/glasses/pair` | Rokid Glasses APK | Claims the active task & fetches HUD steps |
| `GET /api/glasses/poll` | Rokid Glasses APK | Syncs battery telemetry & recording state |
| `POST /api/glasses/recording_state` | Rokid Glasses APK | Streams live temple touchpad recording clock |
| `POST /api/glasses/upload` | Rokid Glasses APK | Uploads 1080p MP4 + 100Hz IMU JSONL for QC |
| `POST /api/web/upload` | Web `/status` | Uploads a local video file for bridge evaluation |
| `POST /api/tasks/boost` | Desktop `/admin` | Toggles `+$1.00` deficit boost & broadcasts SSE |
| `GET /api/events` | Web `/` & `/admin` | Real-time SSE sync across web tabs |

## Local Development & Verification

```bash
cd user-web
npm install
npm run lint         # Run oxlint across src/
npm run build        # Type-check (tsc -b) and build production bundle
npm run bridge       # Optional: start local Rokid Glasses LAN Wi-Fi bridge (:8787)
npm run dev          # Start Vite dev server (/ and /admin)
```

## Automated Vercel Deployments (`main` & `staging`)

[`../.github/workflows/deploy-vercel.yml`](../.github/workflows/deploy-vercel.yml) runs `npm run lint`, `npm run build`, and [`scripts/deploy_vercel.mjs`](./scripts/deploy_vercel.mjs) whenever changes under `user-web/` are pushed:

| Git Branch | Vercel Project | Live URL |
| :--- | :--- | :--- |
| `main` | `rokid-bounty-board` | `https://rokid-bounty-board.vercel.app` (`/admin` for Admin Console) |
| `staging` | `rokid-bounty-board-staging` | `https://rokid-bounty-board-staging.vercel.app` (`/admin` for Admin Console) |

Requires one GitHub Repository Secret (`Settings → Secrets and variables → Actions → New repository secret`): `VERCEL_TOKEN`.
