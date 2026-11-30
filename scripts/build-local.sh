#!/usr/bin/env bash
# Builds the iOS app on this machine with `eas build --local` (no EAS build credits) and submits the
# .ipa to TestFlight. iOS only.
#
# EAS stays the source of truth for signing credentials and build numbers (appVersionSource:
# remote + autoIncrement), so local and cloud builds never diverge.
#
# It only builds semver release tags (vX.Y.Z), from a throwaway git worktree, so
# your working tree (dirty or not) is never touched and every build in TestFlight maps back to an
# exact commit and changelog entry. CI cuts the tag after a push to main (semantic-release bumps
# package.json, which app.config.ts uses as the app version); `git pull --tags`, then ship.
#
# Usage: scripts/build-local.sh [options]        (or: pnpm ship)
#   --ref <vX.Y.Z>  semver release tag to build (default: latest)
#   --profile <n>   EAS build profile (default: production; others skip submit)
#   --no-submit     build only; leave the .ipa in .build-local/
#   --keep          keep the worktree afterwards (for debugging)
#   --interactive   let EAS prompt (Apple login, capability sync). Needed the first time, to create
#                   the App Store Connect record; afterwards put its id in eas.json as
#                   submit.production.ios.ascAppId so submits run unattended.
#
# Signing changes (a new capability such as Associated Domains) need Apple access: put an Admin App Store
# Connect API key in ~/.appstoreconnect/eas.env (see below) and they run without an Apple ID password.
set -euo pipefail

PROFILE="production"
REF=""
SUBMIT=1
KEEP=0
INTERACTIVE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile) PROFILE="$2"; shift ;;
    --ref) REF="$2"; shift ;;
    --no-submit) SUBMIT=0 ;;
    --keep) KEEP=1 ;;
    --interactive) INTERACTIVE=1 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
  shift
done

REPO="$(git rev-parse --show-toplevel)"
OUT="$REPO/.build-local"
EAS=(npx --yes eas-cli)
mkdir -p "$OUT"
die() { echo "error: $*" >&2; exit 1; }

# Only production builds are store-bound.
[[ "$PROFILE" != "production" ]] && SUBMIT=0

# App Store Connect API key (shared with EAS) for direct TestFlight uploads.
if [[ -z "${EXPO_ASC_KEY_ID:-}" && -f "$HOME/.appstoreconnect/eas.env" ]]; then
  set -a; . "$HOME/.appstoreconnect/eas.env"; set +a
fi
ASC_KEY_ID="${ASC_KEY_ID:-${EXPO_ASC_KEY_ID:-}}"
ASC_ISSUER_ID="${ASC_ISSUER_ID:-${EXPO_ASC_ISSUER_ID:-}}"
ASC_KEY_PATH="${ASC_KEY_PATH:-${EXPO_ASC_API_KEY_PATH:-}}"
ANDROID_PACKAGE="$(node -p "require('$REPO/app.json').expo.android?.package || ''" 2>/dev/null || true)"
# Optional Play service-account key for direct Android uploads (gitignored).
[[ -f "$REPO/.submit.env" ]] && { set -a; . "$REPO/.submit.env"; set +a; }


# EAS asks for the Apple Team ID on every iOS build; answer it from the environment or eas.json.
if [[ -z "${EXPO_APPLE_TEAM_ID:-}" ]]; then
  EXPO_APPLE_TEAM_ID="$(grep -oE '"appleTeamId": *"[A-Z0-9]{10}"' "$REPO/eas.json" | head -1 | grep -oE '[A-Z0-9]{10}' || true)"
  [[ -n "$EXPO_APPLE_TEAM_ID" ]] && export EXPO_APPLE_TEAM_ID
fi

# An App Store Connect API key (Admin) lets EAS sync capabilities and make provisioning profiles without an
# Apple ID password. It stays outside the repo: ~/.appstoreconnect/eas.env sets EXPO_ASC_API_KEY_PATH,
# EXPO_ASC_KEY_ID and EXPO_ASC_ISSUER_ID. Variables already in the environment win.
ASC_ENV="${TAVSHIL_ASC_ENV:-$HOME/.appstoreconnect/eas.env}"
if [[ -z "${EXPO_ASC_KEY_ID:-}" && -f "$ASC_ENV" ]]; then
  set -a
  # shellcheck source=/dev/null
  source "$ASC_ENV"
  set +a
  [[ -f "${EXPO_ASC_API_KEY_PATH:-}" ]] || die "EXPO_ASC_API_KEY_PATH in $ASC_ENV does not point to a .p8 file"
  echo "==> using App Store Connect API key ${EXPO_ASC_KEY_ID:-?} from $ASC_ENV"
fi

# --- preflight -------------------------------------------------------------
command -v pnpm >/dev/null || die "pnpm not found"
command -v xcodebuild >/dev/null || die "Xcode command line tools missing"
command -v pod >/dev/null || die "CocoaPods missing (brew install cocoapods)"
command -v fastlane >/dev/null || die "fastlane missing (brew install fastlane), required by eas build --local"
"${EAS[@]}" whoami >/dev/null 2>&1 || die "not logged in to EAS (run: npx eas-cli login, or set EXPO_TOKEN)"
if [[ $SUBMIT -eq 1 && $INTERACTIVE -eq 0 ]] && ! grep -q '"ascAppId"' "$REPO/eas.json"; then
  die "no ascAppId in eas.json: run 'pnpm ship --interactive' once to create the App Store Connect record, then add its id"
fi

