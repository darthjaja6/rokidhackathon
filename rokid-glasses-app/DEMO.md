# Recording a glasses demo on macOS

Use an Apple Silicon Mac running macOS 14 or later with the Xcode Command Line Tools installed. Follow the [setup guide](../README.md#build-and-test-on-your-own-devices) to install the debug APK and start the local bridge and web app. Connect the glasses over USB and run `./rokid-glasses-app/link-demo.sh` once from the repository root. The script links this Dev installation to the local bridge. Fully quit and reopen Dev after linking. USB can then be disconnected. Use a trusted private Wi-Fi network and keep the bridge running through export. Transfers use unencrypted HTTP. The continuous demo video has an 8 GiB transfer limit, separate from the 160 MiB task upload limit.

1. Open the local web app on the Mac using the localhost URL and press Shift+D. Turn on the stream and recording.
2. Open Rokid Bounty Dev. Wait for **HD REC** and a rising frame count before showing the task QR. The mirror is a separate low-rate preview.
3. Tap to start and finish the task. The same camera encoder keeps the demo running through upload and settlement.
4. Turn off the stream to stop. Keep Dev available until saving finishes. The bridge cancels an unacknowledged recording request after 90 seconds. Sleep or leaving Dev stops capture. A task interrupted before the second tap remains on the glasses.

The composite is in `user-web/uploads/debug/<name>.mp4`. The matching `.sources/<name>/` directory contains `camera.mp4`, the green app-only `hud.mp4` and the timed HUD data. Both the composite and `hud.mp4` include scan and reward sounds triggered during capture. The camera file stays silent. No microphone is used. The HUD is drawn by the app. System menus outside Dev are excluded.

If a transfer fails, reconnect USB. Use `adb shell run-as com.rokid.bounty.dev ls files/demos` to find the session. Copy each of `camera.mp4`, `hud.bin` and `startMs` with `adb exec-out run-as com.rokid.bounty.dev cat files/demos/<id>/<file> > <directory>/<file>`. From the repository root, compile the exporter and render to a new file. Set `SOURCE_DIR` to the directory containing the three files and `OUTPUT_MP4` to a new output path.

```sh
mkdir -p user-web/uploads/debug/.bin
swiftc -O -target arm64-apple-macosx14.0 user-web/server/arMp4Writer.swift -o user-web/uploads/debug/.bin/ar_mp4_writer
user-web/uploads/debug/.bin/ar_mp4_writer "$SOURCE_DIR" "$OUTPUT_MP4"
```

Keep the original files until the output has been checked.

## Sound credits

The scan cue is an original single tone. The reward cue uses edited excerpts of ezwa’s public-domain recordings [Coin dropped on wooden floor](https://commons.wikimedia.org/wiki/File:Coin_dropped_on_wooden_floor.ogg) and [Coins dropped on wooden floor](https://commons.wikimedia.org/wiki/File:Coins_dropped_on_wooden_floor.ogg).
