# Contributor Bounty Web App (`user-web`)

`user-web` is the contributor-facing web interface for our crowdsourced embodied AI data platform on **Rokid Glasses**. Everyday glasses owners sign in, claim household manipulation tasks from a bounty list, follow step-by-step prompts on the glasses HUD while recording, and track quality validation and payouts.

## User Flow

1. **Login**: Contributors land on a focused sign-in screen that outlines the 3-step recording loop before signing in via Google.
2. **Bounties**: A single-column bounty list highlights each task's cash payout per approved clip (`$3.80`–`$8.00`). Claiming a task previews the 3-step HUD guide and dispatches it to the paired Rokid Glasses.
3. **My Status**: Shows completed task count, total earnings, any active task currently on the glasses HUD, and the pipeline state of each uploaded recording (`Validating Quality...`, `Dataset Ready`, or `Needs Re-record`).
4. **Glasses**: Displays a scannable one-time QR code for linking the standalone Rokid Glasses APK to the contributor's account.

## Running Locally & Deploying to Vercel

```bash
cd user-web
npm install
npm run dev          # Start local dev server
npx vercel --prod    # Deploy directly via Vercel CLI
```

When importing the repository on Vercel via Git, set the project **Root Directory** to `user-web` (`vercel.json` and the Node `22.x` engine are preconfigured inside this folder).

## Current Prototype Scope

Authentication, task claiming, and upload quality validation currently run against local in-memory mock data (`src/data/mockData.ts`) so frontend, Android APK, and backend work can proceed independently. Shared interfaces in `src/types.ts` mirror the `Task & Account Service` and `Video Quality Check` boundaries in [architecture.html](../architecture.html).
