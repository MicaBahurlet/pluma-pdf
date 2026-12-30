# Shared by build-dmg.sh and install-local.sh. Source from Bash.

die() { printf '%s\n' "$*" >&2; exit 1; }

configure_app_bundle() {
    APP_NAME="${1:-Pluma}"
    VERSION="${2:-0.1.1}"
    BUILD_NUMBER="${3:-1}"
    ICON_PATH="${4:-Assets/AppIcon/AppIcon.icns}"

    case "$APP_NAME" in
        Pluma) BUNDLE_ID=com.micaelabahurlet.pluma ;;
        Muda) BUNDLE_ID=com.micaelabahurlet.muda ;;
        *) die 'APP_NAME debe ser Pluma o Muda.' ;;
    esac
    RESOURCE_BUNDLE="${APP_NAME}_${APP_NAME}App.bundle"

    [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die 'VERSION debe tener el formato X.Y.Z.'
    [[ "$BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]] || die 'BUILD_NUMBER debe ser un entero positivo.'
    [[ -f "$ICON_PATH" && -s "$ICON_PATH" ]] || die "No se encontró el ícono .icns: $ICON_PATH"
    [[ "$(uname -s)" == Darwin ]] || die 'El empaquetado requiere macOS.'
    [[ "$(sips -g format "$ICON_PATH" | awk '/format:/ {print $2}')" == icns ]] \
        || die "El ícono no es un archivo ICNS válido: $ICON_PATH"
}

build_app_product() {
    swift build --configuration release --arch arm64 --product "$APP_NAME"
    BIN_DIR="$(swift build --configuration release --arch arm64 --show-bin-path)"
    [[ -x "$BIN_DIR/$APP_NAME" ]] || die "No se encontró el ejecutable $APP_NAME."
    [[ "$(lipo -archs "$BIN_DIR/$APP_NAME")" == arm64 ]] || die 'El ejecutable debe ser arm64.'
    [[ -d "$BIN_DIR/$RESOURCE_BUNDLE" ]] || die "No se encontró $RESOURCE_BUNDLE."
}

assemble_app_bundle() {
    local app="$1"
    local contents="$app/Contents"
    local resources="$contents/Resources"
    local plist="$contents/Info.plist"

    mkdir -p "$contents/MacOS" "$resources"
    install -m 755 "$BIN_DIR/$APP_NAME" "$contents/MacOS/$APP_NAME"
    install -m 644 "$ICON_PATH" "$resources/AppIcon.icns"
    ditto "$BIN_DIR/$RESOURCE_BUNDLE" "$resources/$RESOURCE_BUNDLE"

    plutil -create xml1 "$plist"
    plutil -insert CFBundleDevelopmentRegion -string en "$plist"
    plutil -insert CFBundleLocalizations -json '["en","es"]' "$plist"
    plutil -insert CFBundleExecutable -string "$APP_NAME" "$plist"
    plutil -insert CFBundleIconFile -string AppIcon.icns "$plist"
    plutil -insert CFBundleIdentifier -string "$BUNDLE_ID" "$plist"
    plutil -insert CFBundleInfoDictionaryVersion -string 6.0 "$plist"
    plutil -insert CFBundleName -string "$APP_NAME" "$plist"
    plutil -insert CFBundlePackageType -string APPL "$plist"
    plutil -insert CFBundleShortVersionString -string "$VERSION" "$plist"
    plutil -insert CFBundleVersion -string "$BUILD_NUMBER" "$plist"
    plutil -insert LSMinimumSystemVersion -string 14.0 "$plist"
    plutil -lint "$plist"

    codesign --force --sign - "$app"
    codesign --verify --strict "$app"
}
