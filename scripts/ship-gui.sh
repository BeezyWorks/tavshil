#!/usr/bin/env bash
# Runs scripts/build-local.sh inside the logged-in user's GUI (Aqua) launchd
# domain instead of the calling shell. Over SSH the build has no GUI session,
# so codesign cannot reach the keychain and the watchOS widget fails with
# errSecInternalComponent. Needs the Mac to be logged in (screen may be locked).
#
# Each app+tag gets its own launchd label, and build-local.sh serializes builds
# machine-wide with a lock, so concurrent ships queue instead of killing each other.
#
# Usage: EXPO_TOKEN=... scripts/ship-gui.sh vX.Y.Z   (blocks until the build ends,
# streams the log, exits with the build's status)
set -euo pipefail
REF="${1:?usage: ship-gui.sh vX.Y.Z}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
APP="$(basename "$REPO")"
LOG="$HOME/Library/Logs/$APP-ship-$REF.log"
DONE="$(mktemp -u "${TMPDIR:-/tmp}/$APP-ship-done.XXXXXX")"
LABEL="com.beezyworks.ship.$APP.${REF//[^A-Za-z0-9.]/_}"
PLIST="$(mktemp "${TMPDIR:-/tmp}/$LABEL.XXXXXX.plist")"
UIDN="$(id -u)"
# Single-platform scripts (iOS only) take no platform argument.
if grep -q "ios|android|all" "$REPO/scripts/build-local.sh"; then PLAT="all "; else PLAT=""; fi
chmod 600 "$PLIST"
: > "$LOG"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>RunAtLoad</key><true/>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>EnvironmentVariables</key><dict>
    <key>EXPO_TOKEN</key><string>${EXPO_TOKEN:-}</string>
    <key>HOME</key><string>$HOME</string>
    <key>PATH</key><string>$PATH</string>
  </dict>
  <key>ProgramArguments</key><array>
    <string>/bin/zsh</string><string>-lc</string>
    <string>caffeinate -i scripts/build-local.sh ${PLAT}--ref $REF; echo \$? &gt; $DONE</string>
  </array>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UIDN" "$PLIST"
rm -f "$PLIST"
tail -f "$LOG" & TAIL=$!
while [[ ! -s "$DONE" ]]; do sleep 15; done
sleep 2; kill $TAIL 2>/dev/null || true
launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
RC="$(cat "$DONE")"; rm -f "$DONE"
exit "$RC"
