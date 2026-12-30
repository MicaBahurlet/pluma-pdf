# Pluma

Compresor de PDF nativo para macOS. Pluma procesa los archivos en tu Mac: no necesita conexión ni sube documentos. La interfaz sigue el idioma de la app (español o inglés) y la apariencia del sistema.

Hecho por / Made by [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).

## Uso

1. Elegí **Alta calidad**, **Equilibrado** o **Más liviano**.
2. Arrastrá uno o varios PDF a la ventana o seleccionalos con **Elegir PDF**.
3. Revisá el peso antes y después y el porcentaje ahorrado. Usá **Mostrar en Finder** para encontrar cada copia.

Pluma guarda únicamente las copias más chicas, junto al original, con el sufijo `-pluma.pdf`. Si ya existe un archivo con ese nombre, usa `-pluma-2.pdf`, etc. Los originales nunca se modifican. Si cancelás, se conservan las copias ya terminadas; la escritura de Quartz en curso debe finalizar antes de que Pluma pueda descartar esa copia.

PDFKit aplica un filtro Quartz distinto por nivel a las imágenes incrustadas. Pluma no convierte las páginas enteras en imágenes ni agrega OCR; comprueba el número de páginas, su geometría y el texto seleccionable antes de guardar cada copia. Quartz puede cambiar el texto extraído de algunos PDF, por ejemplo si tienen fuentes con símbolos especiales. Pluma descarta esas copias. Los archivos mayormente vectoriales o ya optimizados pueden no reducirse y los PDF cifrados se rechazan, tengan o no contraseña de apertura. La reescritura no conserva las firmas digitales de la copia.

- **Alta calidad:** 220 ppp, hasta 3200 píxeles por lado, calidad JPEG 0,88.
- **Equilibrado:** 150 ppp, hasta 2200 píxeles por lado, calidad JPEG 0,73.
- **Más liviano:** 96 ppp, hasta 1440 píxeles por lado, calidad JPEG 0,52.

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

Las pruebas generan PDF reproducibles: un documento ilustrado, un escaneo con capa de texto seleccionable, un PDF vectorial mínimo, archivos cifrados y entradas inválidas. También cubren colisiones de nombres, procesamiento concurrente y cancelación parcial de un lote.

## Empaquetado local

`Assets/AppIcon/AppIcon.svg` es el original editable. El PNG exportado mide 1024 × 1024 y `AppIcon.icns` incluye las variantes estándar y Retina generadas con `iconutil`.

```sh
./scripts/build-dmg.sh
```

El script compila para `arm64`, incluye el ícono y el bundle de recursos, firma la app de forma ad hoc y crea `dist/Pluma-0.1.0-arm64.dmg` con un acceso a `/Applications`. Se pueden indicar `VERSION` (formato `X.Y.Z`), `BUILD_NUMBER`, `ICON_PATH` y `OUTPUT_DIR` por entorno. Las rutas relativas parten de la raíz del repo. La firma ad hoc no equivale a firma Developer ID ni notarización.

## Versiones y distribución

GitHub Actions ejecuta las pruebas en cada PR. Al subir un tag `vX.Y.Z` desde `main`, también ejecuta las pruebas, construye el DMG con esa versión y entrega el DMG y su SHA-256 como artefacto de CI y en una prerelease **privada**. Si ya hay una release para el tag, el workflow no reemplaza los archivos: comprobar si quedó como borrador antes de reintentar.

La beta pública se publica por separado y manualmente en `MicaBahurlet/mac-app-downloads`, sin credenciales de ese repositorio en CI. Verificar el artefacto del tag, copiarlo como `Pluma-X.Y.Z.dmg` y recalcular el checksum con ese nombre. Bajo el tag público `pluma-vX.Y.Z`, publicar una sola prerelease inmutable con ese DMG, su checksum y las notas de versión; si ya existe, verificarla sin sobrescribirla.

## Web

La carpeta `web/` contiene la versión estática para el navegador. No reemplaza la app nativa ni sus releases. Instrucciones en `web/README.md`.
