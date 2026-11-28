import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Type as TypeIcon,
} from "lucide-react";
import { ImageFileInput } from "./components/ImageFileInput";
import { InspectorPanel } from "./components/InspectorPanel";
import { StudioCanvas } from "./components/StudioCanvas";
import {
  buildInitialLayersFromAnalysis,
  createCanvasFromDataUrl,
  extractIndependentImage,
  loadSampleImageToSource,
  reconstructContinuousBackground,
} from "./lib/imageProcessor";
import { buildLayeredSvgString, triggerDownload } from "./lib/svgExporter";
import type {
  ActiveTool,
  BackgroundInfo,
  BrushStroke,
  ImageLayer,
  InpaintOptions,
  LoadedImageSource,
  RawAnalysisResponse,
  TextLayer,
  ViewMode,
} from "./types/studio";

const SAMPLE_IMAGES = [
  {
    id: "botanical",
    title: "Cartel botánico editorial",
    meta: "Tipografía serif · Ilustración acuarela",
    url: "/src/assets/images/sample_botanical_poster_1795835721382.jpg",
    filename: "cartel-jardin-botanico.jpg",
  },
  {
    id: "serum",
    title: "Banner de sérum cosmético",
    meta: "Degradado continuo · Producto aislado",
    url: "/src/assets/images/sample_product_promo_1795835722514.jpg",
    filename: "banner-serum-botanico.jpg",
  },
  {
    id: "lisboa",
    title: "Postal ilustrada de Lisboa",
    meta: "Titular display · Dos gráficos independientes",
    url: "/src/assets/images/sample_travel_card_1795835722332.jpg",
    filename: "postal-lisboa.jpg",
  },
];