# --- machine-wide lock -----------------------------------------------------
# One build at a time on this Mac across every app that uses this script
# (shared Xcode, CPU, caches). Others wait their turn; a lock left by a dead
# process is taken over. Released on exit.
LOCK="${SHIP_LOCK:-$HOME/.ship.lock}"
HAVE_LOCK=0
acquire_lock() {
  local holder waited=0
  while ! mkdir "$LOCK" 2>/dev/null; do
    holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
    if [[ -n "$holder" ]] && ! kill -0 "$holder" 2>/dev/null; then
      echo "==> clearing stale build lock (pid $holder gone)"; rm -rf "$LOCK"; continue
    fi
    if (( waited % 300 == 0 )); then
      echo "==> waiting for another build: $(cat "$LOCK/owner" 2>/dev/null || echo unknown)"
    fi
    sleep 15; waited=$((waited + 15))
  done
  HAVE_LOCK=1
  echo $$ > "$LOCK/pid"
  echo "$(basename "$REPO") ${REF:-latest}" > "$LOCK/owner"
}

# --- source tree -----------------------------------------------------------
WORKTREE=""
cleanup() {
  [[ $HAVE_LOCK -eq 1 ]] && rm -rf "$LOCK"
  if [[ -n "$WORKTREE" && $KEEP -eq 0 ]]; then
    git -C "$REPO" worktree remove --force "$WORKTREE" 2>/dev/null || true
  fi
}
trap cleanup EXIT

git -C "$REPO" fetch --tags --quiet || echo "warning: could not fetch tags, using local ones"
if [[ -z "$REF" ]]; then
  REF="$(git -C "$REPO" tag --list 'v*' --sort=-v:refname | head -1)"
  [[ -n "$REF" ]] || die "no release tag found (CI creates vX.Y.Z after a push to main)"
fi
[[ "$REF" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--ref must be a semver tag like v0.2.0 (got '$REF')"
git -C "$REPO" rev-parse -q --verify "refs/tags/$REF" >/dev/null || die "tag $REF does not exist"
SHA="$REF"

acquire_lock
WORKTREE="$(mktemp -d "${TMPDIR:-/tmp}/tavshil-build.XXXXXX")"
echo "==> Building $REF in $WORKTREE"
git -C "$REPO" worktree add --detach "$WORKTREE" "$SHA" >/dev/null
VERSION="$(node -p "require('$WORKTREE/package.json').version")"
[[ "v$VERSION" == "$REF" ]] || die "package.json version ($VERSION) does not match tag $REF"
# The calendar engine is a submodule (packages/engine).
git -C "$WORKTREE" submodule update --init --recursive --quiet
(cd "$WORKTREE" && pnpm install --frozen-lockfile)

# --- submit ----------------------------------------------------------------
# Direct uploads (no EAS submit) when credentials are present, else `eas submit`:
#   iOS      ASC_KEY_ID / ASC_ISSUER_ID / ASC_KEY_PATH (from ~/.appstoreconnect/eas.env) -> xcrun altool
#   Android  PLAY_JSON_KEY (service-account json, e.g. in .submit.env)                   -> fastlane supply
submit_ios_direct() {
  local ipa="$1" keydir="$HOME/.appstoreconnect/private_keys"
  mkdir -p "$keydir"
  [[ -f "$keydir/AuthKey_$ASC_KEY_ID.p8" ]] || cp "$ASC_KEY_PATH" "$keydir/AuthKey_$ASC_KEY_ID.p8"
  xcrun altool --upload-app --type ios --file "$ipa" \
    --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID"
}

submit_android_direct() {
  local aab="$1" track status
  track="$(node -p "require('$SRC/eas.json').submit['$ANDROID_SUBMIT_PROFILE'].android.track || 'internal'")"
  status="$(node -p "require('$SRC/eas.json').submit['$ANDROID_SUBMIT_PROFILE'].android.releaseStatus || 'completed'")"
  fastlane supply --aab "$aab" --package_name "$ANDROID_PACKAGE" --track "$track" \
    --release_status "$status" --json_key "$PLAY_JSON_KEY" --skip_upload_metadata \
    --skip_upload_images --skip_upload_screenshots --skip_upload_changelogs
}

submit_artifact() {
  local platform="$1" artifact="$2"
  if [[ "$platform" == "ios" && -n "${ASC_KEY_ID:-}" && -n "${ASC_ISSUER_ID:-}" && -f "${ASC_KEY_PATH:-}" ]]; then
    echo "==> [ios] uploading with altool"; submit_ios_direct "$artifact"; return
  fi
  if [[ "$platform" == "android" && -n "$ANDROID_PACKAGE" && -f "${PLAY_JSON_KEY:-}" ]]; then
    echo "==> [android] uploading with fastlane supply"; submit_android_direct "$artifact"; return
  fi
  echo "==> [$platform] no direct-upload credentials, using eas submit"
  local submit_profile="$PROFILE"
  [[ "$platform" == "android" ]] && submit_profile="${ANDROID_SUBMIT_PROFILE:-$PROFILE}"
  (cd "$SRC" && "${EAS[@]}" submit --platform "$platform" --profile "$submit_profile" \
      --path "$artifact" $NI)
}

# --- build + submit --------------------------------------------------------
NI="--non-interactive"
[[ $INTERACTIVE -eq 1 ]] && NI=""
ARTIFACT="$OUT/tavshil-${SHA}-ios-$(date +%Y%m%d-%H%M%S).ipa"

echo "==> building ($PROFILE)"
(cd "$WORKTREE" && "${EAS[@]}" build --platform ios --profile "$PROFILE" --local $NI --output "$ARTIFACT")
SRC="$WORKTREE"
echo "==> artifact: $ARTIFACT"

if [[ $SUBMIT -eq 1 ]]; then
  echo "==> submitting to TestFlight"
  submit_artifact ios "$ARTIFACT"
fi
echo "==> Done. Artifacts in $OUT"
