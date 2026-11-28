/**
 * Contrato compartido entre el servidor Express y el cliente estático.
 *
 * El servidor usa este esquema con el SDK de Gemini y el cliente de GitHub Pages
 * lo reutiliza contra el endpoint REST. Así ambas rutas piden exactamente lo mismo.
 */

export const analysisSchema = {
  type: "OBJECT",
  properties: {
    textBlocks: {
      type: "ARRAY",
      description:
        "Todos los bloques o líneas de texto visibles en la imagen para convertirlos en nodos <text> editables en SVG.",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "Identificador único corto, p. ej. txt_1" },
          text: {
            type: "STRING",
            description:
              "Texto exacto reconocido respetando mayúsculas, tildes y saltos de línea si es un bloque multilínea.",
          },
          box2d: {
            type: "ARRAY",
            description:
              "Caja delimitadora ajustada exactamente al texto [ymin, xmin, ymax, xmax] normalizada de 0 a 1000.",
            items: { type: "NUMBER" },
          },
          fontFamily: {
            type: "STRING",
            description:
              "Categoría tipográfica más cercana: 'sans-serif', 'serif', 'display' o 'monospace'.",
          },
          fontWeight: {
            type: "STRING",
            description: "Peso tipográfico estimado: '400', '500', '600', '700' o '800'.",
          },
          fontStyle: {
            type: "STRING",
            description: "'normal' o 'italic'.",
          },
          color: {
            type: "STRING",
            description: "Color hexadecimal exacto del texto, p. ej. #18181B.",
          },
          align: {
            type: "STRING",
            description: "Alineación del texto dentro de su caja: 'left', 'center' o 'right'.",
          },
          rotation: {
            type: "NUMBER",
            description: "Ángulo de rotación en grados (normalmente 0).",
          },
          letterSpacing: {
            type: "NUMBER",
            description: "Espaciado entre letras estimado en píxeles (por defecto 0).",
          },
          lineCount: {
            type: "INTEGER",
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
      type: "ARRAY",
      description:
        "Todos los elementos visuales independientes embebidos sobre el fondo (ilustraciones, fotografías, iconos, logotipos, productos, sellos). No incluir textos sueltos ni el propio fondo continuo.",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING", description: "Identificador único corto, p. ej. img_1" },
          label: {
            type: "STRING",
            description: "Nombre descriptivo breve en español del gráfico extraído.",
          },
          kind: {
            type: "STRING",
            description: "Tipo de gráfico: 'photo', 'illustration', 'icon', 'logo' o 'graphic'.",
          },
          box2d: {
            type: "ARRAY",
            description:
              "Caja delimitadora completa que envuelve el objeto gráfico [ymin, xmin, ymax, xmax] normalizada de 0 a 1000 con un margen limpio.",
            items: { type: "NUMBER" },
          },
          cutoutMode: {
            type: "STRING",
            description:
              "'alpha-remove-bg' si el objeto está sobre un fondo continuo y debe recortarse con transparencia; 'rectangular' si es una foto encuadrada o tarjeta rectangular.",
          },
        },
        required: ["id", "label", "kind", "box2d", "cutoutMode"],
      },
    },
    backgroundInfo: {
      type: "OBJECT",
      description: "Descripción del fondo continuo que subyace debajo de los textos y gráficos.",
      properties: {
        style: {
          type: "STRING",
          description: "'solid', 'gradient', 'textured' o 'photographic'.",
        },
        primaryHex: {
          type: "STRING",
          description: "Color hexadecimal principal del fondo.",
        },
        secondaryHex: {
          type: "STRING",
          description: "Color hexadecimal secundario del fondo.",
        },
        description: {
          type: "STRING",
          description: "Breve descripción en español del tipo de fondo.",
        },
      },
      required: ["style", "primaryHex", "secondaryHex", "description"],
    },
  },
  required: ["textBlocks", "imageObjects", "backgroundInfo"],
} as const;

export const SYSTEM_INSTRUCTION =
  "Eres un motor de visión artificial y preimpresión vectorial experto en OCR geométrico y segmentación de capas gráficas. Responde estrictamente con el JSON solicitado.";

export function buildAnalysisPrompt(width?: number, height?: number): string {
  return `Analiza con máxima precisión geométrica esta imagen de ${width || "desconocido"}x${
    height || "desconocido"
  } píxeles para descomponerla en capas SVG editables:

1. TEXTOS (OCR): Detecta cada bloque o línea de texto legible en la imagen.
   - Si un título tiene una o dos líneas claramente agrupadas con el mismo estilo, puedes agruparlo con saltos de línea (\\n) o separarlo si cambia el tamaño/color/alineación.
   - No incluyas textos diminutos que formen parte inseparable de la etiqueta interna de un objeto fotográfico complejo (por ejemplo, la etiqueta curva dentro de un frasco de producto) salvo que sea un texto principal legible del diseño.
   - Las coordenadas box2d [ymin, xmin, ymax, xmax] deben estar normalizadas exactamente entre 0 y 1000 y ajustarse fielmente a los límites reales de las letras.
   - Estima con precisión el color hex real del texto, su categoría tipográfica ('sans-serif', 'serif', 'display', 'monospace') y su alineación.

2. IMÁGENES INDEPENDIENTES: Detecta todas las ilustraciones, fotografías, iconos, logotipos o elementos gráficos independientes que flotan sobre el fondo o están incrustados en el diseño.
   - Asegúrate de que box2d [ymin, xmin, ymax, xmax] rodee completamente cada objeto gráfico sin cortar bordes ni sombras importantes.
   - Usa cutoutMode 'alpha-remove-bg' cuando el objeto esté sobre un fondo liso, degradado o continuo y deba extraerse con transparencia; usa 'rectangular' cuando sea una fotografía o recuadro rectangular cerrado.

3. FONDO: Describe el fondo continuo subyacente que quedará tras retirar todos los textos y objetos extraídos.`;
}
