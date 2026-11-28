import { analysisSchema, buildAnalysisPrompt, SYSTEM_INSTRUCTION } from "./analysisContract";
import type { RawAnalysisResponse } from "../types/studio";

const API_KEY_STORAGE_KEY = "trazo-studio:gemini-api-key";
const DEFAULT_MODEL = "gemini-4-hydrogen";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

/** Lee la clave introducida por el usuario en este navegador. */
export function getStoredApiKey(): string {
  try {
    return localStorage.getItem(API_KEY_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

/** Guarda (o borra, con cadena vacía) la clave en este navegador. */
export function setStoredApiKey(apiKey: string): void {
  try {
    const value = apiKey.trim();
    if (value) {
      localStorage.setItem(API_KEY_STORAGE_KEY, value);
    } else {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
    }
  } catch {
    // Almacenamiento bloqueado: la clave solo vivirá mientras dure la página.
  }
}

export function getGeminiModel(): string {
  const configured = import.meta.env.VITE_GEMINI_MODEL?.trim();
  return configured || DEFAULT_MODEL;
}

/**
 * Llamada directa a Gemini desde el navegador, pensada para despliegues estáticos
 * (GitHub Pages) donde no existe el backend Express.
 *
 * AVISO: la clave viaja al navegador. Solo debe usarse para prototipos o con
 * claves restringidas por referidor. Para producción, usa el backend Express.
 */
export async function analyzeImageInBrowser(
  imageBase64: string,
  mimeType: string,
  width: number,
  height: number,
  apiKey: string
): Promise<RawAnalysisResponse> {
  if (!apiKey) {
    throw new Error("No se ha configurado ninguna clave de Gemini en este navegador.");
  }

  const normalizedMime =
    mimeType.toLowerCase() === "image/jpg" ? "image/jpeg" : mimeType.toLowerCase();

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/models/${getGeminiModel()}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: normalizedMime, data: imageBase64 } },
              { text: buildAnalysisPrompt(width, height) },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: analysisSchema,
          thinkingConfig: { thinkingLevel: "MEDIUM" },
        },
      }),
    });
  } catch {
    throw new Error(
      "No se pudo conectar con la API de Gemini. Revisa tu conexión e inténtalo de nuevo."
    );
  }

  const payload = await response.json().catch(() => null) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string; status?: string };
  } | null;

  if (!response.ok) {
    const detail = payload?.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`Gemini rechazó la solicitud: ${detail}`);
  }

  const text = payload?.candidates
    ?.flatMap((candidate) => candidate.content?.parts ?? [])
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("El modelo no devolvió resultados de análisis.");
  }

  try {
    return JSON.parse(text) as RawAnalysisResponse;
  } catch {
    throw new Error("Gemini devolvió una respuesta que no es un JSON válido.");
  }
}
