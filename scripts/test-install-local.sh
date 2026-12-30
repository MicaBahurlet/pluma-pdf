#!/bin/bash
set -euo pipefail

ROOT="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
TEST_DIR="$(mktemp -d "${TMPDIR:-/tmp}/pluma-install-test.XXXXXXXX")"
trap 'rm -rf -- "$TEST_DIR"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() { printf '%s\n' "$*" >&2; exit 1; }

expect_failure() {
    local message="$1" log="$TEST_DIR/install.log"
    shift
    if bash scripts/install-local.sh "$@" > "$log" 2>&1; then
        fail "La instalación debía fallar: $*"
    fi
    if ! grep -Fq -- "$message" "$log"; then
        cat "$log" >&2
        fail "No se encontró el error esperado: $message"
    fi
}

check_clean_staging() {
    if compgen -G "$1/.pluma-install.*" > /dev/null; then
        fail "Quedó un staging temporal en $1"
    fi
}

destination="$TEST_DIR/Carpeta temporal/Apps"
app="$destination/Pluma.app"
contents="$app/Contents"
resources="$contents/Resources"
bash scripts/install-local.sh --destination "$destination"
codesign --verify --strict "$app"
codesign -dv --verbose=4 "$app" 2>&1 | grep -Fx 'Signature=adhoc'
[[ "$(lipo -archs "$contents/MacOS/Pluma")" == arm64 ]]
[[ "$(plutil -extract CFBundleShortVersionString raw "$contents/Info.plist")" == 0.1.1 ]]
[[ "$(plutil -extract LSMinimumSystemVersion raw "$contents/Info.plist")" == 14.0 ]]
cmp Assets/AppIcon/AppIcon.icns "$resources/AppIcon.icns"
localized_resources="$resources/Pluma_PlumaApp.bundle"
if [[ -d "$localized_resources/Contents/Resources" ]]; then
    localized_resources="$localized_resources/Contents/Resources"
fi
for locale in en es; do
    plutil -lint "$localized_resources/$locale.lproj/Localizable.strings"
done
check_clean_staging "$destination"

inode="$(stat -f '%i' "$app")"
expect_failure 'Ya existe' --destination "$destination"
[[ "$(stat -f '%i' "$app")" == "$inode" ]]
codesign --verify --strict "$app"
check_clean_staging "$destination"

mkdir "$TEST_DIR/symlinks"
ln -s "$app" "$TEST_DIR/symlinks/Pluma.app"
expect_failure 'Ya existe' --destination "$TEST_DIR/symlinks"
[[ "$(readlink "$TEST_DIR/symlinks/Pluma.app")" == "$app" ]]
rm "$TEST_DIR/symlinks/Pluma.app"
ln -s "$TEST_DIR/ausente" "$TEST_DIR/symlinks/Pluma.app"
expect_failure 'Ya existe' --destination "$TEST_DIR/symlinks"
[[ "$(readlink "$TEST_DIR/symlinks/Pluma.app")" == "$TEST_DIR/ausente" ]]
[[ ! -e "$TEST_DIR/ausente" ]]
check_clean_staging "$TEST_DIR/symlinks"

ln -s /Applications "$TEST_DIR/system-apps"
expect_failure 'No se permite instalar en /Applications' --destination "$TEST_DIR/system-apps"
expect_failure 'Uso:' --destination

# Simulate an entry appearing after preflight, immediately before the real rename.
mkdir "$TEST_DIR/shims" "$TEST_DIR/colision"
REAL_SWIFT="$(command -v swift)"
export REAL_SWIFT
cat > "$TEST_DIR/shims/swift" <<'SHIM'
#!/bin/bash
set -euo pipefail
if [[ "$1" == */publish-local-app.swift ]]; then
    mkdir -- "$3"
    printf 'conservar\n' > "$3/marcador"
fi
exec "$REAL_SWIFT" "$@"
SHIM
chmod +x "$TEST_DIR/shims/swift"
PATH="$TEST_DIR/shims:$PATH" expect_failure 'Ya existe' --destination "$TEST_DIR/colision"
[[ "$(cat "$TEST_DIR/colision/Pluma.app/marcador")" == conservar ]]
[[ ! -e "$TEST_DIR/colision/Pluma.app/Pluma.app" ]]
check_clean_staging "$TEST_DIR/colision"

# A failed signature verification before publication must leave no bundle behind.
mkdir "$TEST_DIR/firma"
cat > "$TEST_DIR/shims/codesign" <<'SHIM'
#!/bin/bash
if [[ "$1" == --verify ]]; then
    printf 'Fallo de verificación simulado\n' >&2
    exit 1
fi
exec /usr/bin/codesign "$@"
SHIM
chmod +x "$TEST_DIR/shims/codesign"
PATH="$TEST_DIR/shims:$PATH" expect_failure 'Fallo de verificación simulado' --destination "$TEST_DIR/firma"
[[ ! -e "$TEST_DIR/firma/Pluma.app" && ! -L "$TEST_DIR/firma/Pluma.app" ]]
check_clean_staging "$TEST_DIR/firma"

# The default uses HOME; exercise it with an isolated home, never the real one.
mkdir "$TEST_DIR/home"
HOME="$TEST_DIR/home" bash scripts/install-local.sh
codesign --verify --strict "$TEST_DIR/home/Applications/Pluma.app"
check_clean_staging "$TEST_DIR/home/Applications"

printf 'Instalación local: pruebas correctas.\n'