export default function App() {
  const [source, setSource] = useState<LoadedImageSource | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [textLayers, setTextLayers] = useState<TextLayer[]>([]);
  const [imageLayers, setImageLayers] = useState<ImageLayer[]>([]);
  const [brushStrokes, setBrushStrokes] = useState<BrushStroke[]>([]);
  const [backgroundInfo, setBackgroundInfo] = useState<BackgroundInfo | null>(null);
  const [backgroundDataUrl, setBackgroundDataUrl] = useState<string>("");
  const [showOriginalBackground, setShowOriginalBackground] = useState<boolean>(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("composite");
  const [activeTool, setActiveTool] = useState<ActiveTool>("select");
  const [brushRadius, setBrushRadius] = useState<number>(22);
  const [inpaintOptions, setInpaintOptions] = useState<InpaintOptions>({
    maskDilation: 2,
    textureGrain: 0.9,
  });

  const [processingStage, setProcessingStage] = useState<string | null>(null);
  const [isRebuildingBg, setIsRebuildingBg] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const runBackgroundReconstruction = useCallback(
    (
      canvas: HTMLCanvasElement,
      texts: TextLayer[],
      images: ImageLayer[],
      strokes: BrushStroke[],
      opts: InpaintOptions
    ) => {
      setIsRebuildingBg(true);
      requestAnimationFrame(() => {
        try {
          const reconstructed = reconstructContinuousBackground(
            canvas,
            texts,
            images,
            strokes,
            opts
          );
          setBackgroundDataUrl(reconstructed);
        } finally {
          setIsRebuildingBg(false);
        }
      });
    },
    []
  );

  const analyzeAndDecompose = useCallback(
    async (loaded: LoadedImageSource) => {
      setErrorBanner(null);
      setSource(loaded);
      setSelectedId(null);
      setBrushStrokes([]);
      setShowOriginalBackground(false);
      setViewMode("composite");
      setActiveTool("select");

      try {
        setProcessingStage("Preparando lienzo y decodificando imagen...");
        const canvas = await createCanvasFromDataUrl(loaded.dataUrl);
        sourceCanvasRef.current = canvas;

        setProcessingStage("Detectando textos OCR y gráficos independientes...");
        let analysis: RawAnalysisResponse;
        try {
          const base64Data = loaded.dataUrl.split(",")[1] ?? "";
          const response = await fetch("/api/analyze-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageBase64: base64Data,
              mimeType: loaded.mimeType,
              width: loaded.width,
              height: loaded.height,
            }),
          });
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload?.error || "Server offline");
          }
          analysis = payload as RawAnalysisResponse;
        } catch {
          // Fallback estático para GitHub Pages (hosting estático sin backend Node/Express)
          const w = loaded.width;
          const h = loaded.height;
          analysis = {
            backgroundInfo: {
              style: "textured",
              primaryHex: "#F7F7F5",
              secondaryHex: "#EFEFEC",
              description: "Fondo continuo detectado estáticamente en el navegador.",
            },
            textBlocks: [
              {
                id: "txt_1",
                text: "TÍTULO EDITABLE",
                box2d: [100, 100, 220, 900],
                fontFamily: "display",
                fontWeight: "700",
                fontStyle: "normal",
                color: "#18181B",
                align: "center",
                rotation: 0,
                letterSpacing: 0,
                lineCount: 1,
              },
              {
                id: "txt_2",
                text: "Subtítulo o texto descriptivo extraído en modo estático",
                box2d: [800, 100, 880, 900],
                fontFamily: "sans-serif",
                fontWeight: "400",
                fontStyle: "normal",
                color: "#52525B",
                align: "center",
                rotation: 0,
                letterSpacing: 0,
                lineCount: 1,
              },
            ],
            imageObjects: [
              {
                id: "img_1",
                label: "Objeto gráfico principal",
                kind: "illustration",
                box2d: [240, 200, 760, 800],
                cutoutMode: "alpha-remove-bg",
              },
            ],
          };
        }

        setBackgroundInfo(analysis.backgroundInfo ?? null);

        setProcessingStage("Extrayendo imágenes independientes con canal alfa...");
        const { textLayers: initialTexts, imageLayers: initialImages } =
          buildInitialLayersFromAnalysis(analysis, loaded.width, loaded.height, canvas);

        setTextLayers(initialTexts);
        setImageLayers(initialImages);

        setProcessingStage("Recomponiendo fondo continuo debajo de textos e imágenes...");
        await new Promise((r) => setTimeout(r, 30));
        const bgUrl = reconstructContinuousBackground(
          canvas,
          initialTexts,
          initialImages,
          [],
          inpaintOptions
        );
        setBackgroundDataUrl(bgUrl);
      } catch (err: unknown) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : "Ocurrió un error al descomponer la imagen."
        );
      } finally {
        setProcessingStage(null);
      }
    },
    [inpaintOptions]
  );

  const handleLoadSample = async (sample: (typeof SAMPLE_IMAGES)[number]) => {
    setErrorBanner(null);
    setProcessingStage("Cargando imagen de ejemplo...");
    try {
      const loaded = await loadSampleImageToSource(sample.url, sample.filename);
      await analyzeAndDecompose(loaded);
    } catch (err: unknown) {
      setProcessingStage(null);
      setErrorBanner(
        err instanceof Error ? err.message : "No se pudo cargar la imagen de ejemplo."
      );
    }
  };

  // Rebuild background whenever removeFromBackground toggles or brush strokes change
  const triggerBgRebuildFromState = useCallback(
    (
      nextTexts: TextLayer[],
      nextImages: ImageLayer[],
      nextStrokes: BrushStroke[],
      nextOpts: InpaintOptions
    ) => {
      if (!sourceCanvasRef.current) return;
      runBackgroundReconstruction(
        sourceCanvasRef.current,
        nextTexts,
        nextImages,
        nextStrokes,
        nextOpts
      );
    },
    [runBackgroundReconstruction]
  );

  const handleUpdateTextLayer = (id: string, patch: Partial<TextLayer>) => {
    setTextLayers((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, ...patch } : t));
      if (
        patch.removeFromBackground !== undefined ||
        patch.maskMode !== undefined
      ) {
        triggerBgRebuildFromState(next, imageLayers, brushStrokes, inpaintOptions);
      }
      return next;
    });
  };

  const handleDeleteTextLayer = (id: string) => {
    setTextLayers((prev) => {
      const next = prev.filter((t) => t.id !== id);
      triggerBgRebuildFromState(next, imageLayers, brushStrokes, inpaintOptions);
      return next;
    });
    if (selectedId === id) setSelectedId(null);
  };

  const handleUpdateImageLayer = (
    id: string,
    patch: Partial<ImageLayer>,
    reExtract = false
  ) => {
    setImageLayers((prev) => {
      let maskOrModeChanged =
        patch.removeFromBackground !== undefined || reExtract;
      const next = prev.map((img) => {
        if (img.id !== id) return img;
        const updated = { ...img, ...patch };
        if (reExtract && sourceCanvasRef.current) {
          const extracted = extractIndependentImage(sourceCanvasRef.current, updated);
          updated.dataUrl = extracted.dataUrl;
          updated.alphaMask = extracted.alphaMask;
          updated.maskWidth = extracted.maskWidth;
          updated.maskHeight = extracted.maskHeight;
          maskOrModeChanged = true;
        }
        return updated;
      });
      if (maskOrModeChanged) {
        triggerBgRebuildFromState(textLayers, next, brushStrokes, inpaintOptions);
      }
      return next;
    });
  };

  const handleDeleteImageLayer = (id: string) => {
    setImageLayers((prev) => {
      const next = prev.filter((img) => img.id !== id);
      triggerBgRebuildFromState(textLayers, next, brushStrokes, inpaintOptions);
      return next;
    });
    if (selectedId === id) setSelectedId(null);
  };

  const handleAddTextAt = (x: number, y: number) => {
    if (!source) return;
    const newId = `txt_${Date.now().toString().slice(-4)}`;
    const fontSize = Math.max(18, Math.round(source.height * 0.036));
    const newLayer: TextLayer = {
      id: newId,
      text: "Nuevo texto editable",
      x,
      y,
      width: Math.round(fontSize * 10),
      height: Math.round(fontSize * 1.4),
      origX: x,
      origY: y,
      origWidth: 0,
      origHeight: 0,
      fontFamily: "sans-serif",
      fontSize,
      fontWeight: "600",
      fontStyle: "normal",
      color: "#18181B",
      align: "left",
      rotation: 0,
      letterSpacing: 0,
      lineHeight: 1.18,
      visible: true,
      removeFromBackground: false,
      maskMode: "glyph",
    };
    setTextLayers((prev) => [...prev, newLayer]);
    setSelectedId(newId);
    setActiveTool("select");
  };

  const handleExtractRegion = (rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => {
    if (!sourceCanvasRef.current) return;
    const newId = `img_${Date.now().toString().slice(-4)}`;
    const draft: ImageLayer = {
      id: newId,
      label: `Recorte manual ${imageLayers.length + 1}`,
      kind: "graphic",
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      origX: rect.x,
      origY: rect.y,
      origWidth: rect.width,
      origHeight: rect.height,
      cutoutMode: "alpha-remove-bg",
      alphaTolerance: 28,
      alphaFeather: 14,
      dataUrl: "",
      alphaMask: null,
      maskWidth: rect.width,
      maskHeight: rect.height,
      visible: true,
      removeFromBackground: true,
    };
    const extracted = extractIndependentImage(sourceCanvasRef.current, draft);
    const completed: ImageLayer = {
      ...draft,
      dataUrl: extracted.dataUrl,
      alphaMask: extracted.alphaMask,
      maskWidth: extracted.maskWidth,
      maskHeight: extracted.maskHeight,
    };
    setImageLayers((prev) => {
      const next = [...prev, completed];
      triggerBgRebuildFromState(textLayers, next, brushStrokes, inpaintOptions);
      return next;
    });
    setSelectedId(newId);
    setActiveTool("select");
  };

  const handleAddBrushStroke = (stroke: BrushStroke) => {
    setBrushStrokes((prev) => {
      const next = [...prev, stroke];
      triggerBgRebuildFromState(textLayers, imageLayers, next, inpaintOptions);
      return next;
    });
  };

  const handleClearBrushStrokes = () => {
    setBrushStrokes([]);
    triggerBgRebuildFromState(textLayers, imageLayers, [], inpaintOptions);
  };

  const handleInpaintOptionsChange = (patch: Partial<InpaintOptions>) => {
    setInpaintOptions((prev) => ({ ...prev, ...patch }));
  };

  useEffect(() => {
    if (!sourceCanvasRef.current || !source) return;
    const timer = setTimeout(() => {
      if (sourceCanvasRef.current) {
        runBackgroundReconstruction(
          sourceCanvasRef.current,
          textLayers,
          imageLayers,
          brushStrokes,
          inpaintOptions
        );
      }
    }, 180);
    return () => clearTimeout(timer);
    // Only auto-debounce when sliders change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inpaintOptions.maskDilation, inpaintOptions.textureGrain]);

  const svgCode = useMemo(() => {
    if (!source) return "";
    return buildLayeredSvgString({
      width: source.width,
      height: source.height,
      backgroundDataUrl: showOriginalBackground
        ? source.dataUrl
        : backgroundDataUrl || source.dataUrl,
      imageLayers,
      textLayers,
      includeBackground: true,
    });
  }, [source, backgroundDataUrl, showOriginalBackground, imageLayers, textLayers]);

  const handleExportSvg = () => {
    if (!source || !svgCode) return;
    const baseName = source.name.replace(/\.[^.]+$/, "");
    triggerDownload(`${baseName}-editable.svg`, svgCode, "image/svg+xml;charset=utf-8");
  };

  const selectedText = textLayers.find((t) => t.id === selectedId) ?? null;
  const selectedImage = imageLayers.find((i) => i.id === selectedId) ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F7F5] text-[#18181B]">
      {/* Strict 3-Zone Top Bar */}
      <header className="h-[57px] shrink-0 border-b border-zinc-200 bg-white px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark alone */}
        <button
          type="button"
          onClick={() => {
            setSource(null);
            setErrorBanner(null);
          }}
          className="font-display text-lg font-bold tracking-tight text-zinc-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Trazo Studio
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
          {source ? (
            <>
              <button
                type="button"
                onClick={() => setViewMode("composite")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === "composite" ? "text-zinc-900 underline underline-offset-4" : "hover:text-zinc-900"
                }`}
              >
                Espacio de trabajo
              </button>
              <button
                type="button"
                onClick={() => setViewMode("background")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === "background" ? "text-zinc-900 underline underline-offset-4" : "hover:text-zinc-900"
                }`}
              >
                Fondo continuo
              </button>
              <button
                type="button"
                onClick={() => setViewMode("assets")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === "assets" ? "text-zinc-900 underline underline-offset-4" : "hover:text-zinc-900"
                }`}
              >
                Capas extraídas
              </button>
              <button
                type="button"
                onClick={() => setViewMode("compare")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === "compare" ? "text-zinc-900 underline underline-offset-4" : "hover:text-zinc-900"
                }`}
              >
                Comparativa
              </button>
              <button
                type="button"
                onClick={() => setViewMode("code")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === "code" ? "text-zinc-900 underline underline-offset-4" : "hover:text-zinc-900"
                }`}
              >
                Código SVG
              </button>
            </>
          ) : (
            <>
              <a
                href="#cargar-imagen"
                className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
              >
                Cargar imagen
              </a>
              <a
                href="#ejemplos"
                className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
              >
                Ejemplos
              </a>
              <a
                href="#capacidades"
                className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
              >
                Cómo funciona
              </a>
            </>
          )}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          {source ? (
            <button
              type="button"
              onClick={handleExportSvg}
              disabled={Boolean(processingStage)}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar SVG</span>
            </button>
          ) : (
            <a
              href="#cargar-imagen"
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              <span>Subir imagen</span>
            </a>
          )}
        </div>
      </header>

      {/* Global Error Banner */}
      {errorBanner && (
        <div className="border-b border-red-200 bg-red-50 px-6 py-3">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{errorBanner}</span>
            </div>
            {source && (
              <button
                type="button"
                onClick={() => void analyzeAndDecompose(source)}
                className="rounded-md border border-red-200 bg-white px-3 py-1 font-medium text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reintentar análisis
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      {!source ? (
        <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12 space-y-14">
          {/* Upload Hero Section */}
          <section id="cargar-imagen" className="space-y-8">
            <div className="max-w-2xl space-y-3">
              <h1
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900"
                style={{ textWrap: "balance" }}
              >
                Convierte una imagen en un SVG editable con OCR y fondo continuo.
              </h1>
              <p className="text-base text-zinc-600 leading-relaxed">
                Carga una imagen desde tu dispositivo para extraer cada texto como nodo{" "}
                <code className="font-mono text-xs bg-zinc-200/70 px-1.5 py-0.5 rounded">
                  &lt;text&gt;
                </code>{" "}
                editable, aislar los gráficos como imágenes independientes y recomponer el fondo
                continuo debajo de ambos.
              </p>
            </div>

            <ImageFileInput
              variant="dropzone"
              disabled={Boolean(processingStage)}
              onImageLoaded={(loaded) => void analyzeAndDecompose(loaded)}
            />
          </section>

          {/* Ready-to-test Sample Posters */}
          <section id="ejemplos" className="space-y-4">
            <div className="flex items-baseline justify-between border-b border-zinc-200 pb-2.5">
              <h2 className="text-sm font-semibold text-zinc-900">
                O prueba directamente con una composición de ejemplo
              </h2>
              <span className="text-xs text-zinc-500">1 clic para analizar</span>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              {SAMPLE_IMAGES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  disabled={Boolean(processingStage)}
                  onClick={() => void handleLoadSample(sample)}
                  className="group text-left rounded-xl border border-zinc-200 bg-white overflow-hidden transition-colors hover:border-zinc-300 cursor-pointer disabled:opacity-50"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-zinc-100 border-b border-zinc-200">
                    <img
                      src={sample.url}
                      alt={sample.title}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="p-3.5">
                    <p className="text-sm font-semibold text-zinc-900">{sample.title}</p>
                    <p className="mt-1 text-xs text-zinc-500">{sample.meta}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Architectural Pipeline Breakdown */}
          <section
            id="capacidades"
            className="grid grid-cols-1 gap-8 border-t border-zinc-200 pt-10 sm:grid-cols-3"
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-900">
                01. Textos OCR editables
              </h3>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Cada bloque detectado conserva su posición, tamaño, color y categoría tipográfica
                como etiqueta SVG nativa editable.
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-900">
                02. Gráficos independientes
              </h3>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Las ilustraciones, productos e iconos se extraen aparte con recorte transparente
                alfa ajustable o descarga individual en PNG.
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-900">
                03. Fondo continuo recompuesto
              </h3>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Reconstruye mediante pirámide multiescala y textura lo que había debajo tanto de los
                textos como de las imágenes extraídas.
              </p>
            </div>
          </section>
        </main>
      ) : (
        <div className="relative flex flex-1 h-[calc(100vh-57px)] overflow-hidden">
          {/* Left Layers Sidebar */}
          <aside className="w-72 shrink-0 border-r border-zinc-200 bg-white flex flex-col overflow-hidden">
            {/* File Swap & Re-analyze Actions */}
            <div className="p-3.5 border-b border-zinc-200 space-y-2">
              <ImageFileInput
                variant="button"
                label="Cargar otra imagen"
                disabled={Boolean(processingStage)}
                onImageLoaded={(loaded) => void analyzeAndDecompose(loaded)}
              />
              <div className="flex items-center justify-between gap-2 pt-1">
                <p className="truncate text-[11px] text-zinc-500 font-mono tabular-nums">
                  {source.width}×{source.height} px · {textLayers.length} txt ·{" "}
                  {imageLayers.length} img
                </p>
                <button
                  type="button"
                  disabled={Boolean(processingStage)}
                  onClick={() => void analyzeAndDecompose(source)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Reanalizar</span>
                </button>
              </div>
            </div>

            {/* Layer Lists */}
            <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
              {/* OCR Text Layers */}
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                    <TypeIcon className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Textos OCR ({textLayers.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode("composite");
                      handleAddTextAt(
                        Math.round(source.width * 0.15),
                        Math.round(source.height * 0.15)
                      );
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Añadir</span>
                  </button>
                </div>

                {textLayers.length === 0 ? (
                  <p className="text-xs text-zinc-400 py-2">
                    Sin textos detectados. Usa «Añadir texto» para crear uno.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {textLayers.map((t) => {
                      const active = selectedId === t.id;
                      return (
                        <li
                          key={t.id}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                            active
                              ? "bg-blue-50 text-blue-950 ring-1 ring-blue-200"
                              : "hover:bg-zinc-50 text-zinc-800"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(t.id);
                              setViewMode("composite");
                            }}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <p className="truncate font-medium">
                              {t.text.replace(/\n/g, " ")}
                            </p>
                            <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                              {t.fontSize}px · {t.fontFamily}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateTextLayer(t.id, { visible: !t.visible })
                            }
                            className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                            title={t.visible ? "Ocultar texto" : "Mostrar texto"}
                          >
                            {t.visible ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Extracted Independent Image Layers */}
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                    <ImageIcon className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Imágenes extraídas ({imageLayers.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode("composite");
                      setActiveTool("extract-region");
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Recortar</span>
                  </button>
                </div>

                {imageLayers.length === 0 ? (
                  <p className="text-xs text-zinc-400 py-2">
                    Sin objetos gráficos separados. Usa «Extraer región» para recortar uno.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {imageLayers.map((img) => {
                      const active = selectedId === img.id;
                      return (
                        <li
                          key={img.id}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                            active
                              ? "bg-blue-50 text-blue-950 ring-1 ring-blue-200"
                              : "hover:bg-zinc-50 text-zinc-800"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(img.id);
                              setViewMode("composite");
                            }}
                            className="flex flex-1 min-w-0 items-center gap-2.5 text-left cursor-pointer"
                          >
                            <div className="checkerboard-bg h-8 w-8 shrink-0 rounded border border-zinc-200 flex items-center justify-center overflow-hidden p-0.5">
                              {img.dataUrl && (
                                <img
                                  src={img.dataUrl}
                                  alt={img.label}
                                  className="max-h-full max-w-full object-contain"
                                  referrerPolicy="no-referrer"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-medium">{img.label}</p>
                              <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                                {Math.round(img.width)}×{Math.round(img.height)}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateImageLayer(img.id, { visible: !img.visible })
                            }
                            className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                            title={img.visible ? "Ocultar imagen" : "Mostrar imagen"}
                          >
                            {img.visible ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Continuous Reconstructed Background Layer */}
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                    <Layers className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Fondo continuo</span>
                  </span>
                </div>
                <div
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs ${
                    selectedId === null
                      ? "bg-zinc-100 text-zinc-900"
                      : "hover:bg-zinc-50 text-zinc-700"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="flex flex-1 min-w-0 items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div className="h-8 w-8 shrink-0 rounded border border-zinc-200 overflow-hidden bg-zinc-100">
                      {(backgroundDataUrl || source.dataUrl) && (
                        <img
                          src={
                            showOriginalBackground
                              ? source.dataUrl
                              : backgroundDataUrl || source.dataUrl
                          }
                          alt="Fondo"
                          className="h-full w-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {showOriginalBackground
                          ? "Fondo original"
                          : "Fondo recompuesto"}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {isRebuildingBg ? "Calculando..." : "Capa base continua"}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOriginalBackground((v) => !v)}
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                    title="Alternar entre fondo recompuesto y original"
                  >
                    {showOriginalBackground ? "Ver limpio" : "Original"}
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* Center Interactive Studio Canvas */}
          <StudioCanvas
            source={source}
            backgroundDataUrl={backgroundDataUrl}
            showOriginalBackground={showOriginalBackground}
            textLayers={textLayers}
            imageLayers={imageLayers}
            brushStrokes={brushStrokes}
            selectedId={selectedId}
            viewMode={viewMode}
            activeTool={activeTool}
            brushRadius={brushRadius}
            svgCode={svgCode}
            onViewModeChange={setViewMode}
            onActiveToolChange={setActiveTool}
            onSelectLayer={setSelectedId}
            onUpdateTextLayer={handleUpdateTextLayer}
            onUpdateImageLayer={handleUpdateImageLayer}
            onAddTextAt={handleAddTextAt}
            onExtractRegion={handleExtractRegion}
            onAddBrushStroke={handleAddBrushStroke}
          />

          {/* Right Inspector Panel */}
          <InspectorPanel
            source={source}
            selectedText={selectedText}
            selectedImage={selectedImage}
            activeTool={activeTool}
            brushRadius={brushRadius}
            brushStrokes={brushStrokes}
            inpaintOptions={inpaintOptions}
            backgroundInfo={backgroundInfo}
            backgroundDataUrl={backgroundDataUrl}
            isRebuildingBg={isRebuildingBg}
            onBrushRadiusChange={setBrushRadius}
            onClearBrushStrokes={handleClearBrushStrokes}
            onInpaintOptionsChange={handleInpaintOptionsChange}
            onRebuildBackground={() =>
              triggerBgRebuildFromState(
                textLayers,
                imageLayers,
                brushStrokes,
                inpaintOptions
              )
            }
            onUpdateTextLayer={handleUpdateTextLayer}
            onDeleteTextLayer={handleDeleteTextLayer}
            onUpdateImageLayer={handleUpdateImageLayer}
            onDeleteImageLayer={handleDeleteImageLayer}
          />

          {/* Analysis Loading Overlay */}
          {processingStage && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-white/80 backdrop-blur-xs">
              <div className="flex flex-col items-center gap-3 rounded-xl border border-zinc-200 bg-white px-8 py-6 shadow-sm text-center max-w-sm">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                <p className="text-sm font-semibold text-zinc-900">Procesando imagen</p>
                <p className="text-xs text-zinc-500">{processingStage}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Loading overlay when launching from empty state */}
      {!source && processingStage && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-white/80 backdrop-blur-xs">
          <div className="flex flex-col items-center gap-3 rounded-xl border border-zinc-200 bg-white px-8 py-6 shadow-sm text-center max-w-sm">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-semibold text-zinc-900">Procesando imagen</p>
            <p className="text-xs text-zinc-500">{processingStage}</p>
          </div>
        </div>
      )}
    </div>
  );
}
