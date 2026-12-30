#!/bin/bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
source "$ROOT/scripts/app-bundle.sh"

OUTPUT_DIR="${OUTPUT_DIR:-dist}"
configure_app_bundle "${APP_NAME:-}" "${VERSION:-}" "${BUILD_NUMBER:-}" "${ICON_PATH:-}"
build_app_product

mkdir -p -- "$OUTPUT_DIR"
OUTPUT_DIR="$(cd -- "$OUTPUT_DIR" && pwd)"
WORK_DIR="$(mktemp -d "$OUTPUT_DIR/.package.XXXXXXXX")"
trap 'rm -rf -- "$WORK_DIR"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

PAYLOAD="$WORK_DIR/payload"
DMG_NAME="$APP_NAME-$VERSION-arm64.dmg"

assemble_app_bundle "$PAYLOAD/$APP_NAME.app"
ln -s /Applications "$PAYLOAD/Applications"

hdiutil create -quiet -volname "$APP_NAME" -srcfolder "$PAYLOAD" -format UDZO "$WORK_DIR/$DMG_NAME"
hdiutil verify -quiet "$WORK_DIR/$DMG_NAME"
mv -f -- "$WORK_DIR/$DMG_NAME" "$OUTPUT_DIR/$DMG_NAME"
printf 'DMG: %s\n' "$OUTPUT_DIR/$DMG_NAME"
