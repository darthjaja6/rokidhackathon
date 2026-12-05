# Contributor Bounty Web App (`user-web`)

`user-web` is the contributor-facing web interface of our crowdsourced embodied AI data platform for **Rokid Glasses**. Everyday glasses owners claim household manipulation tasks as gamified bounties, record synchronized first-person video and 6-axis IMU streams hands-free, and earn instant payouts once automated quality screening approves their clips.

## Contributor Workflow

1. **Sign In & Pair Glasses**: Contributors sign in and display a one-time QR code on screen. Scanning this code from the standalone Rokid Glasses collector APK links the headset to the contributor's account over Wi-Fi.
2. **Claim & Deploy Bounties**: The Bounty Board lists manipulation contracts commissioned by robotics labs (dishwashing, garment folding, tool fastening) with difficulty tiers, remaining episode quotas, and streak-boosted payouts. Claiming a contract dispatches step-by-step instructions to the `480×640` optical waveguide HUD on the glasses, which contributors can also preview directly in the browser.
3. **Two-Stage Quality Gate**: Uploaded clips pass through a two-stage gate before payment:
   - **Physical Screening (`OpenCV`)**: Rejects recordings with severe motion blur or insufficient hand-in-frame coverage immediately, avoiding wasted downstream compute.
   - **Semantic Verification (`VLM`)**: Samples keyframes on physically valid clips to confirm all instructed task steps were completed before releasing payment and triggering GPU 3D post-processing.
4. **Payouts & Streak Progression**: Approved clips credit the contributor's withdrawable balance immediately, increment consecutive clean-capture streak multipliers (`1.00x` up to `1.50x`), and update cumulative season standings on the leaderboard.

## Running Locally & Deploying to Vercel

```bash
npm install
npm run dev          # Start local dev server
npx vercel --prod    # Deploy directly from user-web/ via Vercel CLI
```

When importing the repository on Vercel via Git, set the project **Root Directory** to `user-web` (`vercel.json` and the Node `>=22.12.0` engine requirement are preconfigured inside this folder).

## Current Prototype Scope & Backend Integration

To let frontend, Android APK, and backend work proceed in parallel during the hackathon, authentication, task state, and upload quality checks currently run against local in-memory mock data (`src/data/mockData.ts`) with interactive demo controls for simulating QR scans and clip uploads. Shared domain types in `src/types.ts` mirror the `Task & Account Service` and `Video Quality Check` boundaries in [architecture.html](../architecture.html) so mock handlers can be swapped cleanly for FastAPI endpoints.
