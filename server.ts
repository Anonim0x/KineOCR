import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "La clave GEMINI_API_KEY no está configurada en el servidor. Configúrala en el panel Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isTransient =
        msg.includes("429") ||
        msg.includes("503") ||
        msg.includes("500") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("RESOURCE_EXHAUSTED");
      if (!isTransient || attempt === maxAttempts) {
        throw error;
      }
      const delayMs = 600 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

const analysisSchema = {
  type: Type.OBJECT,
  properties: {
    textBlocks: {
      type: Type.ARRAY,
      description:
        "Todos los bloques o líneas de texto visibles en la imagen para convertirlos en nodos <text> editables en SVG.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: "Identificador único corto, p. ej. txt_1" },
          text: {
            type: Type.STRING,
            description:
              "Texto exacto reconocido respetando mayúsculas, tildes y saltos de línea si es un bloque multilínea.",
          },
          box2d: {
            type: Type.ARRAY,
            description:
              "Caja delimitadora ajustada exactamente al texto [ymin, xmin, ymax, xmax] normalizada de 0 a 1000.",
            items: { type: Type.NUMBER },
          },
          fontFamily: {
            type: Type.STRING,
            description:
              "Categoría tipográfica más cercana: 'sans-serif', 'serif', 'display' o 'monospace'.",
          },
          fontWeight: {
            type: Type.STRING,
            description: "Peso tipográfico estimado: '400', '500', '600', '700' o '800'.",
          },
          fontStyle: {
            type: Type.STRING,
            description: "'normal' o 'italic'.",
          },
          color: {
            type: Type.STRING,
            description: "Color hexadecimal exacto del texto, p. ej. #18181B.",
          },
          align: {
            type: Type.STRING,
            description: "Alineación del texto dentro de su caja: 'left', 'center' o 'right'.",
          },
          rotation: {
            type: Type.NUMBER,
            description: "Ángulo de rotación en grados (normalmente 0).",
          },
          letterSpacing: {
            type: Type.NUMBER,
            description: "Espaciado entre letras estimado en píxeles (por defecto 0).",
          },
          lineCount: {
            type: Type.INTEGER,
            description: "Número de líneas visuales en este bloque (mínimo 1).",
          },
        },
        required: [
          "id",
          "text",
          "box2d",
          "fontFamily",
          "fontWeight",
          "fontStyle",
          "color",
          "align",
          "rotation",
          "letterSpacing",
          "lineCount",
        ],
      },
    },
    imageObjects: {
      type: Type.ARRAY,
      description:
        "Todos los elementos visuales independientes embebidos sobre el fondo (ilustraciones, fotografías, iconos, logotipos, productos, sellos). No incluir textos sueltos ni el propio fondo continuo.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: "Identificador único corto, p. ej. img_1" },
          label: {
            type: Type.STRING,
            description: "Nombre descriptivo breve en español del gráfico extraído.",
          },
          kind: {
            type: Type.STRING,
            description: "Tipo de gráfico: 'photo', 'illustration', 'icon', 'logo' o 'graphic'.",
          },
          box2d: {
            type: Type.ARRAY,
            description:
              "Caja delimitadora completa que envuelve el objeto gráfico [ymin, xmin, ymax, xmax] normalizada de 0 a 1000 con un margen limpio.",
            items: { type: Type.NUMBER },
          },
          cutoutMode: {
            type: Type.STRING,
            description:
              "'alpha-remove-bg' si el objeto está sobre un fondo continuo y debe recortarse con transparencia; 'rectangular' si es una foto encuadrada o tarjeta rectangular.",
          },
        },
        required: ["id", "label", "kind", "box2d", "cutoutMode"],
      },
    },
    backgroundInfo: {
      type: Type.OBJECT,
      description: "Descripción del fondo continuo que subyace debajo de los textos y gráficos.",
      properties: {
        style: {
          type: Type.STRING,
          description: "'solid', 'gradient', 'textured' o 'photographic'.",
        },
        primaryHex: {
          type: Type.STRING,
          description: "Color hexadecimal principal del fondo.",
        },
        secondaryHex: {
          type: Type.STRING,
          description: "Color hexadecimal secundario del fondo.",
        },
        description: {
          type: Type.STRING,
          description: "Breve descripción en español del tipo de fondo.",
        },
      },
      required: ["style", "primaryHex", "secondaryHex", "description"],
    },
  },
  required: ["textBlocks", "imageObjects", "backgroundInfo"],
};

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "25mb" }));

  app.post("/api/analyze-image", async (req, res) => {
    try {
      const { imageBase64, mimeType, width, height } = req.body ?? {};

      if (typeof imageBase64 !== "string" || imageBase64.length < 16) {
        res.status(400).json({ error: "No se recibió ninguna imagen válida para analizar." });
        return;
      }

      const normalizedMime =
        typeof mimeType === "string" && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase() === "image/jpg"
            ? "image/jpeg"
            : mimeType.toLowerCase()
          : "image/png";

      const ai = getGeminiClient();

      const prompt = `Analiza con máxima precisión geométrica esta imagen de ${width || "desconocido"}x${height || "desconocido"} píxeles para descomponerla en capas SVG editables:

1. TEXTOS (OCR): Detecta cada bloque o línea de texto legible en la imagen.
   - Si un título tiene una o dos líneas claramente agrupadas con el mismo estilo, puedes agruparlo con saltos de línea (\\n) o separarlo si cambia el tamaño/color/alineación.
   - No incluyas textos diminutos que formen parte inseparable de la etiqueta interna de un objeto fotográfico complejo (por ejemplo, la etiqueta curva dentro de un frasco de producto) salvo que sea un texto principal legible del diseño.
   - Las coordenadas box2d [ymin, xmin, ymax, xmax] deben estar normalizadas exactamente entre 0 y 1000 y ajustarse fielmente a los límites reales de las letras.
   - Estima con precisión el color hex real del texto, su categoría tipográfica ('sans-serif', 'serif', 'display', 'monospace') y su alineación.

2. IMÁGENES INDEPENDIENTES: Detecta todas las ilustraciones, fotografías, iconos, logotipos o elementos gráficos independientes que flotan sobre el fondo o están incrustados en el diseño.
   - Asegúrate de que box2d [ymin, xmin, ymax, xmax] rodee completamente cada objeto gráfico sin cortar bordes ni sombras importantes.
   - Usa cutoutMode 'alpha-remove-bg' cuando el objeto esté sobre un fondo liso, degradado o continuo y deba extraerse con transparencia; usa 'rectangular' cuando sea una fotografía o recuadro rectangular cerrado.

3. FONDO: Describe el fondo continuo subyacente que quedará tras retirar todos los textos y objetos extraídos.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: normalizedMime,
                  data: imageBase64,
                },
              },
              { text: prompt },
            ],
          },
          config: {
            systemInstruction:
              "Eres un motor de visión artificial y preimpresión vectorial experto en OCR geométrico y segmentación de capas gráficas. Responde estrictamente con el JSON solicitado.",
            responseMimeType: "application/json",
            responseSchema: analysisSchema,
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.MEDIUM,
            },
          },
        })
      );

      const rawText = (response.text ?? "").trim();
      if (!rawText) {
        res.status(502).json({ error: "El modelo no devolvió resultados de análisis." });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (error: unknown) {
      console.error("Error in /api/analyze-image:", error);
      const message = error instanceof Error ? error.message : "Error interno al analizar la imagen.";
      const lower = message.toLowerCase();
      if (lower.includes("api_key_invalid") || lower.includes("permission_denied")) {
        res.status(401).json({
          error:
            "Clave de API de Gemini no válida o sin permisos. Verifica tu clave en el panel Settings > Secrets.",
        });
        return;
      }
      if (lower.includes("resource_exhausted") || lower.includes("429")) {
        res.status(429).json({
          error:
            "Se alcanzó el límite temporal de solicitudes de la API de Gemini. Espera unos segundos e inténtalo de nuevo.",
        });
        return;
      }
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distPath, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build not found");
      }
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Trazo Studio server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
