#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
key=user-web/uploads/debug/.link-key
if [ ! -s "$key" ]; then
  echo "Start the local bridge before linking a Mac." >&2
  exit 1
fi
adb="${ADB:-adb}"
"$adb" shell run-as com.rokid.bounty.dev sh -c "'umask 077 && mkdir -p files && cat > files/demo.key'" < "$key"
"$adb" exec-out run-as com.rokid.bounty.dev cat files/demo.key | cmp -s "$key" -
echo "Rokid Bounty Dev is linked to this Mac. Fully quit and relaunch the app to use it."
