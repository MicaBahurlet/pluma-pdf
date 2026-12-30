#!/bin/bash
set -euo pipefail

ROOT="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT/scripts/app-bundle.sh"

usage() {
    printf 'Uso: bash scripts/install-local.sh [--destination <directorio>]\n'
    printf 'Destino predeterminado: ~/Applications. No reemplaza una instalación existente.\n'
}

case "$#" in
    0) requested="${HOME:?HOME no está definido}/Applications" ;;
    1)
        if [[ "$1" == --help || "$1" == -h ]]; then usage; exit 0; fi
        usage >&2; exit 2
        ;;
    2)
        if [[ "$1" != --destination || -z "$2" ]]; then usage >&2; exit 2; fi
        requested="$2"
        ;;
    *) usage >&2; exit 2 ;;
esac
[[ "$requested" == /* ]] || requested="$PWD/$requested"

require_native_toolchain() {
    [[ "$(uname -s)" == Darwin ]] || die 'La instalación requiere macOS 14 o superior.'
    [[ "$(uname -m)" == arm64 && "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" != 1 ]] \
        || die 'La instalación requiere Apple Silicon en modo nativo (sin Rosetta).'
    local os_release major swift_version swift_major
    os_release="$(sw_vers -productVersion)"
    major="${os_release%%.*}"
    [[ "$major" =~ ^[0-9]+$ && "$major" -ge 14 ]] || die 'La instalación requiere macOS 14 o superior.'
    [[ "$EUID" -ne 0 ]] || die 'Ejecutá el instalador como tu usuario, sin sudo.'

    swift_version="$(swift --version 2>/dev/null)" \
        || die 'No se encontró Swift: instalá las Xcode Command Line Tools con Swift 6 o posterior.'
    swift_major="$(printf '%s\n' "$swift_version" | awk '/^(Apple )?Swift version [0-9]+\./ { sub(/.*Swift version /, ""); sub(/\..*/, ""); print; exit }')"
    [[ "$swift_major" =~ ^[0-9]+$ && "$swift_major" -ge 6 ]] \
        || die 'La instalación requiere Swift 6 o posterior.'
    [[ "$swift_version" == *'Target: arm64-apple-macosx'* ]] \
        || die 'Seleccioná un toolchain Swift nativo de macOS arm64.'
}

reject_system_applications() {
    local path="$1"
    # Compare directory identity as well as resolving symlinks, so aliases
    # such as /System/Volumes/Data/Applications cannot bypass the check.
    while [[ "$path" != / ]]; do
        if [[ "$path" -ef /Applications ]]; then
            die 'No se permite instalar en /Applications ni en sus subdirectorios.'
        fi
        path="${path%/*}"
        path="${path:-/}"
    done
}

resolve_destination() (
    local path="$1" suffix='' leaf
    # Find the physical existing ancestor before creating any directories.
    while :; do
        while [[ "$path" != / && "$path" == */ ]]; do path="${path%/}"; done
        if [[ -d "$path" ]]; then break; fi
        if [[ -e "$path" || -L "$path" ]]; then
            die "El destino no es un directorio accesible: $path"
        fi
        leaf="${path##*/}"
        [[ "$leaf" != . && "$leaf" != .. ]] || die "No se puede resolver el destino: $1"
        suffix="/$leaf$suffix"
        path="${path%/*}"
        path="${path:-/}"
    done
    CDPATH= cd -P -- "$path" || die "No se puede acceder al destino: $path"
    reject_system_applications "$PWD"
    # Keep trailing newlines in the path when captured by command substitution.
    printf '%s.' "${PWD%/}$suffix"
)

check_app_path() {
    if [[ -e "$1" || -L "$1" ]]; then
        die "Ya existe $1. Mové manualmente la app o el enlace antes de volver a instalar."
    fi
}

require_native_toolchain
destination="$(resolve_destination "$requested")"
destination="${destination%.}"
destination="${destination:-/}"
check_app_path "${destination%/}/Pluma.app"

cd "$ROOT"
configure_app_bundle Pluma '' '' "$ROOT/Assets/AppIcon/AppIcon.icns"
build_app_product

destination="$(resolve_destination "$requested")"
destination="${destination%.}"
destination="${destination:-/}"
mkdir -p -- "$destination"
CDPATH= cd -P -- "$destination"
reject_system_applications "$PWD"
final_path="${PWD%/}/$APP_NAME.app"
check_app_path "$final_path"

# Stage on the destination volume so publication is a single atomic rename.
WORK_DIR="$(mktemp -d ./.pluma-install.XXXXXXXX)"
trap 'rm -rf -- "$WORK_DIR"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
staged_app="$WORK_DIR/$APP_NAME.app"
assemble_app_bundle "$staged_app"

# SwiftPM can emit a macOS-style resource bundle or a flat resource bundle.
localized_resources="$staged_app/Contents/Resources/$RESOURCE_BUNDLE"
if [[ -d "$localized_resources/Contents/Resources" ]]; then
    localized_resources="$localized_resources/Contents/Resources"
fi
for locale in en es; do
    plutil -lint "$localized_resources/$locale.lproj/Localizable.strings"
done

if swift "$ROOT/scripts/publish-local-app.swift" "$staged_app" "./$APP_NAME.app"; then
    printf 'Instalado: %s\n' "$final_path"
else
    check_app_path "$final_path"
    die 'No se instaló Pluma.'
fi
