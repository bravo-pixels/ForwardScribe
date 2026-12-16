#!/bin/bash
# Installs the notarized DMG for the current version onto this Mac. See DEPLOYMENT.md.
# Run scripts/release-macos.sh first. INSTALL_DIR overrides /Applications for testing.
#
# A local install isn't marked as downloaded, so it doesn't exercise Gatekeeper's
# first-launch check. Test a release's first install on another Mac.
set -euo pipefail

cd "$(dirname "$0")/.."

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
case "$(uname -m)" in
  arm64) ARCH="aarch64" ;;
  x86_64) ARCH="x64" ;;
  *) fail "Unsupported architecture: $(uname -m)" ;;
esac
DMG="src-tauri/target/release/bundle/dmg/ForwardScribe_${VERSION}_${ARCH}.dmg"
INSTALL_DIR="${INSTALL_DIR:-/Applications}"
APP="$INSTALL_DIR/ForwardScribe.app"

[ -f "$DMG" ] || fail "$DMG not found. Run scripts/release-macos.sh first."
xcrun stapler validate "$DMG" >/dev/null || fail "$DMG isn't notarized. Run scripts/release-macos.sh to build it."

# Quitting the app for the user could lose a save that's still pending.
if pgrep -f "$APP/Contents/MacOS/" >/dev/null; then
  fail "ForwardScribe is running. Quit it with Cmd+Q, then run this again."
fi

MOUNT_POINT="$(mktemp -d)"
hdiutil attach "$DMG" -nobrowse -readonly -quiet -mountpoint "$MOUNT_POINT"
trap 'hdiutil detach "$MOUNT_POINT" -quiet || true' EXIT

# Copy first, so a failed copy leaves the installed app untouched.
ditto "$MOUNT_POINT/ForwardScribe.app" "$APP.new"
codesign --verify --deep --strict "$APP.new" || fail "The copied app failed its signature check; $APP.new was left for inspection."

if [ -e "$APP" ]; then
  PREVIOUS="$HOME/.Trash/ForwardScribe $(date +%Y%m%d-%H%M%S).app"
  mv "$APP" "$PREVIOUS"
  echo "Moved the previous version to the Trash."
fi
mv "$APP.new" "$APP"

INSTALLED_VERSION="$(plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist")"
[ "$INSTALLED_VERSION" = "$VERSION" ] || fail "Installed version is $INSTALLED_VERSION, expected $VERSION."
ASSESSMENT="$(spctl -a -vv -t exec "$APP" 2>&1 || true)"
echo "$ASSESSMENT" | grep -qF "source=Notarized Developer ID" || fail "Gatekeeper didn't accept the installed app: $ASSESSMENT"

echo "Installed ForwardScribe $INSTALLED_VERSION at $APP"
