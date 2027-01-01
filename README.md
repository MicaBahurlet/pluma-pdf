# Pluma

Pluma comprime PDF. Hay una app nativa para macOS y una versión web estática. Ninguna pide cuenta ni sube documentos. En la Mac, la compresión no necesita conexión a internet; la interfaz sigue el idioma de la app (español o inglés) y la apariencia del sistema.

Hecho por / Made by [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).

La app web publicada está en [https://micabahurlet.github.io/pluma-pdf/](https://micabahurlet.github.io/pluma-pdf/).

## Uso

El nivel por defecto es **Equilibrado**.

1. Elegí **Alta calidad**, **Equilibrado** o **Más liviano**.
2. Arrastrá uno o varios PDF a la ventana o seleccionalos con **Elegir PDF**.
3. Revisá el peso antes y después y el porcentaje ahorrado. Usá **Mostrar en Finder** para encontrar cada copia.

Pluma procesa el lote de a un archivo, en el orden elegido. Un error no detiene el resto. Guarda únicamente las copias más chicas, junto al original, con el sufijo `-pluma.pdf`. Si ya existe un archivo con ese nombre, usa `-pluma-2.pdf`, etc. Los originales nunca se modifican. Si cancelás, se conservan las copias ya terminadas; la escritura de Quartz en curso debe finalizar antes de que Pluma pueda descartar esa copia.

PDFKit aplica un filtro Quartz distinto por nivel a las imágenes incrustadas. Pluma no convierte las páginas enteras en imágenes ni agrega OCR; comprueba el número de páginas, su geometría y el texto seleccionable antes de guardar cada copia. Quartz puede cambiar el texto extraído de algunos PDF, por ejemplo si tienen fuentes con símbolos especiales. Pluma descarta esas copias. Los archivos mayormente vectoriales o ya optimizados pueden no reducirse y los PDF cifrados se rechazan, tengan o no contraseña de apertura. La reescritura no conserva las firmas digitales de la copia.

- **Alta calidad:** 220 ppp, hasta 3200 píxeles por lado, calidad JPEG 0,88.
- **Equilibrado:** 150 ppp, hasta 2200 píxeles por lado, calidad JPEG 0,73.
- **Más liviano:** 96 ppp, hasta 1440 píxeles por lado, calidad JPEG 0,52.

El menú de la app abre **Acerca de Pluma**, con el crédito y el enlace al portfolio. En el `.app` empaquetado se muestra la versión; al ejecutar con SwiftPM, Acerca de usa `0.1.0` si no hay `Info.plist`.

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

La versión web requiere Node.js 20 o posterior. Instrucciones en `web/README.md`.

## Empaquetado local

`Assets/AppIcon/AppIcon.svg` es el original editable. El PNG exportado mide 1024 × 1024 y `AppIcon.icns` incluye las variantes estándar y Retina generadas con `iconutil`.

```sh
./scripts/build-dmg.sh
```

El script compila para `arm64`, incluye el ícono y el bundle de recursos, firma la app de forma ad hoc y crea `dist/Pluma-0.1.0-arm64.dmg` con un acceso a `/Applications`. El valor por defecto de `VERSION` en este árbol es `0.1.0`. Se pueden indicar `VERSION` (formato `X.Y.Z`), `BUILD_NUMBER`, `ICON_PATH` y `OUTPUT_DIR` por entorno. Las rutas relativas parten de la raíz del repo. La firma ad hoc no equivale a firma Developer ID ni notarización.

## Versiones y distribución

El repositorio [MicaBahurlet/pluma-pdf](https://github.com/MicaBahurlet/pluma-pdf) es público. Este árbol corresponde a `main` después de fusionar la app web y la interfaz actual.

- Cada PR ejecuta las pruebas Swift en Apple Silicon y las pruebas y el build de la app web.
- Cada push a `main` prueba, construye `web/dist` y lo publica en GitHub Pages: [https://micabahurlet.github.io/pluma-pdf/](https://micabahurlet.github.io/pluma-pdf/).
- Un tag `v*` ejecuta las pruebas Swift. El workflow arma el DMG, calcula el SHA-256 y publica una prerelease en este repositorio solo si el repositorio es **privado**. Hoy el repo es público, así que un tag en este remoto no genera ese DMG ni esa prerelease.

En GitHub, la release más reciente es [v0.1.1](https://github.com/MicaBahurlet/pluma-pdf/releases/tag/v0.1.1): solo código fuente, sin DMG, de una línea de commits distinta de `main`. El empaquetador de esta rama sigue en `0.1.0`.

Las betas públicas con DMG están en [MicaBahurlet/mac-app-downloads](https://github.com/MicaBahurlet/mac-app-downloads). La prerelease publicada de Pluma es `pluma-v0.1.0`. La beta pública se publica por separado y a mano, sin credenciales de ese repositorio en CI. Verificar el artefacto, copiarlo como `Pluma-X.Y.Z.dmg` y recalcular el checksum con ese nombre. Bajo el tag público `pluma-vX.Y.Z`, publicar una sola prerelease inmutable con ese DMG, su checksum y las notas de versión; si ya existe, verificarla sin sobrescribirla.

En este árbol no hay `LICENSE` en la raíz. La app web incluye `web/LICENSE` (MIT) y avisos de terceros.

## Web

La carpeta `web/` contiene Pluma web. Comprime PDF en el navegador con un motor propio (pdf-lib y pdf.js); no usa Quartz. No reemplaza la app nativa ni sus releases.

Los mismos tres niveles, con el mismo valor por defecto **Equilibrado**. Los originales no se modifican: el navegador descarga `nombre-pluma.pdf` o, si ese nombre ya se usó en el lote, `nombre-pluma-2.pdf`, etc. Con dos o más copias listas aparece **Descargar todos**, que baja `pluma-lote.zip`. Se puede instalar como PWA; después de la primera carga completa puede usarse sin conexión. En teléfonos y tabletas cada archivo se limita a 160 MiB; en escritorio, a 320 MiB.

Instrucciones y detalle del motor: `web/README.md`.
