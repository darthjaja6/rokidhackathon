# Contributor Bounty Web App (`user-web`)

`user-web` is the contributor-facing web frontend for **Rokid Bounty**, a crowdsourced embodied AI data platform for **Rokid Glasses**. Because robotics labs often need overlapping manipulation data, tasks are grouped into unified **3D spatial scenes** (`Home Kitchen`, `Dining & Counter`, `Retail Shop`, and `Smart Factory`, alongside upcoming sectors) rather than separate per-buyer lists.

## Visual System

All colors, typography (`Chakra Petch` + `JetBrains Mono`), spacing scales, and `0px` sharp geometry consume [`design/spec/tokens.css`](./design/spec/tokens.css) directly as a single CSS variable source.

## Application Views

After the pre-sign-in landing screen, a single full-width desktop topbar routes across five contributor views plus an internal **Admin** wireframe switch and a Rokid Glasses pairing modal:

1. **Sign-In & Read-Only Preview**: Full-bleed widescreen landing page introducing the 3-step capture loop (`Pick Scene` → `Record POV` → `Get Paid`), with Google sign-in and instant read-only bounty preview.
2. **3D Scenes & Setup-Photo Task Matcher**: Full-viewport Three.js PBR stage (`100vw × calc(100vh - 56px)`, `HDRLoader` studio IBL + `PCFShadowMap` shadows) displaying 6 solid Blender CAD spatial scenes (`4 Active` + `2 Coming Soon`). Entering an active scene (featured demo: **`Home Kitchen` — Slicing an Apple**) presents its task superset and lets the contributor snap or upload a photo of their physical setup to detect available items, recommend matching tasks from the superset, and dispatch 3-step guidance to Rokid Glasses.
3. **List**: Widescreen low-density bounty list filterable by scene and sortable by top payout or shortest duration (`$4.60`–`$8.50` per clip).
4. **Leaderboard**: Scene-by-scene contributor rankings featuring direct playback of each scene's `#01` top-scored first-person recording (`public/videos/*.mp4`).
5. **Assets**: Full-viewport master-detail 3D CAD turntable (`src/three/assetLibrary.ts`) inspecting the 18 workstation and sector `.glb` assemblies (alongside 2 architectural room shells in `public/models/*.glb`) built in Blender 4.0.
6. **My Status & Step-Level Rework Loop**: Upload and task-specific verification cockpit evaluating uploaded clips step by step (`01`–`03`), settling passing recordings immediately, and flagging incomplete clips as **`NEEDS REWORK`** with per-step diagnostic feedback and one-click re-dispatch to Rokid Glasses.
7. **Internal Admin Wireframe (`ADMIN`)**: Schematic internal dashboard wireframe mapping missing physical manipulation dimensions and scales in the training dataset (taxonomy TBD) to plain, non-technical everyday tasks across contributor scenes, with live bounty payout boosting.

## Rebuilding 3D CAD `.glb` Assets (Optional)

Pre-built binary `.glb` scenes and the `1k` studio `.hdr` environment (`public/models/`) are committed for zero-setup web builds. To regenerate them from scratch using headless **Blender 4.0** (`python3-numpy` installed) and CC0 meshes + HDRI from [Poly Haven](https://polyhaven.com):

```bash
cd user-web
blender --background --python scripts/build_blender_assets.py -- \
  --polyhaven-dir /tmp/polyhaven-raw \
  --out-dir public/models \
  --download
```

## Prototype Scope

This package is a self-contained hackathon prototype: **`Home Kitchen` (Slice & Core Apple into Wedges)** provides the full end-to-end setup-photo recommendation, step guidance, upload evaluation, and rework flow (supporting both real photo/video file uploads and one-click staged demo actions), while additional scenes, leaderboards, and the internal Admin dimension-gap wireframe run against client-side fixtures in [`src/data/mockData.ts`](./src/data/mockData.ts).

## Local Development & Vercel Deployment

```bash
cd user-web
npm install
npm run dev          # Start local Vite dev server
npm run build        # Type-check and build production bundle
```

When importing the repository on Vercel, set the project **Root Directory** to `user-web`.
