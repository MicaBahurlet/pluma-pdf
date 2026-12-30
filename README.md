# Pluma

Proyecto de un compresor de PDF nativo para macOS. Por ahora contiene una ventana SwiftUI de desarrollo y una prueba de enlace del módulo Core; todavía no procesa archivos.

Hecho por / Made by [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).

## Desarrollo

La app requiere macOS 14 o superior en Apple Silicon. Para compilar y probar, usar las Xcode Command Line Tools con Swift 6.0 o posterior. No hace falta instalar Xcode.

```sh
swift build
swift run Pluma
swift test --disable-xctest
```

- `Sources/App`: target `PlumaApp`, producto ejecutable `Pluma`.
- `Sources/Core`: target y producto de biblioteca `PlumaCore`; lógica de procesamiento independiente de la vista.
- `Tests/CoreTests`: target `PlumaCoreTests`, con Swift Testing (`import Testing`).
- `Sources/App/Resources/{en,es}.lproj/Localizable.strings`: textos de la app; el idioma de respaldo es inglés. El código de la ventana carga `Pluma_PlumaApp.bundle` desde `Contents/Resources` y usa `Bundle.module` cuando se ejecuta con SwiftPM. Agregar cada nueva clave en ambos idiomas.

## Empaquetado local

Guardar el original editable y una exportación de 1024 × 1024 en `Assets/AppIcon/`, y generar `Assets/AppIcon/AppIcon.icns` con `iconutil`. No hay un ícono definitivo en esta base.

```sh
./scripts/build-dmg.sh
```

El script compila para `arm64`, incluye el ícono y el bundle de recursos, firma la app de forma ad hoc y crea `dist/Pluma-0.1.0-arm64.dmg` con un acceso a `/Applications`. Se pueden indicar `VERSION` (formato `X.Y.Z`), `BUILD_NUMBER`, `ICON_PATH` y `OUTPUT_DIR` por entorno. Las rutas relativas parten de la raíz del repo. La firma ad hoc no equivale a firma Developer ID ni notarización.
