import type {
  BrushStroke,
  CutoutMode,
  FontCategory,
  ImageLayer,
  InpaintOptions,
  LoadedImageSource,
  RawAnalysisResponse,
  TextAlign,
  TextLayer,
} from "../types/studio";

const MAX_WORKING_EDGE = 1600;

export async function loadImageFileToSource(file: File): Promise<LoadedImageSource> {
  const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"];
  if (!validTypes.includes(file.type.toLowerCase())) {
    throw new Error("Formato no compatible. Selecciona una imagen PNG, JPG, WebP o GIF.");
  }
  if (file.size > 18 * 1024 * 1024) {
    throw new Error("La imagen supera el límite de 18 MB.");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
    reader.readAsDataURL(file);
  });

  return normalizeImageUrlToSource(rawDataUrl, file.name, file.type || "image/png", file.size);
}

export async function loadSampleImageToSource(url: string, name: string): Promise<LoadedImageSource> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("No se pudo cargar la imagen de ejemplo.");
  }
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo procesar la imagen de ejemplo."));
    reader.readAsDataURL(blob);
  });
  return normalizeImageUrlToSource(dataUrl, name, blob.type || "image/jpeg", blob.size);
}

async function normalizeImageUrlToSource(
  dataUrl: string,
  name: string,
  mimeType: string,
  fileSizeBytes: number
): Promise<LoadedImageSource> {
  const img = await loadHtmlImage(dataUrl);
  const originalWidth = img.naturalWidth;
  const originalHeight = img.naturalHeight;

  const scale = Math.min(1, MAX_WORKING_EDGE / Math.max(originalWidth, originalHeight));
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No se pudo inicializar el lienzo 2D.");
  }
  ctx.drawImage(img, 0, 0, width, height);

  const normalizedMime = mimeType === "image/png" ? "image/png" : "image/jpeg";
  const normalizedDataUrl = canvas.toDataURL(normalizedMime, 0.94);

  return {
    name,
    mimeType: normalizedMime,
    width,
    height,
    originalWidth,
    originalHeight,
    fileSizeBytes,
    dataUrl: normalizedDataUrl,
  };
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Error al decodificar la imagen."));
    img.src = src;
  });
}

export async function createCanvasFromDataUrl(dataUrl: string): Promise<HTMLCanvasElement> {
  const img = await loadHtmlImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Contexto 2D no disponible.");
  }
  ctx.drawImage(img, 0, 0);
  return canvas;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function normalizeBox(
  box2d: [number, number, number, number],
  imgW: number,
  imgH: number
): { x: number; y: number; width: number; height: number } {
  const [ymin, xmin, ymax, xmax] = box2d;
  const x1 = clamp(Math.round((xmin / 1000) * imgW), 0, imgW - 1);
  const y1 = clamp(Math.round((ymin / 1000) * imgH), 0, imgH - 1);
  const x2 = clamp(Math.round((xmax / 1000) * imgW), x1 + 4, imgW);
  const y2 = clamp(Math.round((ymax / 1000) * imgH), y1 + 4, imgH);
  return {
    x: x1,
    y: y1,
    width: Math.max(4, x2 - x1),
    height: Math.max(4, y2 - y1),
  };
}

function normalizeFontFamily(raw: string): FontCategory {
  const v = raw.toLowerCase();
  if (v.includes("serif") && !v.includes("sans")) return "serif";
  if (v.includes("mono")) return "monospace";
  if (v.includes("display")) return "display";
  return "sans-serif";
}

function normalizeAlign(raw: string): TextAlign {
  if (raw === "center" || raw === "right") return raw;
  return "left";
}

