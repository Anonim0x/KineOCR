# Trazo Studio (KineOCR)

Convierte imágenes en SVG editable: OCR geométrico, gráficos independientes y fondo continuo.

## Por qué no funcionaba en GitHub Pages

1. El proyecto está pensado para un servidor Express (`server.ts`) que llama a Gemini con
   `GEMINI_API_KEY`. GitHub Pages solo sirve archivos estáticos: no ejecuta Node ni Express.
2. El `fetch` a `/api/analyze-image` devolvía HTML 404 en Pages y se silenciaba con un
   fallback que generaba capas falsas sin avisar.
3. Las imágenes de ejemplo se pedían con rutas absolutas `/src/assets/...`. En una URL de
   proyecto (`https://usuario.github.io/KineOCR/`) esas rutas apuntan a la raíz del dominio
   y fallan.
4. No había workflow de GitHub Actions que compilara y publicara `dist/`.
5. `package.json` tenía `esbuild@^0.25` mientras Vite 8 necesita `^0.27 || ^0.28`, por lo
   que `npm install` fallaba.

## Estado después de estos cambios

- Las imágenes de ejemplo se importan con Vite, así que funcionan en raíz y en subrutas.
- `npm install` / `npm ci` funcionan y hay `package-lock.json`.
- Hay un workflow que compila y despliega a GitHub Pages.
- También se commitea `dist/` y la raíz redirige a `./dist/` cuando Pages está en modo
  **legacy/rama**, así que funciona aunque no cambies el Source a GitHub Actions.
- En Pages hay tres modos de análisis:
  1. **Sin configuración:** modo demostración explícito (banner ámbar), sin OCR fingido.
  2. **Con API key en el navegador:** botón «API key» en la cabecera; llama a Gemini
     directamente. Úsalo solo para prototipos o con claves restringidas por referidor.
  3. **Con backend externo:** define `VITE_ANALYSIS_API_URL` en el workflow/secret de
     Actions para apuntar a tu servidor Express.

## Desarrollo local (con OCR real)

```bash
npm install
cp .env.example .env
# Edita .env y pon tu GEMINI_API_KEY
npm run dev
```

Abre `http://localhost:3000`. El servidor Express sirve la app y el endpoint
`/api/analyze-image`.

## Despliegue en GitHub Pages

1. Sube este contenido a la rama `main` (o `master`) de tu repositorio.
2. Abre `https://<usuario>.github.io/<repo>/`.
3. La raíz redirige automáticamente a `./dist/`, donde está el build commiteado.
4. Opcionalmente cambia **Settings → Pages → Source: GitHub Actions** para que el workflow
   `.github/workflows/deploy-pages.yml` publique el build automáticamente.

> Tras cada cambio en el frontend, ejecuta `npm run build` y commitea `dist/` para que el
> modo legacy siga sirviendo la versión nueva.

> La clave de Gemini **no** debe ponerse en el repositorio ni en el workflow de Pages.
> Si usas el modo navegador, cada visitante introduce su propia clave.

### Backend externo opcional

Si despliegas `server.ts` en Cloud Run, Railway, Fly.io, etc., añade un secreto de
repositorio `VITE_ANALYSIS_API_URL` con la URL base del servidor y pásalo al build:

```yaml
- name: Build static site
  run: npm run build
  env:
    VITE_ANALYSIS_API_URL: ${{ secrets.VITE_ANALYSIS_API_URL }}
```

## Scripts

| Script | Uso |
| --- | --- |
| `npm run dev` | Servidor Express + Vite en desarrollo |
| `npm run build` | Genera `dist/` para GitHub Pages |
| `npm run preview` | Previsualiza `dist/` en local |
| `npm run lint` | Comprobación de tipos con TypeScript |
