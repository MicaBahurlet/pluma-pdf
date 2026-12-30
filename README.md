# Pluma

[English](README.en.md)

Compresor de PDF nativo para macOS. Pluma procesa los archivos en tu Mac: no necesita conexión ni sube documentos. La interfaz sigue el idioma de la app (español o inglés) y la apariencia del sistema.

Hecho por / Made by [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).

## Instalar desde código fuente

Pluma 0.1.1 requiere macOS 14 o superior en Apple Silicon, en modo nativo (sin Rosetta), y Swift 6.0 o posterior. Si te faltan las Command Line Tools, instalalas con `xcode-select --install` y comprobá la versión activa con `swift --version`. No hace falta instalar Xcode.

Descargá y descomprimí el código fuente del tag `v0.1.1`, o abrí tu clon ubicado en ese tag. Desde la raíz del código fuente, ejecutá:

```sh
bash scripts/install-local.sh
```

Cuando termine, abrí `Pluma.app` desde `~/Applications` (la carpeta de tu usuario). El instalador compila, firma la app localmente con firma ad hoc y verifica la firma antes de instalarla. No abre la app, no necesita `sudo`, no monta un DMG ni modifica Gatekeeper o la cuarentena. La app no tiene firma Developer ID ni está notarizada.

Para elegir otro destino, usá `bash scripts/install-local.sh --destination "/ruta/a/otra carpeta"`; si la ruta es relativa, se interpreta desde donde invocás el script. Se crea la carpeta si no existe. No se permite `/Applications` ni sus subdirectorios, incluso mediante enlaces. Si ya hay algo llamado `Pluma.app` en el destino, incluso un enlace simbólico roto, la instalación falla sin reemplazarlo. Para actualizar, mové manualmente la app o el enlace anterior fuera de esa ruta y volvé a ejecutar el instalador.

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
bash scripts/test-install-local.sh
```

- `Sources/App`: target `PlumaApp`, producto ejecutable `Pluma`.
- `Sources/Core`: target y producto de biblioteca `PlumaCore`; lógica de procesamiento independiente de la vista.
- `Tests/CoreTests`: target `PlumaCoreTests`, con Swift Testing (`import Testing`).
- `Sources/App/Resources/{en,es}.lproj/Localizable.strings`: textos de la app; el idioma de respaldo es inglés. El código de la ventana carga `Pluma_PlumaApp.bundle` desde `Contents/Resources` y usa `Bundle.module` cuando se ejecuta con SwiftPM. Agregar cada nueva clave en ambos idiomas.

Las pruebas generan PDF reproducibles: un documento ilustrado, un escaneo con capa de texto seleccionable, un PDF vectorial mínimo, archivos cifrados y entradas inválidas. También cubren colisiones de nombres, procesamiento concurrente y cancelación parcial de un lote.

Las pruebas del instalador usan solo destinos temporales, incluido un `HOME` de prueba. Verifican el bundle armado, la firma y que no se sobrescriban instalaciones o enlaces existentes.

## Empaquetado local

`Assets/AppIcon/AppIcon.svg` es el original editable. El PNG exportado mide 1024 × 1024 y `AppIcon.icns` incluye las variantes estándar y Retina generadas con `iconutil`.

```sh
./scripts/build-dmg.sh
```

El script compila para `arm64`, incluye el ícono y el bundle de recursos, firma la app de forma ad hoc y crea `dist/Pluma-0.1.1-arm64.dmg` con un acceso a `/Applications` dentro de la imagen. Se pueden indicar `VERSION` (formato `X.Y.Z`), `BUILD_NUMBER`, `ICON_PATH` y `OUTPUT_DIR` por entorno. Las rutas relativas parten de la raíz del repo.

## Versiones y distribución

GitHub Actions ejecuta las pruebas de Swift y del instalador en PRs, incluidos los de forks, con permisos de solo lectura y sin secretos adicionales. También ejecuta las pruebas para los tags `vX.Y.Z`.

Desde 0.1.1, las releases de este repositorio distribuyen únicamente código fuente. `main` está bloqueada: los PR se abren para revisión y no se fusionan. El tag `vX.Y.Z` apunta al commit de la rama de release que pasó las pruebas. GitHub genera los archivos de código fuente; la release no adjunta un DMG. El empaquetador sigue disponible para uso local.

## Licencia

[MIT](LICENSE) © 2026 Micaela Bahurlet.