export function buildInitialLayersFromAnalysis(
  analysis: RawAnalysisResponse,
  imgW: number,
  imgH: number,
  sourceCanvas: HTMLCanvasElement
): { textLayers: TextLayer[]; imageLayers: ImageLayer[] } {
  const textLayers: TextLayer[] = (analysis.textBlocks ?? []).map((block, index) => {
    const rect = normalizeBox(block.box2d, imgW, imgH);
    const lines = Math.max(1, block.lineCount || block.text.split("\n").length || 1);
    const lineHeight = 1.18;
    const fontFamily = normalizeFontFamily(block.fontFamily || "sans-serif");
    const fontWeight = ["400", "500", "600", "700", "800"].includes(block.fontWeight)
      ? block.fontWeight
      : "600";
    const glyphHeight =
      block.fontSize && Number.isFinite(block.fontSize)
        ? Math.max(8, Math.round(block.fontSize))
        : Math.max(8, Math.round(rect.height / lines));

    // La altura de tinta de las caps es ≈ 0.75 em y la del texto mixto ≈ 1.05 em
    // respecto al alto de la caja OCR. Dividir por ese factor recupera el tamaño.
    const compact = block.text.replace(/\s/g, "");
    const allCaps = compact === compact.toUpperCase() && /[A-ZÁÉÍÓÚÜÑ]/.test(compact);
    const heightRatio = allCaps ? 0.75 : 1.14;
    const inkRatio = allCaps ? 0.71 : 0.77;
    const estimatedFontSize = clamp(
      glyphHeight / heightRatio,
      8,
      Math.max(8, rect.height * 2.2)
    );

    // El renderer coloca la línea base en y + 0.88*fontSize; compensar para que
    // el glifo empiece en la misma posición que en la imagen original.
    const displayY = clamp(
      rect.y + (inkRatio - 0.88) * estimatedFontSize,
      0,
      Math.max(0, imgH - 1)
    );

    return {
      id: block.id || `txt_${index + 1}`,
      text: block.text,
      x: rect.x,
      y: displayY,
      width: rect.width,
      height: rect.height,
      origX: rect.x,
      origY: rect.y,
      origWidth: rect.width,
      origHeight: rect.height,
      fontFamily,
      fontSize: Math.round(estimatedFontSize),
      // Forzar el ancho original evita que la fuente sustituta ensanche o
      // estreche el texto. Solo en líneas simples; en multilínea se usaría la
      // misma longitud para todas y distorsionaría las cortas.
      textLength: block.text.includes("\n") ? undefined : Math.max(8, rect.width),
      fontWeight,
      fontStyle: block.fontStyle === "italic" ? "italic" : "normal",
      color: /^#[0-9a-fA-F]{6}$/.test(block.color) ? block.color : "#18181B",
      align: normalizeAlign(block.align),
      rotation: Number.isFinite(block.rotation) ? clamp(block.rotation, -45, 45) : 0,
      letterSpacing: Number.isFinite(block.letterSpacing) ? clamp(block.letterSpacing, -4, 16) : 0,
      lineHeight,
      visible: true,
      removeFromBackground: true,
      maskMode: "glyph",
    };
  });

  const imageLayers: ImageLayer[] = (analysis.imageObjects ?? []).map((obj, index) => {
    const rect = normalizeBox(obj.box2d, imgW, imgH);
    const cutoutMode: CutoutMode =
      obj.cutoutMode === "rectangular" ? "rectangular" : "alpha-remove-bg";
    const kind = (
      ["photo", "illustration", "icon", "logo", "graphic"].includes(obj.kind) ? obj.kind : "graphic"
    ) as ImageLayer["kind"];

    const draft: ImageLayer = {
      id: obj.id || `img_${index + 1}`,
      label: obj.label || `Imagen ${index + 1}`,
      kind,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      origX: rect.x,
      origY: rect.y,
      origWidth: rect.width,
      origHeight: rect.height,
      cutoutMode,
      alphaTolerance: 28,
      alphaFeather: 14,
      dataUrl: "",
      alphaMask: null,
      maskWidth: rect.width,
      maskHeight: rect.height,
      visible: true,
      removeFromBackground: true,
    };

    const extracted = extractIndependentImage(sourceCanvas, draft);
    return {
      ...draft,
      dataUrl: extracted.dataUrl,
      alphaMask: extracted.alphaMask,
      maskWidth: extracted.maskWidth,
      maskHeight: extracted.maskHeight,
    };
  });

  return { textLayers, imageLayers };
}

/**
 * Extracts an independent graphic/image from the source canvas.
 * When cutoutMode === 'alpha-remove-bg', uses an edge-connected flood-fill
 * against a locally interpolated perimeter background model so internal highlights
 * (such as white petals inside an illustration) remain 100% opaque while the
 * surrounding continuous background becomes cleanly transparent.
 */
