/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL absoluta del backend Express, si se usa uno externo con GitHub Pages. */
  readonly VITE_ANALYSIS_API_URL?: string;
  /** Modelo de Gemini usado en el modo navegador. Por defecto gemini-4-hydrogen. */
  readonly VITE_GEMINI_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
