import { createWorker } from "tesseract.js";
import type {
  BackgroundInfo,
  RawAnalysisImageObject,
  RawAnalysisResponse,
  RawAnalysisTextBlock,
} from "../types/studio";

type ProgressFn = (message: string) => void;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface OcrLine {
  text: string;
  box: Rect;
  fontSize: number;
  color: string;
  fontFamily: string;
  fontWeight: string;
  align: "left" | "center" | "right";
}

let workerPromise: Promise<Awaited<ReturnType<typeof createWorker>>> | null = null;

function assetUrl(name: string): string {
  return new URL(`tesseract/${name}`, document.baseURI).href;
}

async function getWorker(
  onProgress: ProgressFn
): Promise<Awaited<ReturnType<typeof createWorker>>> {
  if (!workerPromise) {
    onProgress("Cargando motor OCR local...");
    workerPromise = createWorker("eng+spa", 1, {
      workerPath: assetUrl("worker.min.js"),
      corePath: assetUrl(""),
      langPath: assetUrl(""),
      gzip: true,
      cacheMethod: "none",
      logger: (m) => {
        if (m.status === "recognizing text") {
          onProgress(`Reconociendo texto... ${Math.round(m.progress * 100)}%`);
        }
      },
    });
  }
  const worker = await workerPromise;
  await worker.setParameters({
    tessedit_pageseg_mode: "11" as never, // SPARSE_TEXT: carteles con texto disperso
    preserve_interword_spaces: "1",
  });
  return worker;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Prepara una copia en escala de grises con contraste ampliado para mejorar el OCR. */
function prepareOcrCanvas(source: HTMLCanvasElement): {
  canvas: HTMLCanvasElement;
  scale: number;
} {
  const scale = clamp(2000 / Math.max(source.width, source.height), 1, 2.5);
  const w = Math.round(source.width * scale);
  const h = Math.round(source.height * scale);

  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const tctx = tmp.getContext("2d", { willReadFrequently: true });
  if (!tctx) return { canvas: source, scale: 1 };
  tctx.drawImage(source, 0, 0, w, h);

  const image = tctx.getImageData(0, 0, w, h);
  const data = image.data;
  const hist = new Uint32Array(256);
  const gray = new Uint8Array(w * h);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = y;
    hist[y]++;
  }

  const lowCount = Math.floor(w * h * 0.02);
  const highCount = Math.ceil(w * h * 0.98);
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let y = 0; y < 256; y++) {
    acc += hist[y];
    if (acc >= lowCount && lo === 0) lo = y;
    if (acc >= highCount) {
      hi = y;
      break;
    }
  }
  const span = Math.max(1, hi - lo);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = clamp(Math.round(((gray[p] - lo) / span) * 255), 0, 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  tctx.putImageData(image, 0, 0);
  return { canvas: tmp, scale };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Obtiene el color de tinta dominante dentro de una caja de texto. */
function detectTextColor(canvas: HTMLCanvasElement, box: Rect): string {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "#18181B";

  const pad = 3;
  const x1 = clamp(Math.floor(box.x - pad), 0, canvas.width - 1);
  const y1 = clamp(Math.floor(box.y - pad), 0, canvas.height - 1);
  const x2 = clamp(Math.ceil(box.x + box.width + pad), x1 + 1, canvas.width);
  const y2 = clamp(Math.ceil(box.y + box.height + pad), y1 + 1, canvas.height);
  const img = ctx.getImageData(x1, y1, x2 - x1, y2 - y1);
  const d = img.data;
  const w = x2 - x1;

  const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
  let insideLum = 0;
  let ringLum = 0;
  let ringN = 0;
  let insideN = 0;

  for (let y = 0; y < y2 - y1; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = lum(d[i], d[i + 1], d[i + 2]);
      const isRing = x < pad || x >= w - pad || y < pad || y >= y2 - y1 - pad;
      if (isRing) {
        ringLum += l;
        ringN++;
      } else {
        insideLum += l;
        insideN++;
      }
    }
  }
  const darkerText = insideN > 0 && ringN > 0 ? insideLum / insideN < ringLum / ringN : true;

  const candidates: Array<{ l: number; r: number; g: number; b: number; d: number }> = [];
  for (let y = pad; y < y2 - y1 - pad; y++) {
    for (let x = pad; x < w - pad; x++) {
      const i = (y * w + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const l = lum(r, g, b);
      candidates.push({ l, r, g, b, d: 0 });
    }
  }
  if (!candidates.length) return "#18181B";

  const sorted = [...candidates].sort((a, b) => (darkerText ? a.l - b.l : b.l - a.l));
  const take = Math.max(3, Math.round(sorted.length * 0.12));
  const chosen = sorted.slice(0, take);
  return rgbToHex(median(chosen.map((c) => c.r)), median(chosen.map((c) => c.g)), median(chosen.map((c) => c.b)));
}

function normalizeFont(raw: string | undefined, text: string): string {
  const v = (raw || "").toLowerCase();
  if (/mono|courier|consol/.test(v)) return "monospace";
  if (/serif|times|georgia|garamond|baskerville|book/.test(v)) return "serif";
  if (text.length > 3 && text === text.toUpperCase() && /^[A-Z0-9\s]+$/.test(text)) {
    return "display";
  }
  return "sans-serif";
}

function boxToNormalized(box: Rect, w: number, h: number): [number, number, number, number] {
  return [
    Math.round(clamp((box.y / h) * 1000, 0, 1000)),
    Math.round(clamp((box.x / w) * 1000, 0, 1000)),
    Math.round(clamp(((box.y + box.height) / h) * 1000, 0, 1000)),
    Math.round(clamp(((box.x + box.width) / w) * 1000, 0, 1000)),
  ];
}

function unionBox(boxes: Rect[]): Rect {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const b of boxes) {
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.width);
    y2 = Math.max(y2, b.y + b.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Agrupa palabras OCR en líneas usando solapamiento vertical y proximidad horizontal. */
function groupWordsIntoLines(
  words: Array<{ text: string; confidence: number; box: Rect; font: string }>
): OcrLine[] {
  const sorted = [...words].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const lines: typeof sorted[] = [];

  for (const word of sorted) {
    let best: number | null = null;
    let bestScore = Infinity;
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
      const line = lines[i];
      const ref = unionBox(line.map((w) => w.box));
      const centerY = word.box.y + word.box.height / 2;
      const refCenterY = ref.y + ref.height / 2;
      const vertical = Math.abs(centerY - refCenterY);
      const gap = Math.max(0, word.box.x - (ref.x + ref.width));
      const toleranceY = Math.max(7, ref.height * 0.55);
      const toleranceX = Math.max(18, ref.height * 2.6);
      if (vertical <= toleranceY && gap <= toleranceX) {
        const score = vertical + gap * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
    }
    if (best === null) lines.push([word]);
    else lines[best].push(word);
  }

  return lines
    .map((line) => {
      line.sort((a, b) => a.box.x - b.box.x);
      const box = unionBox(line.map((w) => w.box));
      const text = line
        .map((w) => w.text.trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      const fontSize = Math.max(9, Math.round(box.height * 1.05));
      return { text, box, fontSize };
    })
    .filter(
      (l) =>
        l.text.replace(/\s/g, "").length >= 5 ||
        (/\d/.test(l.text) && l.text.replace(/\s/g, "").length >= 3)
    )
    .map((l) => ({ ...l })) as OcrLine[];
}

function boxBlurRGB(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number
): Float32Array {
  const out = new Float32Array(w * h * 3);
  const tmp = new Float32Array(w * h * 3);

  const pass = (src: Float32Array, dst: Float32Array, horizontal: boolean) => {
    const outer = horizontal ? h : w;
    const inner = horizontal ? w : h;
    for (let o = 0; o < outer; o++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = -radius; i <= radius; i++) {
        const idx = clamp(i, 0, inner - 1);
        const p = (horizontal ? o * inner + idx : idx * outer + o) * 3;
        sr += src[p];
        sg += src[p + 1];
        sb += src[p + 2];
      }
      const count = radius * 2 + 1;
      for (let i = 0; i < inner; i++) {
        const p = (horizontal ? o * inner + i : i * outer + o) * 3;
        dst[p] = sr / count;
        dst[p + 1] = sg / count;
        dst[p + 2] = sb / count;

        const addIdx = clamp(i + radius + 1, 0, inner - 1);
        const remIdx = clamp(i - radius, 0, inner - 1);
        const add = (horizontal ? o * inner + addIdx : addIdx * outer + o) * 3;
        const rem = (horizontal ? o * inner + remIdx : remIdx * outer + o) * 3;
        sr += src[add] - src[rem];
        sg += src[add + 1] - src[rem + 1];
        sb += src[add + 2] - src[rem + 2];
      }
    }
  };

  const initial = new Float32Array(w * h * 3);
  for (let p = 0, i = 0; i < data.length; i += 4, p += 3) {
    initial[p] = data[i];
    initial[p + 1] = data[i + 1];
    initial[p + 2] = data[i + 2];
  }
  pass(initial, tmp, true);
  pass(tmp, out, false);
  return out;
}

interface Component {
  area: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Muestrea el perímetro con mediana robusta. Si el fondo es plano, la mediana
 * representa bien el color base aunque alguna imagen toque el borde; si hay
 * degradado, la dispersión alta indica que hay que usar desenfoque local.
 */
function borderBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  textBoxes: Rect[],
  scale: number
): { color: [number, number, number]; spread: number } {
  const samples: Array<[number, number, number]> = [];
  const band = Math.max(1, Math.round(Math.min(w, h) * 0.012));
  const inText = (x: number, y: number) =>
    textBoxes.some(
      (b) =>
        x >= b.x * scale - 3 &&
        x <= (b.x + b.width) * scale + 3 &&
        y >= b.y * scale - 3 &&
        y <= (b.y + b.height) * scale + 3
    );

  const step = Math.max(1, Math.round(w / 180));
  for (let x = 0; x < w; x += step) {
    for (const y of [band, h - band - 1]) {
      if (!inText(x, y)) {
        const i = (y * w + x) * 4;
        samples.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
  }
  const stepY = Math.max(1, Math.round(h / 180));
  for (let y = 0; y < h; y += stepY) {
    for (const x of [band, w - band - 1]) {
      if (!inText(x, y)) {
        const i = (y * w + x) * 4;
        samples.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
  }
  if (!samples.length) return { color: [247, 247, 245], spread: 255 };

  const color: [number, number, number] = [
    median(samples.map((s) => s[0])),
    median(samples.map((s) => s[1])),
    median(samples.map((s) => s[2])),
  ];
  const distances = samples
    .map((s) => Math.hypot(s[0] - color[0], s[1] - color[1], s[2] - color[2]))
    .sort((a, b) => a - b);
  const spread = distances[Math.floor(distances.length * 0.75)] || 0;
  return { color, spread };
}

/** Detecta regiones gráficas: umbral global si el fondo es plano, contraste local si no. */
function detectGraphicObjects(
  source: HTMLCanvasElement,
  textBoxes: Rect[]
): RawAnalysisImageObject[] {
  const scale = Math.min(1, 760 / Math.max(source.width, source.height));
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));

  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const ctx = small.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(source, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;

  const border = borderBackground(data, w, h, textBoxes, scale);
  const flatBackground = border.spread < 22;
  const radius = flatBackground
    ? 0
    : clamp(Math.round(Math.min(w, h) * 0.042), 8, 28);
  const bg = flatBackground ? null : boxBlurRGB(data, w, h, radius);

  const lum = new Float32Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    lum[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  const colorThreshold = flatBackground
    ? clamp(18 + border.spread * 0.5, 18, 32)
    : 19;
  const edgeThreshold = flatBackground ? 30 : 34;
  const fg = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      const d = bg
        ? Math.hypot(data[i] - bg[p * 3], data[i + 1] - bg[p * 3 + 1], data[i + 2] - bg[p * 3 + 2])
        : Math.hypot(
            data[i] - border.color[0],
            data[i + 1] - border.color[1],
            data[i + 2] - border.color[2]
          );
      const lx = x > 0 ? lum[p - 1] : lum[p];
      const rx = x < w - 1 ? lum[p + 1] : lum[p];
      const uy = y > 0 ? lum[p - w] : lum[p];
      const dy = y < h - 1 ? lum[p + w] : lum[p];
      const edge = Math.abs(rx - lx) + Math.abs(dy - uy);
      if (d > colorThreshold || edge > edgeThreshold) fg[p] = 1;
    }
  }

  // Quitar zonas de texto (con margen corto) para que no se confundan con gráficos.
  for (const box of textBoxes) {
    const x1 = clamp(Math.floor(box.x * scale) - 2, 0, w - 1);
    const y1 = clamp(Math.floor(box.y * scale) - 2, 0, h - 1);
    const x2 = clamp(Math.ceil((box.x + box.width) * scale) + 2, x1 + 1, w);
    const y2 = clamp(Math.ceil((box.y + box.height) * scale) + 2, y1 + 1, h);
    for (let y = y1; y < y2; y++) fg.fill(0, y * w + x1, y * w + x2);
  }


  // Cerrar pequeños huecos y conectar partes del mismo objeto.
  const dilate = (mask: Uint8Array, r: number) => {
    let cur = mask;
    for (let s = 0; s < r; s++) {
      const next = new Uint8Array(cur);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          if (cur[p]) continue;
          if (
            (x > 0 && cur[p - 1]) ||
            (x < w - 1 && cur[p + 1]) ||
            (y > 0 && cur[p - w]) ||
            (y < h - 1 && cur[p + w])
          ) {
            next[p] = 1;
          }
        }
      }
      cur = next;
    }
    return cur;
  };
  // Solo quitar manchas diminutas (ruido JPEG). No erosionar: erosionar borraba
  // trazos finos de iconos y líneas sobre fondos planos.
  const speckleMin = Math.max(6, Math.round(w * h * 0.00012));
  const cleaned = new Uint8Array(fg);
  const seenSpeckle = new Uint8Array(w * h);
  const speckStack: number[] = [];
  for (let start = 0; start < fg.length; start++) {
    if (!fg[start] || seenSpeckle[start]) continue;
    speckStack.length = 0;
    speckStack.push(start);
    seenSpeckle[start] = 1;
    const points: number[] = [];
    while (speckStack.length) {
      const q = speckStack.pop() as number;
      points.push(q);
      const x = q % w;
      const y = (q - x) / w;
      const ns = [
        x > 0 ? q - 1 : -1,
        x < w - 1 ? q + 1 : -1,
        y > 0 ? q - w : -1,
        y < h - 1 ? q + w : -1,
      ];
      for (const n of ns) {
        if (n >= 0 && fg[n] && !seenSpeckle[n]) {
          seenSpeckle[n] = 1;
          speckStack.push(n);
        }
      }
    }
    if (points.length >= speckleMin) {
      for (const q of points) cleaned[q] = 1;
    }
  }
  const mask = dilate(cleaned, 2);

  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  const comps: Component[] = [];
  const minArea = Math.max(18, Math.round(w * h * 0.00025));

  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || visited[p]) continue;
    visited[p] = 1;
    stack.length = 0;
    stack.push(p);
    let area = 0;
    let x1 = w;
    let y1 = h;
    let x2 = 0;
    let y2 = 0;

    while (stack.length) {
      const q = stack.pop() as number;
      const x = q % w;
      const y = (q - x) / w;
      area++;
      x1 = Math.min(x1, x);
      y1 = Math.min(y1, y);
      x2 = Math.max(x2, x);
      y2 = Math.max(y2, y);
      const neighbors = [
        x > 0 ? q - 1 : -1,
        x < w - 1 ? q + 1 : -1,
        y > 0 ? q - w : -1,
        y < h - 1 ? q + w : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && mask[n] && !visited[n]) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }

    const bw = x2 - x1 + 1;
    const bh = y2 - y1 + 1;
    if (area >= minArea && bw >= 6 && bh >= 6 && bw * bh < w * h * 0.96) {
      comps.push({ area, x1, y1, x2: x2 + 1, y2: y2 + 1 });
    }
  }

  // Fusionar componentes cercanas (partes de una misma ilustración).
  comps.sort((a, b) => b.area - a.area);
  const merged: Component[] = [];
  const gap = Math.round(Math.max(5, Math.min(w, h) * 0.012));
  for (const c of comps.slice(0, 60)) {
    const match = merged.find(
      (m) =>
        c.x1 <= m.x2 + gap &&
        c.x2 + gap >= m.x1 &&
        c.y1 <= m.y2 + gap &&
        c.y2 + gap >= m.y1
    );
    if (match) {
      match.x1 = Math.min(match.x1, c.x1);
      match.y1 = Math.min(match.y1, c.y1);
      match.x2 = Math.max(match.x2, c.x2);
      match.y2 = Math.max(match.y2, c.y2);
      match.area += c.area;
    } else {
      merged.push({ ...c });
    }
  }

  // Margen suficiente para que el muestreo del borde en extractIndependentImage
  // caiga sobre el fondo y no sobre el propio objeto (fondos planos).
  const pad = clamp(Math.round(Math.min(source.width, source.height) * 0.012), 6, 18);
  const objects = merged
    .sort((a, b) => b.area - a.area)
    .map((c) => {
      const box: Rect = {
        x: clamp(c.x1 / scale - pad, 0, source.width - 1),
        y: clamp(c.y1 / scale - pad, 0, source.height - 1),
        width: clamp((c.x2 - c.x1) / scale + pad * 2, 12, source.width),
        height: clamp((c.y2 - c.y1) / scale + pad * 2, 12, source.height),
      };
      const rel = (box.width * box.height) / (source.width * source.height);
      if (rel < 0.003 || box.width < 14 || box.height < 14) return null;

      // Solo descartar si la caja es prácticamente un resto de letra. Un gráfico
      // puede tener texto encima y aun así debe extraerse.
      const overlapsText = textBoxes.some((t) => {
        const ix = Math.max(0, Math.min(box.x + box.width, t.x + t.width) - Math.max(box.x, t.x));
        const iy = Math.max(0, Math.min(box.y + box.height, t.y + t.height) - Math.max(box.y, t.y));
        return (ix * iy) / (box.width * box.height) > 0.7;
      });
      if (overlapsText) return null;

      return { box, rel };
    })
    .filter((v): v is { box: Rect; rel: number } => v !== null)
    .slice(0, 8);

  return objects.map(({ box, rel }, index) => ({
    id: `img_${index + 1}`,
    label: rel > 0.12 ? `Ilustración ${index + 1}` : `Gráfico ${index + 1}`,
    kind: rel > 0.12 ? "illustration" : "graphic",
    box2d: boxToNormalized(box, source.width, source.height),
    cutoutMode: "alpha-remove-bg",
  }));
}

