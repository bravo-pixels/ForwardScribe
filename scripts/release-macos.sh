#!/bin/bash
# Builds a Developer ID signed, notarized, stapled ForwardScribe app and DMG.
# See DEPLOYMENT.md. `--preflight` checks the setup without building.
#
# Every result is verified here because neither step reports its own failure
# usefully: Tauri logs "skipping app notarization" and still exits 0 when its
# credentials are incomplete, and it never notarizes the DMG it builds.
set -euo pipefail

NOTARY_PROFILE="forwardscribe-notary"
ACCEPTED_SOURCE="source=Notarized Developer ID"

cd "$(dirname "$0")/.."

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

[ -f .env.signing ] || fail ".env.signing not found. See DEPLOYMENT.md."
# shellcheck disable=SC1091
. ./.env.signing

for name in APPLE_SIGNING_IDENTITY APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_PATH; do
  [ -n "${!name:-}" ] || fail "$name is not set in .env.signing."
done
[ -r "$APPLE_API_KEY_PATH" ] || fail "Can't read the API key at $APPLE_API_KEY_PATH."

security find-identity -v -p codesigning | grep -qF "\"$APPLE_SIGNING_IDENTITY\"" ||
  fail "Signing identity not found in the keychain: $APPLE_SIGNING_IDENTITY"
xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null ||
  fail "Notary profile $NOTARY_PROFILE didn't work. See DEPLOYMENT.md."

VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
case "$(uname -m)" in
  arm64) ARCH="aarch64" ;;
  x86_64) ARCH="x64" ;;
  *) fail "Unsupported architecture: $(uname -m)" ;;
esac
BUNDLE_DIR="src-tauri/target/release/bundle"
APP="$BUNDLE_DIR/macos/ForwardScribe.app"
DMG="$BUNDLE_DIR/dmg/ForwardScribe_${VERSION}_${ARCH}.dmg"

echo "Preflight passed for ForwardScribe $VERSION ($ARCH)."
if [ "${1:-}" = "--preflight" ]; then
  exit 0
fi

if [ -n "$(git status --porcelain)" ]; then
  git status --short >&2
  fail "The working tree has uncommitted changes, so this build wouldn't match a commit."
fi

# Keep any earlier DMG for this version instead of letting the build replace it.
if [ -e "$DMG" ]; then
  mkdir -p "$BUNDLE_DIR/rejected"
  mv "$DMG" "$BUNDLE_DIR/rejected/$(basename "$DMG").$(date +%Y%m%d-%H%M%S).rejected"
fi

echo "==> Building, signing, and notarizing the app"
npm run tauri build
[ -d "$APP" ] || fail "Build finished but $APP is missing."
[ -f "$DMG" ] || fail "Build finished but $DMG is missing."

echo "==> Verifying the app"
codesign --verify --deep --strict "$APP" || fail "App signature is invalid."
SIGNATURE="$(codesign -dv --verbose=2 "$APP" 2>&1)"
echo "$SIGNATURE" | grep -qF "Authority=$APPLE_SIGNING_IDENTITY" || fail "App isn't signed by $APPLE_SIGNING_IDENTITY."
echo "$SIGNATURE" | grep -Eq 'flags=.*runtime' || fail "App doesn't have the hardened runtime."
if codesign -d --entitlements - "$APP" 2>/dev/null | grep -q 'get-task-allow'; then
  fail "App has the get-task-allow entitlement, which notarization rejects."
fi
xcrun stapler validate "$APP" || fail "App has no notarization ticket stapled. Check the build log for 'skipping app notarization'."
APP_ASSESSMENT="$(spctl -a -vv -t exec "$APP" 2>&1 || true)"
echo "$APP_ASSESSMENT"
echo "$APP_ASSESSMENT" | grep -qF "$ACCEPTED_SOURCE" || fail "Gatekeeper didn't accept the app."

echo "==> Notarizing the DMG"
SUBMISSION="$(xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json)" ||
  fail "DMG submission failed: $SUBMISSION"
read_field() {
  node -e 'console.log(JSON.parse(process.argv[1])[process.argv[2]] ?? "")' "$SUBMISSION" "$1"
}
if [ "$(read_field status)" != "Accepted" ]; then
  fail "Apple returned status '$(read_field status)'. For the reason, run: xcrun notarytool log $(read_field id) --keychain-profile $NOTARY_PROFILE"
fi
xcrun stapler staple "$DMG" || fail "Couldn't staple the ticket to the DMG."

echo "==> Verifying the DMG"
xcrun stapler validate "$DMG" || fail "DMG has no notarization ticket stapled."
DMG_ASSESSMENT="$(spctl -a -vv -t open --context context:primary-signature "$DMG" 2>&1 || true)"
echo "$DMG_ASSESSMENT"
echo "$DMG_ASSESSMENT" | grep -qF "$ACCEPTED_SOURCE" || fail "Gatekeeper didn't accept the DMG."

# The copy users drag to /Applications must carry its own ticket, so that it
# still opens if Apple's servers can't be reached.
MOUNT_POINT="$(mktemp -d)"
hdiutil attach "$DMG" -nobrowse -readonly -quiet -mountpoint "$MOUNT_POINT"
trap 'hdiutil detach "$MOUNT_POINT" -quiet || true' EXIT
xcrun stapler validate "$MOUNT_POINT/ForwardScribe.app" || fail "The app inside the DMG has no ticket stapled."

echo
echo "Notarized: $DMG"
echo "Next: test a real install. See 'Testing a release' in DEPLOYMENT.md."
