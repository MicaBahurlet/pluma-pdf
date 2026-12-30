# Pluma web

Versión estática de Pluma. Comprime PDF en el navegador, sin cuentas ni subida de archivos. La base prevista de publicación es `/pluma-pdf/`; los recursos usan rutas relativas.

## Requisitos

Node.js 20 o posterior.

```sh
cd web
npm ci
npx playwright install chromium firefox webkit
npm test
npm run build
npm run preview
```

`npm test` ejecuta las pruebas del motor, arma `dist/` y abre la app en Chromium, WebKit y Firefox, más emulación iPhone y Android, bajo `/pluma-pdf/`. `npm run preview` sirve esa misma base en `http://127.0.0.1:4173/pluma-pdf/`, o en `PORT` si hace falta otro puerto.

## Compresión

El motor reescribe imágenes incrustadas. No rasteriza páginas. Rechaza PDF cifrados, inválidos, resultados que no achican el archivo y copias que no conservan número de páginas, geometría, rotación o texto seleccionable.

Niveles:

- Alta calidad: 220 ppp, hasta 3200 píxeles, calidad JPEG 0,88.
- Equilibrado: 150 ppp, hasta 2200 píxeles, calidad JPEG 0,73.
- Más liviano: 96 ppp, hasta 1440 píxeles, calidad JPEG 0,52.

Los originales no se modifican. Cada resultado se descarga como `nombre-pluma.pdf`.

La web reescribe JPEG RGB/gris solo cuando hay que bajar la resolución, e imágenes Flate o sin filtro, escala de grises, ICC RGB, 1/2/4/16 bits y máscaras SMask cuando el resultado es más chico y conserva páginas, geometría, rotación y texto. Las imágenes Indexed se recomprimen sin cambiar la paleta. El CMYK Flate se reduce en el mismo espacio de color cuando supera los ppp del nivel. Los JPEG CMYK y otros formatos que no puede reinterpretar con fidelidad quedan intactos. En teléfonos y tabletas cada archivo se limita a 160 MiB; en escritorio, a 320 MiB. Una ventana angosta de escritorio no usa el tope móvil. El artefacto incluye `LICENSE.txt` y `THIRD_PARTY.txt`.

Hecho por [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).
