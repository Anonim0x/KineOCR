# Trazo Studio (KineOCR)

Convierte imágenes en SVG editable: **OCR local**, gráficos independientes y fondo continuo.

## Cómo funciona

Todo el análisis se ejecuta **en el navegador**, sin APIs de pago ni servidor:

1. **OCR:** Tesseract.js (WASM) reconoce palabras y sus coordenadas. Los motores y los
   diccionarios (`eng`, `spa`) se sirven desde `public/tesseract/`, incluidos en el repositorio.
2. **Textos editables:** las palabras se agrupan en líneas/bloques; cada bloque conserva posición,
   tamaño, color estimado y alineación como nodo `<text>` del SVG.
3. **Gráficos independientes:** se comparan los píxeles con un fondo localmente suavizado y se
   extraen las regiones conectadas como PNG con canal alfa (recorte perimetral configurable).
4. **Fondo continuo:** se enmascaran textos y siluetas y se recompone el fondo mediante difusión
   multicapa, para que las capas se puedan mover sin dejar huecos.

No hay `GEMINI_API_KEY`, no hay llaves en `localStorage` y no se envía la imagen a ningún servicio.

## Desarrollo

```bash
npm install
npm run dev
```

Abre `http://localhost:3000`. Para OCR real, espera a que termine la carga del motor OCR la
primera vez (los archivos WASM y los modelos se cachean en el navegador).

```bash
npm run lint   # TypeScript
npm run build  # genera dist/
npm run preview
```

## GitHub Pages

- La raíz redirige a `./dist/` cuando Pages sirve la rama en modo **legacy**, y el build también
  está commiteado en `dist/`.
- Opcionalmente activa **Settings → Pages → Build and deployment → Source: GitHub Actions**: el
  workflow `.github/workflows/deploy-pages.yml` compila y publica `dist/` en cada push.

Tras cambiar el frontend, ejecuta `npm run build` y commitea `dist/` para que el modo legacy
sirva la versión nueva.

## Recursos OCR incluidos

`public/tesseract/` contiene:

- `worker.min.js` y los núcleos WASM LSTM (SIMD y no SIMD) de `tesseract.js-core`.
- `eng.traineddata.gz` y `spa.traineddata.gz` (modelos rápidos).

Para actualizarlos, copia los archivos desde `node_modules/tesseract.js/dist/` y
`node_modules/tesseract.js-core/` y descarga los modelos desde
`https://tessdata.projectnaptha.com/4.0.0_fast/`.

## Scripts

| Script | Uso |
| --- | --- |
| `npm run dev` | Servidor Express + Vite en desarrollo |
| `npm run build` | Genera `dist/` para GitHub Pages |
| `npm run preview` | Previsualiza `dist/` en local |
| `npm run lint` | Comprobación de tipos con TypeScript |