export function extractIndependentImage(
  sourceCanvas: HTMLCanvasElement,
  layer: Pick<
    ImageLayer,
    "origX" | "origY" | "origWidth" | "origHeight" | "cutoutMode" | "alphaTolerance" | "alphaFeather"
  >
): { dataUrl: string; alphaMask: Uint8Array | null; maskWidth: number; maskHeight: number } {
  const sx = clamp(Math.round(layer.origX), 0, sourceCanvas.width - 1);
  const sy = clamp(Math.round(layer.origY), 0, sourceCanvas.height - 1);
  const sw = clamp(Math.round(layer.origWidth), 1, sourceCanvas.width - sx);
  const sh = clamp(Math.round(layer.origHeight), 1, sourceCanvas.height - sy);

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const ctx = cropCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { dataUrl: "", alphaMask: null, maskWidth: sw, maskHeight: sh };
  }
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  if (layer.cutoutMode === "rectangular" || sw < 6 || sh < 6) {
    const fullMask = new Uint8Array(sw * sh);
    fullMask.fill(255);
    return {
      dataUrl: cropCanvas.toDataURL("image/png"),
      alphaMask: fullMask,
      maskWidth: sw,
      maskHeight: sh,
    };
  }

  const imgData = ctx.getImageData(0, 0, sw, sh);
  const data = imgData.data;

  // Build local edge background color samples along top, bottom, left, right borders
  const topRow = new Float32Array(sw * 3);
  const bottomRow = new Float32Array(sw * 3);
  const leftCol = new Float32Array(sh * 3);
  const rightCol = new Float32Array(sh * 3);

  const sampleBand = 2;
  for (let x = 0; x < sw; x++) {
    let tr = 0, tg = 0, tb = 0, br = 0, bg = 0, bb = 0;
    for (let k = 0; k < sampleBand; k++) {
      const ti = (k * sw + x) * 4;
      tr += data[ti]; tg += data[ti + 1]; tb += data[ti + 2];
      const bi = ((sh - 1 - k) * sw + x) * 4;
      br += data[bi]; bg += data[bi + 1]; bb += data[bi + 2];
    }
    topRow[x * 3] = tr / sampleBand;
    topRow[x * 3 + 1] = tg / sampleBand;
    topRow[x * 3 + 2] = tb / sampleBand;
    bottomRow[x * 3] = br / sampleBand;
    bottomRow[x * 3 + 1] = bg / sampleBand;
    bottomRow[x * 3 + 2] = bb / sampleBand;
  }

  for (let y = 0; y < sh; y++) {
    let lr = 0, lg = 0, lb = 0, rr = 0, rg = 0, rb = 0;
    for (let k = 0; k < sampleBand; k++) {
      const li = (y * sw + k) * 4;
      lr += data[li]; lg += data[li + 1]; lb += data[li + 2];
      const ri = (y * sw + (sw - 1 - k)) * 4;
      rr += data[ri]; rg += data[ri + 1]; rb += data[ri + 2];
    }
    leftCol[y * 3] = lr / sampleBand;
    leftCol[y * 3 + 1] = lg / sampleBand;
    leftCol[y * 3 + 2] = lb / sampleBand;
    rightCol[y * 3] = rr / sampleBand;
    rightCol[y * 3 + 1] = rg / sampleBand;
    rightCol[y * 3 + 2] = rb / sampleBand;
  }

  // Fondo plano: usar una mediana robusta de TODO el perímetro. La bilineal
  // falla cuando el objeto toca uno de los bordes del recorte.
  const borderSamples: Array<[number, number, number]> = [];
  for (let x = 0; x < sw; x++) {
    borderSamples.push([topRow[x * 3], topRow[x * 3 + 1], topRow[x * 3 + 2]]);
    borderSamples.push([bottomRow[x * 3], bottomRow[x * 3 + 1], bottomRow[x * 3 + 2]]);
  }
  for (let y = 0; y < sh; y++) {
    borderSamples.push([leftCol[y * 3], leftCol[y * 3 + 1], leftCol[y * 3 + 2]]);
    borderSamples.push([rightCol[y * 3], rightCol[y * 3 + 1], rightCol[y * 3 + 2]]);
  }
  const flatBg: [number, number, number] = [
    median(borderSamples.map((s) => s[0])),
    median(borderSamples.map((s) => s[1])),
    median(borderSamples.map((s) => s[2])),
  ];
  const borderSpread = median(
    borderSamples.map((s) => Math.hypot(s[0] - flatBg[0], s[1] - flatBg[1], s[2] - flatBg[2]))
  );
  const useFlatBg = borderSpread < 22;

  // Estimate bilinear perimeter background RGB at any (x, y)
  const getBgDist = (x: number, y: number): number => {
    const idx = (y * sw + x) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    const u = sw > 1 ? x / (sw - 1) : 0.5;
    const v = sh > 1 ? y / (sh - 1) : 0.5;

    const wT = 1 / (v + 0.05);
    const wB = 1 / (1 - v + 0.05);
    const wL = 1 / (u + 0.05);
    const wR = 1 / (1 - u + 0.05);
    const wSum = wT + wB + wL + wR;

    const bgR = useFlatBg
      ? flatBg[0]
      : (topRow[x * 3] * wT +
          bottomRow[x * 3] * wB +
          leftCol[y * 3] * wL +
          rightCol[y * 3] * wR) /
        wSum;
    const bgG = useFlatBg
      ? flatBg[1]
      : (topRow[x * 3 + 1] * wT +
          bottomRow[x * 3 + 1] * wB +
          leftCol[y * 3 + 1] * wL +
          rightCol[y * 3 + 1] * wR) /
        wSum;
    const bgB = useFlatBg
      ? flatBg[2]
      : (topRow[x * 3 + 2] * wT +
          bottomRow[x * 3 + 2] * wB +
          leftCol[y * 3 + 2] * wL +
          rightCol[y * 3 + 2] * wR) /
        wSum;

    return Math.hypot(r - bgR, g - bgG, b - bgB);
  };

  const tol = clamp(layer.alphaTolerance, 6, 90);
  const feather = clamp(layer.alphaFeather, 2, 45);
  const hardBgThreshold = tol;
  const softBgThreshold = tol + feather;

  // Edge-connected flood fill for sure/likely background pixels
  const visited = new Uint8Array(sw * sh);
  const bgConnected = new Uint8Array(sw * sh);
  const queue = new Int32Array(sw * sh);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    const pos = y * sw + x;
    if (visited[pos]) return;
    visited[pos] = 1;
    const dist = getBgDist(x, y);
    if (dist <= softBgThreshold) {
      bgConnected[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < sw; x++) {
    tryPush(x, 0);
    tryPush(x, sh - 1);
  }
  for (let y = 1; y < sh - 1; y++) {
    tryPush(0, y);
    tryPush(sw - 1, y);
  }

  while (head < tail) {
    const pos = queue[head++];
    const x = pos % sw;
    const y = (pos - x) / sw;

    if (x > 0) tryPush(x - 1, y);
    if (x < sw - 1) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y < sh - 1) tryPush(x, y + 1);
  }

  const alphaMask = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const pos = y * sw + x;
      const idx = pos * 4;
      if (!bgConnected[pos]) {
        alphaMask[pos] = 255;
        data[idx + 3] = 255;
      } else {
        const dist = getBgDist(x, y);
        if (dist <= hardBgThreshold) {
          alphaMask[pos] = 0;
          data[idx + 3] = 0;
        } else {
          const t = clamp((dist - hardBgThreshold) / Math.max(1, feather), 0, 1);
          const smoothA = Math.round(t * t * (3 - 2 * t) * 255);
          alphaMask[pos] = smoothA;
          data[idx + 3] = smoothA;
        }
      }
    }
  }

  // Si todo el recorte es del mismo color (el objeto ocupa el recorte completo),
  // no hay fondo que quitar: conservar la imagen completa.
  if (useFlatBg) {
    const ci = (Math.floor(sh / 2) * sw + Math.floor(sw / 2)) * 4;
    const centerDist = Math.hypot(
      data[ci] - flatBg[0],
      data[ci + 1] - flatBg[1],
      data[ci + 2] - flatBg[2]
    );
    if (centerDist < hardBgThreshold) {
      alphaMask.fill(255);
      for (let i = 3; i < data.length; i += 4) data[i] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return {
    dataUrl: cropCanvas.toDataURL("image/png"),
    alphaMask,
    maskWidth: sw,
    maskHeight: sh,
  };
}

function dilateMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return mask;
  let current = mask;
  const rInt = Math.ceil(radius);
  for (let step = 0; step < rInt; step++) {
    const next = new Uint8Array(current);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (current[row + x]) continue;
        if (
          (x > 0 && current[row + x - 1]) ||
          (x < w - 1 && current[row + x + 1]) ||
          (y > 0 && current[row - w + x]) ||
          (y < h - 1 && current[row + w + x])
        ) {
          next[row + x] = 1;
        }
      }
    }
    current = next;
  }
  return current;
}

