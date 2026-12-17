# Rokid Bounty Web & Direct-Cloud API (`user-web`)

`user-web` powers the contributor mobile web experience (`/`), the internal desktop operations and stage console (`/admin`), and the Vercel Serverless API contract (`/api/*`) for **Rokid Bounty**, an embodied AI data marketplace built around **Rokid Glasses**.

Rather than forcing contributors to install a custom mobile relay app, Rokid Glasses (`AIUI .aix` via `fetch()` or native Android `.apk` over Wi-Fi) scan a single pairing QR code on the contributor's phone and communicate directly over `HTTPS` with the cloud backend.

## Visual System

All surfaces consume [`design/spec/tokens.css`](./design/spec/tokens.css) (`Night Deck`: `#080a0f` ground, `#111621` elevated deck, `#f1f5f9` primary ink, `#94a3b8` secondary slate, `#232d3f` structural hairlines, `#fcee09` high-voltage accent, `Chakra Petch` + `JetBrains Mono`, and `0px` sharp geometry). The internal `/admin` post-processing console extends `tokens.css` with a 12-color WCAG AA/AAA categorical skill palette and temporal phase colors documented in [`design/STYLE-admin.md`](./design/STYLE-admin.md).

## Split Application Routes

### 1. Contributor App (`/`)
Designed for mobile and responsive web contributors with zero internal taxonomy or admin clutter:
- **3D Spatial Scenes & Counter-Photo Matcher**: Full-viewport Three.js PBR stage (`HDRLoader` studio IBL + `PCFShadowMap` shadows) spanning 6 solid Blender CAD scenes (`Home Kitchen`, `Dining & Counter`, `Retail Shop`, `Smart Factory`, plus 2 upcoming sectors). Snapping or uploading a counter setup photo detects physical props and filters the scene's task superset into immediate recommendations.
- **Direct-Cloud QR Headset Pairing**: Encodes [`QrPairingPayload`](./src/api/contract.ts) (`sessionId`, `pairingToken`, `apiBase`, `activeSceneId`, `activeTaskId`) so Rokid Glasses link directly to the cloud server.
- **List, Leaderboard & 3D Asset Turntable**: Low-density task browser, per-scene `#01` first-person demonstration video showcase, and 18-assembly CAD inspector.
- **Segmented Step Status & Partial Rework**: Tracks locked bounty payouts and evaluates clips per step (`01`–`03`). When later steps fail quality checks (for example, blade occlusion on `Step 02–03`), earlier passed steps remain locked (`KEPT`) and only the failed steps are re-dispatched to Rokid Glasses.

### 2. Internal Post-Processing & Admin Console (`/admin`)
Isolated internal post-processing and dataset operations suite showing how first-person videos turn into consolidated robotics skills and closed-loop manipulation policies:
- **`01 · Video Grid`**: Low-density 4×3 visual video gallery across the 31-clip Wake Egocentric 10h Physical Data Index (`435` timed slices, `39` raw skills), with thumbnail multi-color slice bars, colored skill tags, `FEATURED (12)` / `ALL (31)` / 6-domain filters, and `+ INGEST MP4` for live USB-C cable clips.
- **`02 · Slice → Skill Detail`**: Prominent below-video multi-color `Video Slice → Skill` timeline with `Pre-State → Action → Post-State` sub-bars, auto-scrolling horizontal slice cards, raw-to-canonical skill lineage tags, live 3-phase inspector, typed role chips, physical badges, and per-slice skill readiness lift (`+Δ%`).
- **`03 · Policy Convergence & MuJoCo Eval`**: Real 400-epoch Flow Matching validation convergence curves (`71.99 → 2.40 mm` wrist position error, `16.40° → 0.77°` geodesic rotation error, `89.1%` grasp F1, `97.1%` completion accuracy) and 64-arm zero-shot bimanual MuJoCo closed-loop evaluation (`78.1%` per-arm success, `71.9%` zero-shot mirrored left-arm transfer with 95% Wilson CIs).
- **`04 · Skill Consolidation (`39 Raw → 22 Distilled`)`**: Interactive two-stage skill distillation analytics offering three switchable visualizations—**3-Stage Horizontal Sankey Flow**, **Three.js WebGL 3D Spatial Convergence Stage**, and **Clustered Bezier Merge Funnels**—paired with a 5-tab distilled rule inspector and one-click `demo_ref ↗` slice jumps.
- **`05 · Bounty & Stage Ops`**: Maps physical manipulation deficits to contributor tasks with `+$1.00` priority bounty boosting and live Rokid Glasses HUD / 3D queue monitoring synchronized across browser windows.

Static post-processing bundles (`public/pdi/corpus.json` and `public/pdi/training_eval.json`) are built deterministically by [`scripts/build_pdi_corpus.py`](./scripts/build_pdi_corpus.py) from [`../physical-data-index/assets/`](../physical-data-index/assets) and [`../results/`](../results).

## Cloud Backend Contract (`/api/*` + Supabase)

Shared TypeScript request/response schemas live in [`src/api/contract.ts`](./src/api/contract.ts), implemented by six Vercel Serverless endpoints under [`api/`](./api) and backed by [`../supabase/schema.sql`](../supabase/schema.sql):

| Endpoint | Caller | Purpose |
| :--- | :--- | :--- |
| `POST /api/glasses/pair` | Rokid Glasses | Exchanges scanned QR `pairingToken` for direct-cloud `sessionId` |
| `POST /api/glasses/scan-counter` | Rokid Glasses | Runs Gemini VLM prop detection on counter photo & filters scene tasks |
| `POST /api/sessions/dispatch-task` | Phone / Glasses | Locks task payout snapshot and computes fresh or partial-rework HUD steps |
| `POST /api/glasses/upload-step` | Rokid Glasses | Records segmented step `MP4` metadata and validates 60Hz IMU pitch/motion bounds |
| `POST /api/submissions/evaluate` | Glasses / Server | Evaluates pending step clips via VLM, settles payouts, and enqueues 3D post-processing |
| `POST /api/admin/boost-bounty` | Desktop `/admin` | Toggles `+$1.00` deficit boost when no headset is actively recording the task |

Until `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` are configured in Vercel environment settings, `/api/*` endpoints fail explicitly with HTTP `503` rather than masking missing configuration behind silent fallbacks.

## Local Development & Verification

```bash
cd user-web
npm install
npm run lint         # Run oxlint across src/ and api/
npm run build        # Type-check src/ + api/ (tsc -b) and build production bundle
npm run dev          # Start local Vite dev server (/ and /admin)
```