function detectBackground(source: HTMLCanvasElement, textBoxes: Rect[]): BackgroundInfo {
  const ctx = source.getContext("2d", { willReadFrequently: true });
  const fallback: BackgroundInfo = {
    style: "solid",
    primaryHex: "#F7F7F5",
    secondaryHex: "#E4E4E7",
    description: "Fondo estimado localmente a partir de los bordes de la imagen.",
  };
  if (!ctx) return fallback;

  const x1 = 0;
  const y1 = 0;
  const img = ctx.getImageData(x1, y1, source.width, source.height);
  const d = img.data;
  const band = Math.max(2, Math.round(Math.min(source.width, source.height) * 0.012));
  const colors: Array<[number, number, number]> = [];

  const isText = (x: number, y: number) =>
    textBoxes.some(
      (b) => x >= b.x - 4 && x <= b.x + b.width + 4 && y >= b.y - 4 && y <= b.y + b.height + 4
    );

  for (let x = 0; x < source.width; x += 3) {
    for (const y of [band, source.height - band - 1]) {
      if (!isText(x, y)) {
        const i = (y * source.width + x) * 4;
        colors.push([d[i], d[i + 1], d[i + 2]]);
      }
    }
  }
  for (let y = 0; y < source.height; y += 3) {
    for (const x of [band, source.width - band - 1]) {
      if (!isText(x, y)) {
        const i = (y * source.width + x) * 4;
        colors.push([d[i], d[i + 1], d[i + 2]]);
      }
    }
  }
  if (!colors.length) return fallback;

  const pick = (quantile: number) => {
    const sorted = [...colors].sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
    return sorted[clamp(Math.floor(sorted.length * quantile), 0, sorted.length - 1)];
  };
  const dark = pick(0.12);
  const light = pick(0.88);
  const primaryHex = rgbToHex(light[0], light[1], light[2]);
  const secondaryHex = rgbToHex(dark[0], dark[1], dark[2]);
  const spread = Math.hypot(light[0] - dark[0], light[1] - dark[1], light[2] - dark[2]);

  return {
    style: spread > 28 ? "gradient" : "solid",
    primaryHex,
    secondaryHex,
    description: "Fondo continuo reconstruido en el navegador a partir de los bordes.",
  };
}

