import React, { useMemo, useRef, useState } from "react";
import {
  Copy,
  Check,
  Download,
  MousePointer2,
  Paintbrush,
  SquareDashed,
  Type as TypeIcon,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from "lucide-react";
import {
  getTextAnchorAttr,
  getTextAnchorX,
  resolveSvgFontStack,
  triggerDownload,
} from "../lib/svgExporter";
import type {
  ActiveTool,
  BrushStroke,
  ImageLayer,
  LoadedImageSource,
  TextLayer,
  ViewMode,
} from "../types/studio";

interface StudioCanvasProps {
  source: LoadedImageSource;
  backgroundDataUrl: string;
  showOriginalBackground: boolean;
  textLayers: TextLayer[];
  imageLayers: ImageLayer[];
  brushStrokes: BrushStroke[];
  selectedId: string | null;
  viewMode: ViewMode;
  activeTool: ActiveTool;
  brushRadius: number;
  svgCode: string;
  onViewModeChange: (mode: ViewMode) => void;
  onActiveToolChange: (tool: ActiveTool) => void;
  onSelectLayer: (id: string | null) => void;
  onUpdateTextLayer: (id: string, patch: Partial<TextLayer>) => void;
  onUpdateImageLayer: (id: string, patch: Partial<ImageLayer>) => void;
  onAddTextAt: (x: number, y: number) => void;
  onExtractRegion: (rect: { x: number; y: number; width: number; height: number }) => void;
  onAddBrushStroke: (stroke: BrushStroke) => void;
}

export const StudioCanvas: React.FC<StudioCanvasProps> = ({
  source,
  backgroundDataUrl,
  showOriginalBackground,
  textLayers,
  imageLayers,
  brushStrokes,
  selectedId,
  viewMode,
  activeTool,
  brushRadius,
  svgCode,
  onViewModeChange,
  onActiveToolChange,
  onSelectLayer,
  onUpdateTextLayer,
  onUpdateImageLayer,
  onAddTextAt,
  onExtractRegion,
  onAddBrushStroke,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [compareSplit, setCompareSplit] = useState<number>(50);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Dragging layer state
  const [dragState, setDragState] = useState<{
    kind: "move-text" | "move-image" | "resize-image";
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Marquee extraction box state
  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  // Active brush drawing state
  const [activeStroke, setActiveStroke] = useState<BrushStroke | null>(null);

  const clientToSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * source.width;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * source.height;
    return {
      x: Math.max(0, Math.min(source.width, x)),
      y: Math.max(0, Math.min(source.height, y)),
    };
  };

  const activeBgHref = showOriginalBackground ? source.dataUrl : backgroundDataUrl || source.dataUrl;

  const selectedText = useMemo(
    () => textLayers.find((t) => t.id === selectedId) ?? null,
    [textLayers, selectedId]
  );
  const selectedImage = useMemo(
    () => imageLayers.find((i) => i.id === selectedId) ?? null,
    [imageLayers, selectedId]
  );

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (viewMode !== "composite" && viewMode !== "background") return;
    const pt = clientToSvgPoint(e.clientX, e.clientY);

    if (activeTool === "add-text") {
      onAddTextAt(Math.round(pt.x), Math.round(pt.y));
      return;
    }

    if (activeTool === "extract-region") {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setMarquee({ startX: pt.x, startY: pt.y, currX: pt.x, currY: pt.y });
      return;
    }

    if (activeTool === "inpaint-brush") {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setActiveStroke({
        id: `stroke_${Date.now()}`,
        points: [pt],
        radius: brushRadius,
      });
      return;
    }

    // Clicked on empty background
    if (e.target === e.currentTarget || (e.target as Element).getAttribute("data-bg-layer") === "true") {
      onSelectLayer(null);
      setEditingTextId(null);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToSvgPoint(e.clientX, e.clientY);

    if (marquee) {
      setMarquee((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
      return;
    }

    if (activeStroke) {
      setActiveStroke((prev) =>
        prev ? { ...prev, points: [...prev.points, pt] } : null
      );
      return;
    }

    if (!dragState) return;
    const dx = pt.x - dragState.startX;
    const dy = pt.y - dragState.startY;

    if (dragState.kind === "move-text") {
      onUpdateTextLayer(dragState.id, {
        x: Math.round(dragState.origX + dx),
        y: Math.round(dragState.origY + dy),
      });
    } else if (dragState.kind === "move-image") {
      onUpdateImageLayer(dragState.id, {
        x: Math.round(dragState.origX + dx),
        y: Math.round(dragState.origY + dy),
      });
    } else if (dragState.kind === "resize-image") {
      const aspect = dragState.origW / Math.max(1, dragState.origH);
      const newW = Math.max(20, Math.round(dragState.origW + dx));
      const newH = e.shiftKey ? Math.max(20, Math.round(dragState.origH + dy)) : Math.max(20, Math.round(newW / aspect));
      onUpdateImageLayer(dragState.id, { width: newW, height: newH });
    }
  };

  const handleSvgPointerUp = () => {
    if (marquee) {
      const x = Math.round(Math.min(marquee.startX, marquee.currX));
      const y = Math.round(Math.min(marquee.startY, marquee.currY));
      const width = Math.round(Math.abs(marquee.currX - marquee.startX));
      const height = Math.round(Math.abs(marquee.currY - marquee.startY));
      setMarquee(null);
      if (width >= 16 && height >= 16) {
        onExtractRegion({ x, y, width, height });
      }
    }

    if (activeStroke) {
      const finished = activeStroke;
      setActiveStroke(null);
      if (finished.points.length > 0) {
        onAddBrushStroke(finished);
      }
    }

    setDragState(null);
  };

  const copySvgCode = async () => {
    try {
      await navigator.clipboard.writeText(svgCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const editingLayer = textLayers.find((t) => t.id === editingTextId) ?? null;

  return (
    <div className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
      {/* Studio Sub-Toolbar */}
      <div className="flex items-center justify-between gap-4 border-b border-zinc-200 bg-white px-4 py-2 shrink-0 overflow-x-auto">
        {/* View Mode Tabs */}
        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 shrink-0">
          {(
            [
              { id: "composite", label: "Compuesto SVG" },
              { id: "background", label: "Solo fondo" },
              { id: "compare", label: "Comparar" },
              { id: "assets", label: "Capas extraídas" },
              { id: "code", label: "Código SVG" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onViewModeChange(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === tab.id
                  ? "bg-white text-zinc-900 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Interactive Canvas Tools */}
        {(viewMode === "composite" || viewMode === "background") && (
          <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 shrink-0">
            <button
              type="button"
              onClick={() => onActiveToolChange("select")}
              title="Seleccionar y mover capas"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === "select"
                  ? "bg-blue-600 text-white"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              <span>Seleccionar</span>
            </button>
            <button
              type="button"
              onClick={() => onActiveToolChange("add-text")}
              title="Haz clic en el lienzo para añadir un nuevo texto"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === "add-text"
                  ? "bg-blue-600 text-white"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <TypeIcon className="h-3.5 w-3.5" />
              <span>Añadir texto</span>
            </button>
            <button
              type="button"
              onClick={() => onActiveToolChange("extract-region")}
              title="Dibuja un recuadro para extraer otra imagen independiente"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === "extract-region"
                  ? "bg-blue-600 text-white"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <SquareDashed className="h-3.5 w-3.5" />
              <span>Extraer región</span>
            </button>
            <button
              type="button"
              onClick={() => onActiveToolChange("inpaint-brush")}
              title="Pinta sobre zonas del fondo que quieras recomponer"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === "inpaint-brush"
                  ? "bg-blue-600 text-white"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <Paintbrush className="h-3.5 w-3.5" />
              <span>Pincel fondo</span>
            </button>
          </div>
        )}

        {/* Zoom Controls */}
        {(viewMode === "composite" || viewMode === "background" || viewMode === "compare") && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.35, Math.round((z - 0.15) * 100) / 100))}
              className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
              title="Alejar"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center text-xs font-mono text-zinc-700 tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
              className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
              title="Acercar"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
              title="Ajustar al 100%"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Viewport Area */}
      <div className="relative flex-1 overflow-auto studio-grid-bg p-6">
        {(viewMode === "composite" || viewMode === "background") && (
          <div className="flex min-h-full items-center justify-center">
            <div
              className="relative shadow-lg ring-1 ring-zinc-300/80 bg-white transition-transform duration-150"
              style={{
                width: `min(100%, ${Math.round(760 * zoom)}px)`,
                aspectRatio: `${source.width} / ${source.height}`,
              }}
            >
              <svg
                ref={svgRef}
                viewBox={`0 0 ${source.width} ${source.height}`}
                className={`h-full w-full block select-none ${
                  activeTool === "inpaint-brush"
                    ? "cursor-crosshair"
                    : activeTool === "extract-region"
                      ? "cursor-crosshair"
                      : activeTool === "add-text"
                        ? "cursor-text"
                        : "cursor-default"
                }`}
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
              >
                {/* Layer 1: Continuous Reconstructed Background */}
                <image
                  data-bg-layer="true"
                  x={0}
                  y={0}
                  width={source.width}
                  height={source.height}
                  href={activeBgHref}
                  preserveAspectRatio="none"
                />

                {/* Layer 2: Independent Extracted Images */}
                {viewMode === "composite" &&
                  imageLayers.map((img) => {
                    if (!img.visible || !img.dataUrl) return null;
                    const isSelected = selectedId === img.id;
                    return (
                      <g key={img.id}>
                        <image
                          x={img.x}
                          y={img.y}
                          width={img.width}
                          height={img.height}
                          href={img.dataUrl}
                          preserveAspectRatio="none"
                          className={activeTool === "select" ? "cursor-move" : ""}
                          onPointerDown={(e) => {
                            if (activeTool !== "select") return;
                            e.stopPropagation();
                            onSelectLayer(img.id);
                            setEditingTextId(null);
                            const pt = clientToSvgPoint(e.clientX, e.clientY);
                            (svgRef.current as Element)?.setPointerCapture?.(e.pointerId);
                            setDragState({
                              kind: "move-image",
                              id: img.id,
                              startX: pt.x,
                              startY: pt.y,
                              origX: img.x,
                              origY: img.y,
                              origW: img.width,
                              origH: img.height,
                            });
                          }}
                        />
                        {isSelected && (
                          <g>
                            <rect
                              x={img.x}
                              y={img.y}
                              width={img.width}
                              height={img.height}
                              fill="none"
                              stroke="#2563EB"
                              strokeWidth={Math.max(1.5, source.width * 0.002)}
                              strokeDasharray={`${Math.max(4, source.width * 0.005)} ${Math.max(3, source.width * 0.004)}`}
                              pointerEvents="none"
                            />
                            {/* Resize handle bottom-right */}
                            <rect
                              x={img.x + img.width - Math.max(8, source.width * 0.01)}
                              y={img.y + img.height - Math.max(8, source.width * 0.01)}
                              width={Math.max(14, source.width * 0.016)}
                              height={Math.max(14, source.width * 0.016)}
                              rx={2}
                              fill="#2563EB"
                              stroke="#FFFFFF"
                              strokeWidth={Math.max(1.5, source.width * 0.002)}
                              className="cursor-nwse-resize"
                              onPointerDown={(e) => {
                                if (activeTool !== "select") return;
                                e.stopPropagation();
                                const pt = clientToSvgPoint(e.clientX, e.clientY);
                                (svgRef.current as Element)?.setPointerCapture?.(e.pointerId);
                                setDragState({
                                  kind: "resize-image",
                                  id: img.id,
                                  startX: pt.x,
                                  startY: pt.y,
                                  origX: img.x,
                                  origY: img.y,
                                  origW: img.width,
                                  origH: img.height,
                                });
                              }}
                            />
                          </g>
                        )}
                      </g>
                    );
                  })}

                {/* Layer 3: Editable OCR Text Elements */}
                {viewMode === "composite" &&
                  textLayers.map((t) => {
                    if (!t.visible) return null;
                    const isSelected = selectedId === t.id;
                    const isEditing = editingTextId === t.id;
                    const anchorX = getTextAnchorX(t);
                    const baselineY = t.y + t.fontSize * 0.88;
                    const textAnchor = getTextAnchorAttr(t.align);
                    const cx = t.x + t.width / 2;
                    const cy = t.y + t.height / 2;
                    const splitLines = t.text.split("\n");
                    const lineStep = t.fontSize * t.lineHeight;

                    return (
                      <g key={t.id}>
                        {isSelected && (
                          <rect
                            x={t.x - 4}
                            y={t.y - 4}
                            width={Math.max(24, t.width + 8)}
                            height={Math.max(18, t.height + 8)}
                            fill="rgba(37, 99, 235, 0.06)"
                            stroke="#2563EB"
                            strokeWidth={Math.max(1.5, source.width * 0.0018)}
                            pointerEvents="none"
                          />
                        )}
                        {!isEditing && (
                          <text
                            x={anchorX}
                            y={baselineY}
                            fill={t.color}
                            fontFamily={resolveSvgFontStack(t.fontFamily)}
                            fontSize={t.fontSize}
                            fontWeight={t.fontWeight}
                            fontStyle={t.fontStyle}
                            textAnchor={textAnchor}
                            letterSpacing={t.letterSpacing}
                            lengthAdjust="spacingAndGlyphs"
                            transform={t.rotation !== 0 ? `rotate(${t.rotation} ${cx} ${cy})` : undefined}
                            className={activeTool === "select" ? "cursor-move" : ""}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              onSelectLayer(t.id);
                              setEditingTextId(t.id);
                            }}
                            onPointerDown={(e) => {
                              if (activeTool !== "select") return;
                              e.stopPropagation();
                              onSelectLayer(t.id);
                              const pt = clientToSvgPoint(e.clientX, e.clientY);
                              (svgRef.current as Element)?.setPointerCapture?.(e.pointerId);
                              setDragState({
                                kind: "move-text",
                                id: t.id,
                                startX: pt.x,
                                startY: pt.y,
                                origX: t.x,
                                origY: t.y,
                                origW: t.width,
                                origH: t.height,
                              });
                            }}
                          >
                            {splitLines.map((line, idx) => (
                              <tspan
                                key={idx}
                                x={anchorX}
                                dy={idx === 0 ? 0 : lineStep}
                                textLength={t.textLength}
                                lengthAdjust="spacingAndGlyphs"
                              >
                                {line || " "}
                              </tspan>
                            ))}
                          </text>
                        )}
                      </g>
                    );
                  })}

                {/* Brush stroke preview while drawing */}
                {activeStroke && activeStroke.points.length > 0 && (
                  <polyline
                    points={activeStroke.points.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none"
                    stroke="rgba(37, 99, 235, 0.45)"
                    strokeWidth={activeStroke.radius * 2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents="none"
                  />
                )}

                {/* Existing brush strokes overlay when brush tool is selected */}
                {activeTool === "inpaint-brush" &&
                  brushStrokes.map((s) => (
                    <polyline
                      key={s.id}
                      points={s.points.map((p) => `${p.x},${p.y}`).join(" ")}
                      fill="none"
                      stroke="rgba(37, 99, 235, 0.2)"
                      strokeWidth={s.radius * 2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      pointerEvents="none"
                    />
                  ))}

                {/* Marquee extraction rectangle */}
                {marquee && (
                  <rect
                    x={Math.min(marquee.startX, marquee.currX)}
                    y={Math.min(marquee.startY, marquee.currY)}
                    width={Math.abs(marquee.currX - marquee.startX)}
                    height={Math.abs(marquee.currY - marquee.startY)}
                    fill="rgba(37, 99, 235, 0.12)"
                    stroke="#2563EB"
                    strokeWidth={Math.max(1.5, source.width * 0.002)}
                    strokeDasharray="6 4"
                    pointerEvents="none"
                  />
                )}
              </svg>

              {/* Inline Textarea Editor Overlay on Double Click */}
              {editingLayer && viewMode === "composite" && (
                <div
                  className="absolute z-20"
                  style={{
                    left: `${(editingLayer.x / source.width) * 100}%`,
                    top: `${(editingLayer.y / source.height) * 100}%`,
                    width: `${Math.max(18, (editingLayer.width / source.width) * 100)}%`,
                  }}
                >
                  <textarea
                    autoFocus
                    value={editingLayer.text}
                    onChange={(e) => onUpdateTextLayer(editingLayer.id, { text: e.target.value })}
                    onBlur={() => setEditingTextId(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingTextId(null);
                    }}
                    rows={Math.max(1, editingLayer.text.split("\n").length)}
                    className="w-full rounded border-2 border-blue-600 bg-white/95 px-2 py-1 text-sm text-zinc-900 shadow-md focus:outline-none"
                  />
                  <span className="mt-1 block text-[11px] text-zinc-600 bg-white/90 px-1.5 py-0.5 rounded w-fit border border-zinc-200">
                    Pulsa Esc o haz clic fuera para aplicar
                  </span>
                </div>
              )}

              {/* Subtle helper hint when selection exists */}
              {(selectedText || selectedImage) && viewMode === "composite" && !editingLayer && (
                <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
                  <span>
                    {selectedText
                      ? "Doble clic sobre el texto para editar directamente o arrástralo para mover."
                      : "Arrastra para mover o usa la esquina inferior derecha para escalar."}
                  </span>
                  <span className="font-mono tabular-nums">
                    {source.width} × {source.height} px
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Split Comparison View */}
        {viewMode === "compare" && (
          <div className="flex min-h-full flex-col items-center justify-center gap-4">
            <div
              className="relative overflow-hidden shadow-lg ring-1 ring-zinc-300/80 bg-white select-none"
              style={{
                width: `min(100%, ${Math.round(760 * zoom)}px)`,
                aspectRatio: `${source.width} / ${source.height}`,
              }}
            >
              {/* Right Side: Reconstructed Layered SVG */}
              <svg
                viewBox={`0 0 ${source.width} ${source.height}`}
                className="h-full w-full block"
              >
                <image
                  x={0}
                  y={0}
                  width={source.width}
                  height={source.height}
                  href={backgroundDataUrl || source.dataUrl}
                  preserveAspectRatio="none"
                />
                {imageLayers.map(
                  (img) =>
                    img.visible &&
                    img.dataUrl && (
                      <image
                        key={img.id}
                        x={img.x}
                        y={img.y}
                        width={img.width}
                        height={img.height}
                        href={img.dataUrl}
                        preserveAspectRatio="none"
                      />
                    )
                )}
                {textLayers.map((t) => {
                  if (!t.visible) return null;
                  const anchorX = getTextAnchorX(t);
                  const baselineY = t.y + t.fontSize * 0.88;
                  const lineStep = t.fontSize * t.lineHeight;
                  return (
                    <text
                      key={t.id}
                      x={anchorX}
                      y={baselineY}
                      fill={t.color}
                      fontFamily={resolveSvgFontStack(t.fontFamily)}
                      fontSize={t.fontSize}
                      fontWeight={t.fontWeight}
                      fontStyle={t.fontStyle}
                      textAnchor={getTextAnchorAttr(t.align)}
                      letterSpacing={t.letterSpacing}
                      lengthAdjust="spacingAndGlyphs"
                    >
                      {t.text.split("\n").map((line, idx) => (
                        <tspan
                          key={idx}
                          x={anchorX}
                          dy={idx === 0 ? 0 : lineStep}
                          textLength={t.textLength}
                          lengthAdjust="spacingAndGlyphs"
                        >
                          {line || " "}
                        </tspan>
                      ))}
                    </text>
                  );
                })}
              </svg>

              {/* Left Side: Original Raster Image clipped by compareSplit */}
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
              >
                <img
                  src={source.dataUrl}
                  alt="Imagen original"
                  className="h-full w-full object-fill"
                  referrerPolicy="no-referrer"
                />
              </div>

              {/* Divider Line */}
              <div
                className="absolute inset-y-0 w-0.5 bg-blue-600 pointer-events-none"
                style={{ left: `${compareSplit}%` }}
              />
            </div>

            <div className="flex w-full max-w-md items-center gap-4 rounded-lg border border-zinc-200 bg-white px-4 py-2.5">
              <span className="text-xs font-medium text-zinc-600 whitespace-nowrap">Original</span>
              <input
                type="range"
                min={0}
                max={100}
                value={compareSplit}
                onChange={(e) => setCompareSplit(Number(e.target.value))}
                className="flex-1 accent-blue-600 cursor-pointer"
                aria-label="Comparar original y SVG reconstruido"
              />
              <span className="text-xs font-medium text-blue-600 whitespace-nowrap">SVG final</span>
            </div>
          </div>
        )}

        {/* Extracted Assets Gallery View */}
        {viewMode === "assets" && (
          <div className="mx-auto max-w-5xl space-y-8">
            <div>
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Fondo continuo recompuesto
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Generado tras retirar {textLayers.filter((t) => t.removeFromBackground).length}{" "}
                    textos y {imageLayers.filter((i) => i.removeFromBackground).length} imágenes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    triggerDownload(
                      `${source.name.replace(/\.[^.]+$/, "")}-fondo-continuo.png`,
                      dataUrlToBlob(backgroundDataUrl || source.dataUrl)
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar fondo PNG</span>
                </button>
              </div>
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white p-3">
                <img
                  src={backgroundDataUrl || source.dataUrl}
                  alt="Fondo continuo recompuesto"
                  className="max-h-80 w-full object-contain mx-auto rounded-lg"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>

            <div>
              <div className="mb-3">
                <h2 className="text-base font-semibold text-zinc-900">
                  Imágenes extraídas independientes ({imageLayers.length})
                </h2>
                <p className="text-xs text-zinc-500">
                  Cada gráfico se incrusta en el SVG como capa independiente y puede descargarse en
                  PNG.
                </p>
              </div>
              {imageLayers.length === 0 ? (
                <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500">
                  No se han detectado gráficos independientes. Puedes usar la herramienta «Extraer
                  región» en el lienzo para recortar uno manualmente.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {imageLayers.map((img) => (
                    <div
                      key={img.id}
                      className="flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white"
                    >
                      <div className="checkerboard-bg flex h-44 items-center justify-center p-4">
                        <img
                          src={img.dataUrl}
                          alt={img.label}
                          className="max-h-full max-w-full object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-zinc-200 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-zinc-900">{img.label}</p>
                          <p className="text-[11px] text-zinc-500 font-mono tabular-nums">
                            {Math.round(img.origWidth)} × {Math.round(img.origHeight)} px ·{" "}
                            {img.cutoutMode === "alpha-remove-bg" ? "Transparente" : "Rectangular"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            triggerDownload(
                              `${img.id}-${img.label.toLowerCase().replace(/\s+/g, "-")}.png`,
                              dataUrlToBlob(img.dataUrl)
                            )
                          }
                          className="rounded-md border border-zinc-200 p-1.5 text-zinc-700 hover:bg-zinc-50 cursor-pointer shrink-0"
                          title="Descargar PNG"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SVG Code Inspector View */}
        {viewMode === "code" && (
          <div className="mx-auto max-w-5xl overflow-hidden rounded-xl border border-zinc-200 bg-white">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">Código fuente SVG por capas</h2>
                <p className="text-xs text-zinc-500 font-mono tabular-nums">
                  {Math.round(svgCode.length / 1024)} KB · 3 grupos (&lt;g id="fondo-continuo"&gt;,
                  &lt;g id="imagenes-extraidas"&gt;, &lt;g id="textos-ocr-editables"&gt;)
                </p>
              </div>
              <button
                type="button"
                onClick={copySvgCode}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar SVG</span>
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-[65vh] overflow-auto bg-zinc-950 p-4 text-xs font-mono text-zinc-200 leading-relaxed">
              <code>{svgCode}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = header.match(/data:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/png";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
