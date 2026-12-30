# Pluma web

Versión estática de Pluma. Comprime PDF en el navegador, sin cuentas ni subida de archivos. La base prevista de publicación es `/pluma-pdf/`; los recursos usan rutas relativas.

## Requisitos

Node.js 20 o posterior.

```sh
cd web
npm ci
npx playwright install chromium
npm test
npm run build
npm run preview
```

`npm test` ejecuta las pruebas del motor, arma `dist/` y abre la app en Chromium bajo `/pluma-pdf/`. `npm run preview` sirve esa misma base en `http://127.0.0.1:4173/pluma-pdf/`.

## Compresión

El motor reescribe imágenes incrustadas. No rasteriza páginas. Rechaza PDF cifrados, inválidos, resultados que no achican el archivo y copias que no conservan número de páginas, geometría, rotación o texto seleccionable.

Niveles:

- Alta calidad: 220 ppp, hasta 3200 píxeles, calidad JPEG 0,88.
- Equilibrado: 150 ppp, hasta 2200 píxeles, calidad JPEG 0,73.
- Más liviano: 96 ppp, hasta 1440 píxeles, calidad JPEG 0,52.

Los originales no se modifican. Cada resultado se descarga como `nombre-pluma.pdf`.

Hecho por [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).