/**
 * Analiza la imagen sin servicios externos: OCR local (Tesseract WASM) + detección
 * de regiones gráficas por contraste con un fondo suavizado.
 */
export async function analyzeImageLocally(
  source: HTMLCanvasElement,
  onProgress: ProgressFn = () => {}
): Promise<RawAnalysisResponse> {
  const ocr = prepareOcrCanvas(source);
  const worker = await getWorker(onProgress);
  onProgress("Detectando palabras y posiciones...");
  const result = await worker.recognize(ocr.canvas, {}, { blocks: true, text: false });

  const words: Array<{ text: string; confidence: number; box: Rect; font: string }> = [];
  for (const block of result.data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          const text = (word.text || "").trim();
          const useful = (text.match(/[\p{L}\p{N}]/gu) || []).length;
          const numericShort = useful >= 2 && /\d/.test(text) && text.length <= 5;
          const plausible =
            (useful >= 3 && useful / Math.max(1, text.length) >= 0.6) || numericShort;
          if (!plausible || word.confidence < (numericShort ? 30 : 45)) continue;
          words.push({
            text,
            confidence: word.confidence,
            font: word.font_name || "",
            box: {
              x: (word.bbox.x0 / ocr.scale) - 2,
              y: (word.bbox.y0 / ocr.scale) - 2,
              width: (word.bbox.x1 - word.bbox.x0) / ocr.scale + 4,
              height: (word.bbox.y1 - word.bbox.y0) / ocr.scale + 4,
            },
          });
        }
      }
    }
  }

  const rawLines = groupWordsIntoLines(words);
  const lines: OcrLine[] = rawLines.map((l) => {
    const color = detectTextColor(source, l.box);
    const ratio = l.box.width / Math.max(1, l.box.height);
    const fontFamily = normalizeFont(words.find((w) => Math.abs(w.box.y - l.box.y) < 6)?.font, l.text);
    return {
      ...l,
      color,
      fontFamily,
      fontWeight: ratio > 9 ? "700" : "500",
      align: "left",
    };
  });

  // Unir líneas consecutivas que parecen el mismo bloque (mismo centro y salto corto).
  const textBlocks: RawAnalysisTextBlock[] = [];
  const used = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const group = [lines[i]];
    used.add(i);
    for (let j = i + 1; j < lines.length; j++) {
      if (used.has(j)) continue;
      const prev = group[group.length - 1];
      const next = lines[j];
      const verticalGap = next.box.y - (prev.box.y + prev.box.height);
      const centerDelta = Math.abs(
        next.box.x + next.box.width / 2 - (prev.box.x + prev.box.width / 2)
      );
      const refWidth = Math.max(prev.box.width, next.box.width);
      const sizeRatio =
        Math.max(prev.fontSize, next.fontSize) / Math.max(1, Math.min(prev.fontSize, next.fontSize));
      if (
        sizeRatio < 1.5 &&
        verticalGap >= -4 &&
        verticalGap < prev.box.height * 0.9 &&
        centerDelta < refWidth * 0.25
      ) {
        group.push(next);
        used.add(j);
      } else if (verticalGap > prev.box.height * 0.9) {
        break;
      }
    }

    const box = unionBox(group.map((g) => g.box));
    const center = box.x + box.width / 2;
    const offsets = group.map((g) => g.box.x + g.box.width / 2 - center);
    const avgOffset = offsets.reduce((a, b) => a + b, 0) / offsets.length;
    const align = Math.abs(avgOffset) < box.width * 0.06 ? "center" : avgOffset < 0 ? "right" : "left";

    textBlocks.push({
      id: `txt_${textBlocks.length + 1}`,
      text: group.map((g) => g.text).join("\n"),
      box2d: boxToNormalized(box, source.width, source.height),
      fontFamily: group[0].fontFamily,
      fontWeight: group[0].fontWeight,
      fontStyle: "normal",
      color: group[0].color,
      align,
      rotation: 0,
      letterSpacing: 0,
      lineCount: group.length,
      fontSize: Math.round(group.reduce((a, g) => a + g.fontSize, 0) / group.length),
    });
  }

  const textRects = textBlocks.map((b) => {
    const [, xmin, , xmax] = b.box2d;
    const [ymin, , ymax] = b.box2d;
    return {
      x: (xmin / 1000) * source.width,
      y: (ymin / 1000) * source.height,
      width: ((xmax - xmin) / 1000) * source.width,
      height: ((ymax - ymin) / 1000) * source.height,
    };
  });

  onProgress("Separando gráficos del fondo...");
  const imageObjects = detectGraphicObjects(source, textRects);
  const backgroundInfo = detectBackground(source, textRects);

  return { textBlocks, imageObjects, backgroundInfo };
}
