# Contributor Bounty Web App (`user-web`)

`user-web` is the contributor-facing web frontend for **Rokid Bounty**, a crowdsourced embodied AI data platform for **Rokid Glasses**. Because multiple robotics labs often request overlapping manipulation data, bounties are organized into unified **3D spatial scenes** (`Dining & Counter`, `Retail Shop`, and `Smart Factory`, alongside upcoming sectors) rather than separate per-buyer lists.

## Visual System

All colors, typography (`Chakra Petch` + `JetBrains Mono`), spacing scales, and `0px` sharp geometry consume [`design/spec/tokens.css`](./design/spec/tokens.css) directly as a single CSS variable source.

## Application Views

After the pre-sign-in landing screen, a single full-width desktop topbar routes across four workspaces alongside a quick Rokid Glasses hardware modal:

1. **Sign-In & Read-Only Preview**: Full-bleed widescreen landing page introducing the 3-step capture loop (`Pick Scene` → `Record POV` → `Get Paid`), with Google sign-in and instant read-only bounty preview.
2. **3D Scenes (Full-Bleed Default Stage)**: Full-viewport Three.js PBR stage (`100vw × calc(100vh - 56px)`, `HDRLoader` studio IBL + `PCFShadowMap` shadows) displaying 6 solid Blender CAD spatial scenes (`3 Active` + `3 Coming Soon`) without permanent sidebars. Clicking an active scene glides inside its 4-workstation 3D room; clicking a workstation opens a compact floating detail card for one-click dispatch to Rokid Glasses.
3. **List**: Widescreen low-density bounty list filterable by scene and sortable by top payout or shortest duration, highlighting cash rewards (`$4.50`–`$8.00` per clip).
4. **Assets**: Full-viewport master-detail 3D CAD turntable (`src/three/assetLibrary.ts`) inspecting the solid `.glb` assemblies (`public/models/*.glb`) built in Blender 4.0.
5. **My Status & Glasses Link**: Action-first upload and verification cockpit, settled balance and pass-rate metrics, exception-focused submission history, and state-aware QR pairing modal for Rokid Glasses.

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

This package is currently a self-contained frontend prototype: sign-in, headset pairing state, task claiming, and the OpenCV + VLM verification flow run against client-side mock state in [`src/data/mockData.ts`](./src/data/mockData.ts) so frontend, Android headset, and backend services can be developed in parallel.

## Local Development & Vercel Deployment

```bash
cd user-web
npm install
npm run dev          # Start local Vite dev server
npm run build        # Type-check and build production bundle
```

When importing the repository on Vercel, set the project **Root Directory** to `user-web`.
