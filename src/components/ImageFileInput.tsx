import React, { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, Upload, AlertCircle, FileImage } from "lucide-react";
import { loadImageFileToSource } from "../lib/imageProcessor";
import type { LoadedImageSource } from "../types/studio";

interface ImageFileInputProps {
  onImageLoaded: (source: LoadedImageSource) => void;
  variant?: "dropzone" | "button";
  disabled?: boolean;
  label?: string;
}

export const ImageFileInput: React.FC<ImageFileInputProps> = ({
  onImageLoaded,
  variant = "dropzone",
  disabled = false,
  label = "Cargar imagen",
}) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedMeta, setSelectedMeta] = useState<{
    name: string;
    sizeKb: number;
  } | null>(null);

  const handleFile = async (file: File | null | undefined) => {
    if (!file || disabled) return;
    setErrorMessage(null);
    setIsReading(true);
    try {
      const source = await loadImageFileToSource(file);
      setSelectedMeta({
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      });
      onImageLoaded(source);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "No se pudo cargar la imagen seleccionada."
      );
    } finally {
      setIsReading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  useEffect(() => {
    if (variant !== "dropzone") return;
    const onPaste = (e: ClipboardEvent) => {
      if (disabled) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void handleFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [variant, disabled]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    void handleFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    void handleFile(file);
  };

  if (variant === "button") {
    return (
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={handleInputChange}
          disabled={disabled || isReading}
          className="sr-only"
        />
        <label
          htmlFor={inputId}
          className={`inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:bg-zinc-50 hover:border-zinc-300 focus-within:ring-2 focus-within:ring-blue-600 ${
            disabled || isReading ? "opacity-50 pointer-events-none" : ""
          }`}
        >
          <Upload className="h-3.5 w-3.5 text-zinc-600" />
          <span>{isReading ? "Leyendo archivo..." : label}</span>
        </label>
        {errorMessage && (
          <p className="mt-1.5 text-xs text-red-600 flex items-center gap-1">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="w-full">
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleInputChange}
        disabled={disabled || isReading}
        className="sr-only"
      />
      <label
        htmlFor={inputId}
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`group relative flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-11 text-center transition-all cursor-pointer ${
          isDragging
            ? "border-blue-600 bg-blue-50/60"
            : "border-zinc-300 bg-white hover:border-zinc-400 hover:bg-zinc-50/70"
        } ${disabled || isReading ? "opacity-60 pointer-events-none" : ""}`}
      >
        <div
          className={`mb-4 flex h-12 w-12 items-center justify-center rounded-lg border transition-colors ${
            isDragging
              ? "border-blue-200 bg-blue-100 text-blue-600"
              : "border-zinc-200 bg-zinc-50 text-zinc-700 group-hover:bg-white"
          }`}
        >
          <ImagePlus className="h-5 w-5" />
        </div>

        <p className="text-base font-semibold text-zinc-900">
          {isReading
            ? "Preparando imagen..."
            : isDragging
              ? "Suelta la imagen aquí para procesarla"
              : "Selecciona una imagen de tu dispositivo"}
        </p>

        <p className="mt-1.5 max-w-md text-sm text-zinc-500">
          Arrastra un archivo aquí, haz clic para explorar tus carpetas o pega desde el portapapeles.
        </p>

        <div className="mt-5 flex items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors group-hover:bg-blue-700 whitespace-nowrap shrink-0">
            <Upload className="h-3.5 w-3.5" />
            <span>Elegir archivo</span>
          </span>
        </div>

        <p className="mt-4 text-xs text-zinc-400 tabular-nums">
          PNG, JPG, WebP o GIF · Máximo 18 MB
        </p>

        {selectedMeta && !errorMessage && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-zinc-600 tabular-nums">
            <FileImage className="h-3.5 w-3.5 text-zinc-400" />
            <span>{selectedMeta.name}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedMeta.sizeKb} KB</span>
          </p>
        )}
      </label>

      {errorMessage && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
};
