import React from "react";
import { Download, RefreshCw, Trash2 } from "lucide-react";
import { triggerDownload } from "../lib/svgExporter";
import type {
  ActiveTool,
  BackgroundInfo,
  BrushStroke,
  CutoutMode,
  FontCategory,
  ImageLayer,
  InpaintOptions,
  LoadedImageSource,
  TextAlign,
  TextLayer,
  TextMaskMode,
} from "../types/studio";

interface InspectorPanelProps {
  source: LoadedImageSource;
  selectedText: TextLayer | null;
  selectedImage: ImageLayer | null;
  activeTool: ActiveTool;
  brushRadius: number;
  brushStrokes: BrushStroke[];
  inpaintOptions: InpaintOptions;
  backgroundInfo: BackgroundInfo | null;
  backgroundDataUrl: string;
  isRebuildingBg: boolean;
  onBrushRadiusChange: (r: number) => void;
  onClearBrushStrokes: () => void;
  onInpaintOptionsChange: (patch: Partial<InpaintOptions>) => void;
  onRebuildBackground: () => void;
  onUpdateTextLayer: (id: string, patch: Partial<TextLayer>) => void;
  onDeleteTextLayer: (id: string) => void;
  onUpdateImageLayer: (id: string, patch: Partial<ImageLayer>, reExtract?: boolean) => void;
  onDeleteImageLayer: (id: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  source,
  selectedText,
  selectedImage,
  activeTool,
  brushRadius,
  brushStrokes,
  inpaintOptions,
  backgroundInfo,
  backgroundDataUrl,
  isRebuildingBg,
  onBrushRadiusChange,
  onClearBrushStrokes,
  onInpaintOptionsChange,
  onRebuildBackground,
  onUpdateTextLayer,
  onDeleteTextLayer,
  onUpdateImageLayer,
  onDeleteImageLayer,
}) => {
  if (selectedText) {
    return (
      <aside className="w-76 shrink-0 border-l border-zinc-200 bg-white overflow-y-auto p-4 space-y-5">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-xs font-semibold text-zinc-900">Propiedades del texto OCR</h2>
            <p className="text-[11px] font-mono text-zinc-400 tabular-nums">{selectedText.id}</p>
          </div>
          <button
            type="button"
            onClick={() => onDeleteTextLayer(selectedText.id)}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
            title="Eliminar texto"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700">Contenido editable</label>
          <textarea
            value={selectedText.text}
            onChange={(e) => onUpdateTextLayer(selectedText.id, { text: e.target.value })}
            rows={3}
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Tipografía</label>
            <select
              value={selectedText.fontFamily}
              onChange={(e) =>
                onUpdateTextLayer(selectedText.id, { fontFamily: e.target.value as FontCategory })
              }
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="sans-serif">Sans-Serif</option>
              <option value="serif">Serif editorial</option>
              <option value="display">Display geométrica</option>
              <option value="monospace">Monospace</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Peso</label>
            <select
              value={selectedText.fontWeight}
              onChange={(e) => onUpdateTextLayer(selectedText.id, { fontWeight: e.target.value })}
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="400">Regular (400)</option>
              <option value="500">Medium (500)</option>
              <option value="600">SemiBold (600)</option>
              <option value="700">Bold (700)</option>
              <option value="800">ExtraBold (800)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Tamaño (px)</label>
            <input
              type="number"
              min={8}
              max={400}
              value={selectedText.fontSize}
              onChange={(e) =>
                onUpdateTextLayer(selectedText.id, { fontSize: Math.max(8, Number(e.target.value)) })
              }
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-zinc-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Color</label>
            <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2 py-1">
              <input
                type="color"
                value={selectedText.color}
                onChange={(e) => onUpdateTextLayer(selectedText.id, { color: e.target.value })}
                className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
              />
              <input
                type="text"
                value={selectedText.color}
                onChange={(e) => onUpdateTextLayer(selectedText.id, { color: e.target.value })}
                className="w-full text-xs font-mono text-zinc-800 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Alineación</label>
            <div className="flex rounded-lg border border-zinc-200 p-0.5">
              {(["left", "center", "right"] as TextAlign[]).map((al) => (
                <button
                  key={al}
                  type="button"
                  onClick={() => onUpdateTextLayer(selectedText.id, { align: al })}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium cursor-pointer ${
                    selectedText.align === al
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {al === "left" ? "Izq" : al === "center" ? "Cen" : "Der"}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Estilo</label>
            <button
              type="button"
              onClick={() =>
                onUpdateTextLayer(selectedText.id, {
                  fontStyle: selectedText.fontStyle === "italic" ? "normal" : "italic",
                })
              }
              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                selectedText.fontStyle === "italic"
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              Cursiva
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Interlineado</label>
            <input
              type="number"
              step={0.05}
              min={0.8}
              max={2.5}
              value={selectedText.lineHeight}
              onChange={(e) =>
                onUpdateTextLayer(selectedText.id, {
                  lineHeight: Math.max(0.8, Number(e.target.value)),
                })
              }
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700">Rotación (°)</label>
            <input
              type="number"
              min={-45}
              max={45}
              value={selectedText.rotation}
              onChange={(e) =>
                onUpdateTextLayer(selectedText.id, { rotation: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="border-t border-zinc-100 pt-4 space-y-3">
          <p className="text-xs font-semibold text-zinc-900">Reconstrucción bajo el texto</p>
          <label className="flex items-center justify-between gap-2 text-xs text-zinc-700 cursor-pointer">
            <span>Borrar texto original del fondo</span>
            <input
              type="checkbox"
              checked={selectedText.removeFromBackground}
              onChange={(e) =>
                onUpdateTextLayer(selectedText.id, { removeFromBackground: e.target.checked })
              }
              className="h-4 w-4 accent-blue-600 rounded cursor-pointer"
            />
          </label>
          <div className="space-y-1.5">
            <label className="block text-xs text-zinc-600">Máscara de borrado</label>
            <div className="flex rounded-lg border border-zinc-200 p-0.5">
              {(
                [
                  { id: "glyph", label: "Solo trazos" },
                  { id: "box", label: "Caja completa" },
                ] as Array<{ id: TextMaskMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateTextLayer(selectedText.id, { maskMode: m.id })}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium cursor-pointer ${
                    selectedText.maskMode === m.id
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>
    );
  }

  if (selectedImage) {
    return (
      <aside className="w-76 shrink-0 border-l border-zinc-200 bg-white overflow-y-auto p-4 space-y-5">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-xs font-semibold text-zinc-900">Imagen extraída</h2>
            <p className="text-[11px] font-mono text-zinc-400 tabular-nums">{selectedImage.id}</p>
          </div>
          <button
            type="button"
            onClick={() => onDeleteImageLayer(selectedImage.id)}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
            title="Eliminar imagen"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <div className="checkerboard-bg flex h-32 items-center justify-center rounded-lg border border-zinc-200 p-2">
          <img
            src={selectedImage.dataUrl}
            alt={selectedImage.label}
            className="max-h-full max-w-full object-contain"
            referrerPolicy="no-referrer"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700">Nombre de capa</label>
          <input
            type="text"
            value={selectedImage.label}
            onChange={(e) => onUpdateImageLayer(selectedImage.id, { label: e.target.value })}
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700">Modo de recorte</label>
          <div className="flex rounded-lg border border-zinc-200 p-0.5">
            {(
              [
                { id: "alpha-remove-bg", label: "Fondo transparente" },
                { id: "rectangular", label: "Rectangular" },
              ] as Array<{ id: CutoutMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateImageLayer(selectedImage.id, { cutoutMode: m.id }, true)}
                className={`flex-1 rounded-md py-1 text-[11px] font-medium cursor-pointer ${
                  selectedImage.cutoutMode === m.id
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {selectedImage.cutoutMode === "alpha-remove-bg" && (
          <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-700">Tolerancia de fondo</span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {selectedImage.alphaTolerance}
                </span>
              </div>
              <input
                type="range"
                min={6}
                max={85}
                value={selectedImage.alphaTolerance}
                onChange={(e) =>
                  onUpdateImageLayer(
                    selectedImage.id,
                    { alphaTolerance: Number(e.target.value) },
                    true
                  )
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-700">Suavizado de borde</span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {selectedImage.alphaFeather}
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={42}
                value={selectedImage.alphaFeather}
                onChange={(e) =>
                  onUpdateImageLayer(
                    selectedImage.id,
                    { alphaFeather: Number(e.target.value) },
                    true
                  )
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-zinc-500">Posición X</label>
            <input
              type="number"
              value={Math.round(selectedImage.x)}
              onChange={(e) =>
                onUpdateImageLayer(selectedImage.id, { x: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-lg border border-zinc-200 px-2 py-1 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500">Posición Y</label>
            <input
              type="number"
              value={Math.round(selectedImage.y)}
              onChange={(e) =>
                onUpdateImageLayer(selectedImage.id, { y: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-lg border border-zinc-200 px-2 py-1 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500">Ancho</label>
            <input
              type="number"
              min={10}
              value={Math.round(selectedImage.width)}
              onChange={(e) =>
                onUpdateImageLayer(selectedImage.id, { width: Math.max(10, Number(e.target.value)) })
              }
              className="mt-1 w-full rounded-lg border border-zinc-200 px-2 py-1 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500">Alto</label>
            <input
              type="number"
              min={10}
              value={Math.round(selectedImage.height)}
              onChange={(e) =>
                onUpdateImageLayer(selectedImage.id, {
                  height: Math.max(10, Number(e.target.value)),
                })
              }
              className="mt-1 w-full rounded-lg border border-zinc-200 px-2 py-1 text-xs font-mono tabular-nums"
            />
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-xs text-zinc-700 cursor-pointer">
          <span>Recomponer fondo debajo</span>
          <input
            type="checkbox"
            checked={selectedImage.removeFromBackground}
            onChange={(e) =>
              onUpdateImageLayer(selectedImage.id, { removeFromBackground: e.target.checked })
            }
            className="h-4 w-4 accent-blue-600 rounded cursor-pointer"
          />
        </label>

        <button
          type="button"
          onClick={() => {
            const [, base64] = selectedImage.dataUrl.split(",");
            const bin = atob(base64);
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            triggerDownload(
              `${selectedImage.id}-${selectedImage.label.toLowerCase().replace(/\s+/g, "-")}.png`,
              new Blob([arr], { type: "image/png" })
            );
          }}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Descargar imagen PNG</span>
        </button>
      </aside>
    );
  }

  // Default Inspector: Continuous Background Reconstruction Controls
  return (
    <aside className="w-76 shrink-0 border-l border-zinc-200 bg-white overflow-y-auto p-4 space-y-5">
      <div className="border-b border-zinc-100 pb-3">
        <h2 className="text-xs font-semibold text-zinc-900">Fondo continuo recompuesto</h2>
        <p className="mt-1 text-xs text-zinc-500">
          {backgroundInfo?.description ||
            "Reconstrucción piramidal y síntesis de textura debajo de textos e imágenes."}
        </p>
      </div>

      {activeTool === "inpaint-brush" && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/60 p-3">
          <div className="flex justify-between text-xs">
            <span className="font-medium text-blue-950">Tamaño del pincel</span>
            <span className="font-mono text-blue-700 tabular-nums">{brushRadius} px</span>
          </div>
          <input
            type="range"
            min={6}
            max={64}
            value={brushRadius}
            onChange={(e) => onBrushRadiusChange(Number(e.target.value))}
            className="w-full accent-blue-600 cursor-pointer"
          />
          {brushStrokes.length > 0 && (
            <button
              type="button"
              onClick={onClearBrushStrokes}
              className="w-full rounded-md border border-blue-200 bg-white py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
            >
              Limpiar trazos manuales ({brushStrokes.length})
            </button>
          )}
        </div>
      )}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="font-medium text-zinc-700">Expansión de máscara</span>
            <span className="font-mono text-zinc-500 tabular-nums">
              +{inpaintOptions.maskDilation} px
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            value={inpaintOptions.maskDilation}
            onChange={(e) => onInpaintOptionsChange({ maskDilation: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
          <p className="text-[11px] text-zinc-400">
            Aumenta este valor si quedan halos o sombras alrededor de textos o recortes.
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="font-medium text-zinc-700">Síntesis de grano / textura</span>
            <span className="font-mono text-zinc-500 tabular-nums">
              {Math.round(inpaintOptions.textureGrain * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1.8}
            step={0.1}
            value={inpaintOptions.textureGrain}
            onChange={(e) => onInpaintOptionsChange({ textureGrain: Number(e.target.value) })}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </div>

        <button
          type="button"
          onClick={onRebuildBackground}
          disabled={isRebuildingBg}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRebuildingBg ? "animate-spin" : ""}`} />
          <span>{isRebuildingBg ? "Recomponiendo..." : "Recomponer fondo ahora"}</span>
        </button>
      </div>

      {backgroundDataUrl && (
        <div className="border-t border-zinc-100 pt-4 space-y-2.5">
          <p className="text-xs font-medium text-zinc-700">Vista previa del fondo limpio</p>
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 p-1.5">
            <img
              src={backgroundDataUrl}
              alt="Fondo continuo"
              className="max-h-36 w-full object-contain rounded"
              referrerPolicy="no-referrer"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const [, base64] = backgroundDataUrl.split(",");
              const bin = atob(base64);
              const arr = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
              triggerDownload(
                `${source.name.replace(/\.[^.]+$/, "")}-fondo-continuo.png`,
                new Blob([arr], { type: "image/png" })
              );
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Descargar fondo PNG</span>
          </button>
        </div>
      )}
    </aside>
  );
};