/**
 * Reconstructs a seamless continuous background by building a unified mask
 * of all text glyphs, extracted image silhouettes/boxes, and custom brush strokes,
 * then solving a multi-scale pull-push Gaussian pyramid + onion-peel harmonic
 * texture synthesis pass.
 */
export function reconstructContinuousBackground(
  sourceCanvas: HTMLCanvasElement,
  textLayers: TextLayer[],
  imageLayers: ImageLayer[],
  brushStrokes: BrushStroke[],
  options: InpaintOptions
): string {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!srcCtx) return sourceCanvas.toDataURL("image/png");

  const srcImageData = srcCtx.getImageData(0, 0, w, h);
  const src = srcImageData.data;

  // 1. Build unified binary mask (1 = needs reconstruction, 0 = known background)
  const rawMask = new Uint8Array(w * h);

  // Mask OCR text regions
  for (const t of textLayers) {
    if (!t.removeFromBackground) continue;
    const x1 = clamp(Math.floor(t.origX) - 2, 0, w - 1);
    const y1 = clamp(Math.floor(t.origY) - 2, 0, h - 1);
    const x2 = clamp(Math.ceil(t.origX + t.origWidth) + 2, x1 + 1, w);
    const y2 = clamp(Math.ceil(t.origY + t.origHeight) + 2, y1 + 1, h);

    if (t.maskMode === "box") {
      for (let y = y1; y < y2; y++) {
        for (let x = x1; x < x2; x++) {
          rawMask[y * w + x] = 1;
        }
      }
      continue;
    }

    // Adaptive glyph mask: sample perimeter ring to estimate local background
    const bw = x2 - x1;
    const bh = y2 - y1;
    const localMask = new Uint8Array(bw * bh);

    let avgBgR = 0,
      avgBgG = 0,
      avgBgB = 0,
      bgCount = 0;
    for (let x = x1; x < x2; x++) {
      for (const py of [Math.max(0, y1 - 2), Math.min(h - 1, y2 + 1)]) {
        const i = (py * w + x) * 4;
        avgBgR += src[i];
        avgBgG += src[i + 1];
        avgBgB += src[i + 2];
        bgCount++;
      }
    }
    for (let y = y1; y < y2; y++) {
      for (const px of [Math.max(0, x1 - 2), Math.min(w - 1, x2 + 1)]) {
        const i = (y * w + px) * 4;
        avgBgR += src[i];
        avgBgG += src[i + 1];
        avgBgB += src[i + 2];
        bgCount++;
      }
    }
    if (bgCount > 0) {
      avgBgR /= bgCount;
      avgBgG /= bgCount;
      avgBgB /= bgCount;
    }

    // Parse target text color for extra sensitivity
    const hex = t.color.replace("#", "");
    const tr = parseInt(hex.slice(0, 2), 16) || 0;
    const tg = parseInt(hex.slice(2, 4), 16) || 0;
    const tb = parseInt(hex.slice(4, 6), 16) || 0;
    const contrastSpan = Math.hypot(tr - avgBgR, tg - avgBgG, tb - avgBgB);
    const diffThreshold = clamp(contrastSpan * 0.24, 16, 48);

    for (let y = y1; y < y2; y++) {
      for (let x = x1; x < x2; x++) {
        const i = (y * w + x) * 4;
        const r = src[i];
        const g = src[i + 1];
        const b = src[i + 2];

        // Also sample vertical perimeter interpolation so gradients inside text boxes work
        const u = bw > 1 ? (x - x1) / (bw - 1) : 0.5;
        const v = bh > 1 ? (y - y1) / (bh - 1) : 0.5;
        const topI = (Math.max(0, y1 - 1) * w + x) * 4;
        const botI = (Math.min(h - 1, y2) * w + x) * 4;
        const leftI = (y * w + Math.max(0, x1 - 1)) * 4;
        const rightI = (y * w + Math.min(w - 1, x2)) * 4;

        const estR =
          ((1 - v) * src[topI] + v * src[botI] + (1 - u) * src[leftI] + u * src[rightI]) * 0.5;
        const estG =
          ((1 - v) * src[topI + 1] +
            v * src[botI + 1] +
            (1 - u) * src[leftI + 1] +
            u * src[rightI + 1]) *
          0.5;
        const estB =
          ((1 - v) * src[topI + 2] +
            v * src[botI + 2] +
            (1 - u) * src[leftI + 2] +
            u * src[rightI + 2]) *
          0.5;

        const dEst = Math.hypot(r - estR, g - estG, b - estB);
        const dText = Math.hypot(r - tr, g - tg, b - tb);
        // Solo enmascarar píxeles que se parezcan a la tinta del texto. Sin esta
        // condición, cualquier imagen (o textura) dentro de la caja del OCR se
        // consideraba texto y quedaba difuminada al reconstruir el fondo.
        const looksLikeInk =
          contrastSpan < 24 || dText < Math.max(diffThreshold, contrastSpan * 0.6);
        if (dEst > diffThreshold && looksLikeInk) {
          localMask[(y - y1) * bw + (x - x1)] = 1;
        }
      }
    }

    const dilatedLocal = dilateMask(localMask, bw, bh, 1 + options.maskDilation);
    for (let y = y1; y < y2; y++) {
      for (let x = x1; x < x2; x++) {
        if (dilatedLocal[(y - y1) * bw + (x - x1)]) {
          rawMask[y * w + x] = 1;
        }
      }
    }
  }

  // Mask extracted image objects (using foreground silhouette when available!)
  for (const img of imageLayers) {
    if (!img.removeFromBackground) continue;
    const x1 = clamp(Math.floor(img.origX), 0, w - 1);
    const y1 = clamp(Math.floor(img.origY), 0, h - 1);
    const x2 = clamp(Math.ceil(img.origX + img.origWidth), x1 + 1, w);
    const y2 = clamp(Math.ceil(img.origY + img.origHeight), y1 + 1, h);

    if (img.cutoutMode === "alpha-remove-bg" && img.alphaMask && img.maskWidth > 0) {
      const mw = img.maskWidth;
      const mh = img.maskHeight;
      const silMask = new Uint8Array(mw * mh);
      for (let i = 0; i < img.alphaMask.length; i++) {
        if (img.alphaMask[i] > 18) silMask[i] = 1;
      }
      const dilatedSil = dilateMask(silMask, mw, mh, 4 + options.maskDilation);
      for (let ly = 0; ly < mh; ly++) {
        const gy = y1 + ly;
        if (gy >= h) break;
        for (let lx = 0; lx < mw; lx++) {
          const gx = x1 + lx;
          if (gx >= w) break;
          if (dilatedSil[ly * mw + lx]) {
            rawMask[gy * w + gx] = 1;
          }
        }
      }
    } else {
      const pad = 2 + options.maskDilation;
      const bx1 = clamp(x1 - pad, 0, w - 1);
      const by1 = clamp(y1 - pad, 0, h - 1);
      const bx2 = clamp(x2 + pad, bx1 + 1, w);
      const by2 = clamp(y2 + pad, by1 + 1, h);
      for (let y = by1; y < by2; y++) {
        for (let x = bx1; x < bx2; x++) {
          rawMask[y * w + x] = 1;
        }
      }
    }
  }

  // Mask custom user brush strokes
  for (const stroke of brushStrokes) {
    const r = Math.max(2, Math.round(stroke.radius));
    const r2 = r * r;
    for (let p = 0; p < stroke.points.length; p++) {
      const pt = stroke.points[p];
      const prev = p > 0 ? stroke.points[p - 1] : pt;
      const steps = Math.max(1, Math.ceil(Math.hypot(pt.x - prev.x, pt.y - prev.y) / (r * 0.4)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const cx = Math.round(prev.x + (pt.x - prev.x) * t);
        const cy = Math.round(prev.y + (pt.y - prev.y) * t);
        const minX = clamp(cx - r, 0, w - 1);
        const maxX = clamp(cx + r, 0, w - 1);
        const minY = clamp(cy - r, 0, h - 1);
        const maxY = clamp(cy + r, 0, h - 1);
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) {
              rawMask[y * w + x] = 1;
            }
          }
        }
      }
    }
  }

  // Check if any mask pixel exists
  let hasMask = false;
  for (let i = 0; i < rawMask.length; i++) {
    if (rawMask[i]) {
      hasMask = true;
      break;
    }
  }
  if (!hasMask) {
    return sourceCanvas.toDataURL("image/png");
  }

  // 2. Multi-Scale Pull-Push Pyramid Initialization
  interface PyramidLevel {
    w: number;
    h: number;
    r: Float32Array;
    g: Float32Array;
    b: Float32Array;
    weight: Float32Array;
  }

  const levels: PyramidLevel[] = [];
  const baseR = new Float32Array(w * h);
  const baseG = new Float32Array(w * h);
  const baseB = new Float32Array(w * h);
  const baseW = new Float32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    if (rawMask[i] === 0) {
      baseR[i] = src[i * 4];
      baseG[i] = src[i * 4 + 1];
      baseB[i] = src[i * 4 + 2];
      baseW[i] = 1;
    }
  }
  levels.push({ w, h, r: baseR, g: baseG, b: baseB, weight: baseW });

  // Pull phase (downsample)
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const prev = levels[levels.length - 1];
    const nw = Math.max(1, Math.ceil(prev.w / 2));
    const nh = Math.max(1, Math.ceil(prev.h / 2));
    const nr = new Float32Array(nw * nh);
    const ng = new Float32Array(nw * nh);
    const nb = new Float32Array(nw * nh);
    const nwArr = new Float32Array(nw * nh);

    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sr = 0,
          sg = 0,
          sb = 0,
          swSum = 0;
        for (let dy = 0; dy < 2; dy++) {
          const py = Math.min(prev.h - 1, y * 2 + dy);
          for (let dx = 0; dx < 2; dx++) {
            const px = Math.min(prev.w - 1, x * 2 + dx);
            const pi = py * prev.w + px;
            const pw = prev.weight[pi];
            if (pw > 0) {
              sr += prev.r[pi] * pw;
              sg += prev.g[pi] * pw;
              sb += prev.b[pi] * pw;
              swSum += pw;
            }
          }
        }
        const ni = y * nw + x;
        if (swSum > 0) {
          nr[ni] = sr / swSum;
          ng[ni] = sg / swSum;
          nb[ni] = sb / swSum;
          nwArr[ni] = Math.min(1, swSum);
        }
      }
    }
    levels.push({ w: nw, h: nh, r: nr, g: ng, b: nb, weight: nwArr });
  }

  // Push phase (bilinear upsample into holes)
  for (let l = levels.length - 2; l >= 0; l--) {
    const coarse = levels[l + 1];
    const fine = levels[l];

    for (let y = 0; y < fine.h; y++) {
      const cy = (y + 0.5) * (coarse.h / fine.h) - 0.5;
      const y0 = clamp(Math.floor(cy), 0, coarse.h - 1);
      const y1 = clamp(y0 + 1, 0, coarse.h - 1);
      const fy = clamp(cy - y0, 0, 1);

      for (let x = 0; x < fine.w; x++) {
        const fi = y * fine.w + x;
        if (fine.weight[fi] > 0.5) continue;

        const cx = (x + 0.5) * (coarse.w / fine.w) - 0.5;
        const x0 = clamp(Math.floor(cx), 0, coarse.w - 1);
        const x1 = clamp(x0 + 1, 0, coarse.w - 1);
        const fx = clamp(cx - x0, 0, 1);

        const i00 = y0 * coarse.w + x0;
        const i10 = y0 * coarse.w + x1;
        const i01 = y1 * coarse.w + x0;
        const i11 = y1 * coarse.w + x1;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const cr = coarse.r[i00] * w00 + coarse.r[i10] * w10 + coarse.r[i01] * w01 + coarse.r[i11] * w11;
        const cg = coarse.g[i00] * w00 + coarse.g[i10] * w10 + coarse.g[i01] * w01 + coarse.g[i11] * w11;
        const cb = coarse.b[i00] * w00 + coarse.b[i10] * w10 + coarse.b[i01] * w01 + coarse.b[i11] * w11;

        fine.r[fi] = cr;
        fine.g[fi] = cg;
        fine.b[fi] = cb;
      }
    }
  }

  // 3. Onion-peel harmonic diffusion + subtle local texture grain transfer
  // Compute BFS distance order from boundary
  const dist = new Int32Array(w * h);
  dist.fill(-1);
  const bfsQueue = new Int32Array(w * h);
  let qHead = 0;
  let qTail = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (rawMask[i] === 0) {
        dist[i] = 0;
        if (
          (x > 0 && rawMask[i - 1]) ||
          (x < w - 1 && rawMask[i + 1]) ||
          (y > 0 && rawMask[i - w]) ||
          (y < h - 1 && rawMask[i + w])
        ) {
          bfsQueue[qTail++] = i;
        }
      }
    }
  }

  const peelOrder: number[] = [];
  while (qHead < qTail) {
    const pos = bfsQueue[qHead++];
    const x = pos % w;
    const y = (pos - x) / w;
    const d = dist[pos];

    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x < w - 1 ? pos + 1 : -1,
      y > 0 ? pos - w : -1,
      y < h - 1 ? pos + w : -1,
    ];
    for (const ni of neighbors) {
      if (ni >= 0 && dist[ni] === -1) {
        dist[ni] = d + 1;
        bfsQueue[qTail++] = ni;
        peelOrder.push(ni);
      }
    }
  }

  // Estimate ambient high-frequency paper/background noise from valid pixels near boundaries
  let grainAccum = 0;
  let grainSamples = 0;
  for (let i = 0; i < Math.min(qTail, 4000); i++) {
    const pos = bfsQueue[i];
    if (dist[pos] !== 0) continue;
    const x = pos % w;
    const y = (pos - x) / w;
    if (x <= 1 || x >= w - 2 || y <= 1 || y >= h - 2) continue;
    const n1 = pos - 1;
    const n2 = pos + 1;
    if (rawMask[n1] === 0 && rawMask[n2] === 0) {
      grainAccum += Math.abs(baseR[pos] - (baseR[n1] + baseR[n2]) * 0.5);
      grainSamples++;
    }
  }
  const avgGrain = grainSamples > 0 ? Math.min(10, grainAccum / grainSamples) : 1.5;
  const grainAmp = avgGrain * clamp(options.textureGrain, 0, 2);

  // Harmonic blending pass in onion-peel order + 2 relaxation sweeps
  for (let sweep = 0; sweep < 3; sweep++) {
    for (let idx = 0; idx < peelOrder.length; idx++) {
      const pos = peelOrder[idx];
      const x = pos % w;
      const y = (pos - x) / w;

      let sr = baseR[pos] * 0.25;
      let sg = baseG[pos] * 0.25;
      let sb = baseB[pos] * 0.25;
      let wSum = 0.25;

      const dirs = [
        [-1, 0, 1],
        [1, 0, 1],
        [0, -1, 1],
        [0, 1, 1],
        [-1, -1, 0.7],
        [1, -1, 0.7],
        [-1, 1, 0.7],
        [1, 1, 0.7],
      ];

      for (let d = 0; d < dirs.length; d++) {
        const nx = x + dirs[d][0];
        const ny = y + dirs[d][1];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const ni = ny * w + nx;
        const weight = dirs[d][2] * (dist[ni] < dist[pos] ? 1.5 : 0.7);
        sr += baseR[ni] * weight;
        sg += baseG[ni] * weight;
        sb += baseB[ni] * weight;
        wSum += weight;
      }

      baseR[pos] = sr / wSum;
      baseG[pos] = sg / wSum;
      baseB[pos] = sb / wSum;
    }
  }

  // Write final image with deterministic micro-texture grain on reconstructed areas
  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) return sourceCanvas.toDataURL("image/png");

  const outData = outCtx.createImageData(w, h);
  const out = outData.data;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    if (rawMask[i] === 0) {
      out[idx] = src[idx];
      out[idx + 1] = src[idx + 1];
      out[idx + 2] = src[idx + 2];
      out[idx + 3] = 255;
    } else {
      // Deterministic spatial hash noise so texture matches continuous paper/surface grain
      const hVal = Math.sin((i % w) * 12.9898 + Math.floor(i / w) * 78.233) * 43758.5453;
      const noise = ((hVal - Math.floor(hVal)) - 0.5) * 2 * grainAmp;
      out[idx] = clamp(Math.round(baseR[i] + noise), 0, 255);
      out[idx + 1] = clamp(Math.round(baseG[i] + noise), 0, 255);
      out[idx + 2] = clamp(Math.round(baseB[i] + noise), 0, 255);
      out[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outData, 0, 0);
  return outCanvas.toDataURL("image/png");
}
