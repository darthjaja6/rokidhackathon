# Rokid Bounty

Rokid Bounty lets people earn rewards by recording everyday tasks with Rokid Glasses. Pick a task on the web, scan its QR code, and tap the glasses to capture first-person video and motion data for robotics research.

[Web app](https://rokid-bounty-board.vercel.app/) · [Demo video](https://rokid-bounty-slides.vercel.app/demo) · [Presentation](https://rokid-bounty-slides.vercel.app/presentation) · [Slides](https://rokid-bounty-slides.vercel.app/)

## Try it without glasses

Open the [web app](https://rokid-bounty-board.vercel.app/) and choose **Login Sample User**. Find **Slice an Orange**, open **Steps**, then close the instructions and select **Claim on Glasses** to preview the QR screen. The [admin console](https://rokid-bounty-board.vercel.app/admin) shows sample recordings and analysis.

**Choose the QR code for the test you want.** Both paths use the same **Rokid Bounty Dev** APK from step 2.

| QR code | What happens after you scan |
| --- | --- |
| [Hosted web app](https://rokid-bounty-board.vercel.app/) → **Slice an Orange** | Preview the illustrated guide, capture a clip and browse the sample Gold reward. The clip stays on the glasses. The upload animation and $9.35 payout are simulated. |
| [Local web app](#3-start-the-local-bridge-and-display-the-qr-code) → any available task | Pair with your own computer, record video and motion, upload over Wi-Fi and check the result on the web. |

Only the debug APK recognizes the hosted orange preview. The release build uses local task codes.

## Build and test on your own devices

The capture test runs on a computer and ARM64 Rokid Glasses running Android API 32 or later. It requires no cloud credentials or GPU.

### 1. Build the web app

Install Node.js 22.12.0 or later in the 22.x series with npm. Run these commands in a terminal.

```sh
git clone https://github.com/darthjaja6/rokidhackathon.git
cd rokidhackathon
cd user-web
npm ci
npm run lint
npm run build
cd ..
```

The build writes to `user-web/dist/`. For a browser-only test, run `npm run dev --prefix user-web` and open the URL printed by Vite. For a hardware test, continue from the repository root.

### 2. Build and install the glasses app

Install JDK 17, Gradle 8.7, Android SDK Platform 34, Build Tools 34.0.0 and Android SDK Platform Tools. Set `JAVA_HOME` and `ANDROID_HOME`. Put `gradle` and `adb` on your PATH. This project uses a local Gradle installation.

Enable USB debugging on the glasses, connect them by USB and approve the debugging prompt. Check that `adb devices` lists the glasses as `device` before installing.

```sh
cd rokid-glasses-app
gradle :app:assembleDebug
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
cd ..
```

Open **Rokid Bounty Dev** on the glasses. The debug app installs alongside **Rokid Bounty**. If Android reports `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, the installed app uses a different signing key. Use a matching key or a clean test device to preserve existing data.

### 3. Start the local bridge and display the QR code

Connect the computer and glasses to the same trusted Wi-Fi network. Allow inbound traffic on port 8787 for HTTP uploads and UDP discovery. Open two terminals at the repository root.

**Terminal 1** — Start the bridge and leave it running.

```sh
cd user-web
npm run bridge
```

**Terminal 2** — Start the web app. The optional mirror and demo recorder start disabled.

```sh
cd user-web
npm run dev
```

Open Vite's local URL, usually [http://localhost:5173](http://localhost:5173). To show the code on a phone, open Vite's **Network** URL on the same Wi-Fi.

Select **Login Sample User → Slice an Orange → Claim on Glasses**. Look for **Wi-Fi bridge**, your computer's LAN address and **Ready**. If any are missing, check that the bridge is running and reopen the claim screen.

### 4. Record a short test and verify the upload

1. Open **Rokid Bounty Dev**, grant camera access and scan the local QR code. The browser confirms the scan. Swipe left on the right temple to see the next step and right to go back.
2. Tap the right temple once. Wait for the timer, record a steady 5–10 second clip of your workspace, then tap again to stop and upload.
3. On a pass, swipe through the reward tiers and tap to claim another task. Open **Status** in the same browser. Look for the new submission and its review result. Check the newest `user-web/uploads/rkd-*/` directory for `video.mp4`, `imu.jsonl` and `meta.json`.
4. Close the glasses app and press Ctrl+C in both terminals. The recording stays on your computer.

If scanning succeeds but the claim fails, check that the glasses can reach the displayed LAN address. Guest Wi-Fi can block connections between devices. If the review asks for a retry, check the clip length and motion samples. Keep the task upload under 160 MiB. At the target 16 Mbps, aim for 60 seconds or less. Failed uploads stay on the glasses.

## What this build demonstrates

The app captures real video and motion data. The local bridge checks duration, file size and sensor readings. It does not visually verify each action. Rewards and rankings are simulated. The local receipt uses the task price and the number of accepted submissions in the sample account. For example, Gold adds 10% to $8.50 for a total of $9.35.

See the [web and bridge guide](user-web/README.md) for the API. To save a continuous camera video with the green HUD and app sounds, follow the [optional Mac recording guide](rokid-glasses-app/DEMO.md). [3D hand reconstruction](mono3d/README.md) and [training results](results/beingh05_mono3d_3k/README.md) are separate from the capture test.
