# Pluma web

Versión estática de Pluma. Comprime PDF en el navegador, sin cuentas ni subida de archivos. La base prevista de publicación es `/pluma-pdf/`; los recursos usan rutas relativas.

La app publicada está en [https://micabahurlet.github.io/pluma-pdf/](https://micabahurlet.github.io/pluma-pdf/). Cada push a `main` la prueba, construye y despliega con GitHub Pages.

## Requisitos

Node.js 20 o posterior. CI usa Node 22.

```sh
cd web
npm ci
npx playwright install chromium firefox webkit
npm test
npm run build
npm run preview
```

`npm test` ejecuta las pruebas del motor, arma `dist/` y abre la app en Chromium, WebKit y Firefox, más emulación iPhone y Android, bajo `/pluma-pdf/`. `npm run preview` sirve esa misma base en `http://127.0.0.1:4173/pluma-pdf/`, o en `PORT` si hace falta otro puerto.

## Uso

El nivel por defecto es **Equilibrado**. Arrastrá uno o varios PDF o elegilos con el selector. El lote se procesa de a un archivo. Un fallo o un archivo que no se reduce no detiene el resto. **Cancelar** termina el worker: se conservan las copias ya listas y no se publica el archivo en curso.

Los originales no se modifican. Cada resultado se descarga como `nombre-pluma.pdf`. Si ese nombre ya se usó en el mismo lote, se usa `nombre-pluma-2.pdf`, `nombre-pluma-3.pdf`, etc. El nombre se recorta para no superar 240 bytes UTF-8; si el nombre queda vacío, se usa `PDF`. Esas colisiones se resuelven entre las descargas del lote, no contra archivos del disco.

Con dos o más copias listas aparece **Descargar todos**, que baja `pluma-lote.zip`.

El idioma inicial sale de `localStorage` (`pluma-lang`) o, si no hay valor guardado, del idioma del navegador cuando empieza por `es`; si no, inglés. El botón de idioma alterna español e inglés. **Acerca de Pluma** muestra la descripción, la licencia MIT, los avisos de terceros y el crédito.

## PWA y sin conexión

Pluma web es una PWA instalable. El service worker usa la caché `pluma-pdf-` y, al activarse, borra solo cachés anteriores de Pluma. Después de la primera carga completa puede usarse sin conexión. **Instalar app** explica el aviso del navegador, Safari, Firefox y el celular.

## Compresión

El motor reescribe imágenes incrustadas. No rasteriza páginas ni usa Quartz. Rechaza PDF cifrados, inválidos, resultados que no achican el archivo y copias que no conservan número de páginas, geometría, rotación o texto seleccionable.

Niveles (los mismos ppp y topes de píxeles que la app Mac; la calidad JPEG va en escala 0–100):

- Alta calidad: 220 ppp, hasta 3200 píxeles, calidad JPEG 88.
- Equilibrado: 150 ppp, hasta 2200 píxeles, calidad JPEG 73.
- Más liviano: 96 ppp, hasta 1440 píxeles, calidad JPEG 52.

La web reescribe JPEG RGB/gris solo cuando hay que bajar la resolución, e imágenes Flate o sin filtro, escala de grises, ICC RGB, 1/2/4/16 bits y máscaras SMask cuando el resultado es más chico y conserva páginas, geometría, rotación y texto. Las imágenes Indexed se recomprimen sin cambiar la paleta. El CMYK Flate se reduce en el mismo espacio de color cuando supera los ppp del nivel. Los JPEG CMYK y otros formatos que no puede reinterpretar con fidelidad quedan intactos. En teléfonos y tabletas cada archivo se limita a 160 MiB; en escritorio, a 320 MiB. Una ventana angosta de escritorio no usa el tope móvil. El tope depende del dispositivo, no del ancho de la ventana.

## Licencias

`LICENSE` de esta carpeta es MIT (Copyright 2026 Micaela Bahurlet). El artefacto incluye `LICENSE.txt` y `THIRD_PARTY.txt`. En `main` no hay licencia en la raíz del repositorio.

Hecho por [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).
