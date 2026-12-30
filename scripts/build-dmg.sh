#!/bin/bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

APP_NAME="${APP_NAME:-Pluma}"
case "$APP_NAME" in
    Pluma) BUNDLE_ID=com.micaelabahurlet.pluma ;;
    Muda) BUNDLE_ID=com.micaelabahurlet.muda ;;
    *) printf 'APP_NAME debe ser Pluma o Muda.\n' >&2; exit 1 ;;
esac
RESOURCE_BUNDLE="${APP_NAME}_${APP_NAME}App.bundle"
VERSION="${VERSION:-0.1.0}"
BUILD_NUMBER="${BUILD_NUMBER:-1}"
ICON_PATH="${ICON_PATH:-Assets/AppIcon/AppIcon.icns}"
OUTPUT_DIR="${OUTPUT_DIR:-dist}"

die() { printf '%s\n' "$*" >&2; exit 1; }

[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die 'VERSION debe tener el formato X.Y.Z.'
[[ "$BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]] || die 'BUILD_NUMBER debe ser un entero positivo.'
[[ -f "$ICON_PATH" && -s "$ICON_PATH" ]] || die "No se encontró el ícono .icns: $ICON_PATH"
[[ "$(uname -s)" == Darwin ]] || die 'El empaquetado requiere macOS.'
[[ "$(sips -g format "$ICON_PATH" | awk '/format:/ {print $2}')" == icns ]] \
    || die "El ícono no es un archivo ICNS válido: $ICON_PATH"

swift build --configuration release --arch arm64 --product "$APP_NAME"
BIN_DIR="$(swift build --configuration release --arch arm64 --show-bin-path)"
[[ -x "$BIN_DIR/$APP_NAME" ]] || die "No se encontró el ejecutable $APP_NAME."
[[ "$(lipo -archs "$BIN_DIR/$APP_NAME")" == arm64 ]] || die 'El ejecutable debe ser arm64.'
[[ -d "$BIN_DIR/$RESOURCE_BUNDLE" ]] || die "No se encontró $RESOURCE_BUNDLE."

mkdir -p -- "$OUTPUT_DIR"
OUTPUT_DIR="$(cd -- "$OUTPUT_DIR" && pwd)"
WORK_DIR="$(mktemp -d "$OUTPUT_DIR/.package.XXXXXXXX")"
trap 'rm -rf -- "$WORK_DIR"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

PAYLOAD="$WORK_DIR/payload"
CONTENTS="$PAYLOAD/$APP_NAME.app/Contents"
RESOURCES="$CONTENTS/Resources"
PLIST="$CONTENTS/Info.plist"
DMG_NAME="$APP_NAME-$VERSION-arm64.dmg"

mkdir -p "$CONTENTS/MacOS" "$RESOURCES"
install -m 755 "$BIN_DIR/$APP_NAME" "$CONTENTS/MacOS/$APP_NAME"
install -m 644 "$ICON_PATH" "$RESOURCES/AppIcon.icns"
ditto "$BIN_DIR/$RESOURCE_BUNDLE" "$RESOURCES/$RESOURCE_BUNDLE"

plutil -create xml1 "$PLIST"
plutil -insert CFBundleDevelopmentRegion -string en "$PLIST"
plutil -insert CFBundleLocalizations -json '["en","es"]' "$PLIST"
plutil -insert CFBundleExecutable -string "$APP_NAME" "$PLIST"
plutil -insert CFBundleIconFile -string AppIcon.icns "$PLIST"
plutil -insert CFBundleIdentifier -string "$BUNDLE_ID" "$PLIST"
plutil -insert CFBundleInfoDictionaryVersion -string 6.0 "$PLIST"
plutil -insert CFBundleName -string "$APP_NAME" "$PLIST"
plutil -insert CFBundlePackageType -string APPL "$PLIST"
plutil -insert CFBundleShortVersionString -string "$VERSION" "$PLIST"
plutil -insert CFBundleVersion -string "$BUILD_NUMBER" "$PLIST"
plutil -insert LSMinimumSystemVersion -string 14.0 "$PLIST"
plutil -lint "$PLIST"

codesign --force --sign - "$PAYLOAD/$APP_NAME.app"
codesign --verify --strict "$PAYLOAD/$APP_NAME.app"
ln -s /Applications "$PAYLOAD/Applications"

hdiutil create -quiet -volname "$APP_NAME" -srcfolder "$PAYLOAD" -format UDZO "$WORK_DIR/$DMG_NAME"
hdiutil verify -quiet "$WORK_DIR/$DMG_NAME"
mv -f -- "$WORK_DIR/$DMG_NAME" "$OUTPUT_DIR/$DMG_NAME"
printf 'DMG: %s\n' "$OUTPUT_DIR/$DMG_NAME"
