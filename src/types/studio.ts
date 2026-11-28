export type FontCategory = "sans-serif" | "serif" | "display" | "monospace";
export type TextAlign = "left" | "center" | "right";
export type CutoutMode = "alpha-remove-bg" | "rectangular";
export type TextMaskMode = "glyph" | "box";

export interface TextLayer {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  origX: number;
  origY: number;
  origWidth: number;
  origHeight: number;
  fontFamily: FontCategory;
  fontSize: number;
  /** Ancho original de la línea; SVG lo ajusta para conservar el tamaño real. */
  textLength?: number;
  fontWeight: string;
  fontStyle: "normal" | "italic";
  color: string;
  align: TextAlign;
  rotation: number;
  letterSpacing: number;
  lineHeight: number;
  visible: boolean;
  removeFromBackground: boolean;
  maskMode: TextMaskMode;
}

export interface ImageLayer {
  id: string;
  label: string;
  kind: "photo" | "illustration" | "icon" | "logo" | "graphic";
  x: number;
  y: number;
  width: number;
  height: number;
  origX: number;
  origY: number;
  origWidth: number;
  origHeight: number;
  cutoutMode: CutoutMode;
  alphaTolerance: number;
  alphaFeather: number;
  dataUrl: string;
  alphaMask: Uint8Array | null;
  maskWidth: number;
  maskHeight: number;
  visible: boolean;
  removeFromBackground: boolean;
}

export interface BrushStroke {
  id: string;
  points: Array<{ x: number; y: number }>;
  radius: number;
}

export interface BackgroundInfo {
  style: "solid" | "gradient" | "textured" | "photographic";
  primaryHex: string;
  secondaryHex: string;
  description: string;
}

export interface LoadedImageSource {
  name: string;
  mimeType: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  fileSizeBytes: number;
  dataUrl: string;
}

export type ViewMode = "composite" | "background" | "compare" | "assets" | "code";
export type ActiveTool = "select" | "add-text" | "extract-region" | "inpaint-brush";

export interface InpaintOptions {
  maskDilation: number;
  textureGrain: number;
}

export interface RawAnalysisTextBlock {
  id: string;
  text: string;
  box2d: [number, number, number, number];
  fontFamily: string;
  fontWeight: string;
  fontStyle: string;
  color: string;
  align: string;
  rotation: number;
  letterSpacing: number;
  lineCount: number;
  fontSize?: number;
}

export interface RawAnalysisImageObject {
  id: string;
  label: string;
  kind: string;
  box2d: [number, number, number, number];
  cutoutMode: string;
}

export interface RawAnalysisResponse {
  textBlocks: RawAnalysisTextBlock[];
  imageObjects: RawAnalysisImageObject[];
  backgroundInfo: BackgroundInfo;
}
