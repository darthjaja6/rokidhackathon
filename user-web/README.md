# Contributor Bounty Web App (`user-web`)

`user-web` is the contributor-facing web frontend for **Rokid Bounty**, a crowdsourced embodied AI data platform for **Rokid Glasses**. Because multiple robotics labs often request overlapping manipulation data, bounties are organized into unified **3D spatial scenes** (`Dining & Counter`, `Retail Shop`, and `Smart Factory`, alongside upcoming sectors) rather than separate per-buyer lists.

## Visual System

All colors, typography (`Chakra Petch` + `JetBrains Mono`), spacing scales, and `0px` sharp geometry consume [`design/spec/tokens.css`](./design/spec/tokens.css) directly as a single CSS variable source.

## Application Views

1. **Sign-In & Read-Only Preview**: Full-bleed landing page introducing the 3-step capture loop (`Pick 3D Scene` → `Record POV` → `Get Paid`), with options to sign in or browse open bounties in read-only preview mode.
2. **Bounties (`3D Scene` / `List View` / `3D Assets`)**:
   - **3D Scene View (Default)**: Interactive Three.js PBR stage (`HDRLoader` studio IBL + `PCFShadowMap` real-time shadows) showing 6 solid Blender CAD spatial sectors (`3 Active` + `3 Coming Soon`). Selecting an active sector zooms into its interior 3D workstations—each framed by a `109° POV` capture boundary—to inspect rewards and dispatch HUD steps.
   - **List View**: High-contrast aligned flat list filterable by scene, highlighting cash payouts (`$4.50`–`$8.00` per verified clip).
   - **3D Assets**: Interactive 3D CAD turntable catalog (`src/three/assetLibrary.ts`) loading solid `.glb` assemblies (`public/models/*.glb`) built in Blender 4.0.
3. **My Status**: Tracks settled earnings, verified clip count, QC pass rate, and two-stage verification (`OpenCV 109° FOV` + `VLM 3-step check`) followed by episode settlement.
4. **Glasses**: Generates a QR matrix for pairing the Rokid Glasses companion app.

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
