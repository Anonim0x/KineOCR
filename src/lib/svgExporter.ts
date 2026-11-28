import type { FontCategory, ImageLayer, TextLayer } from "../types/studio";

export function resolveSvgFontStack(category: FontCategory): string {
  switch (category) {
    case "serif":
      return "'Playfair Display', Georgia, 'Times New Roman', serif";
    case "display":
      return "'Bricolage Grotesque', 'Plus Jakarta Sans', system-ui, sans-serif";
    case "monospace":
      return "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";
    case "sans-serif":
    default:
      return "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function getTextAnchorX(layer: TextLayer): number {
  if (layer.align === "center") return layer.x + layer.width / 2;
  if (layer.align === "right") return layer.x + layer.width;
  return layer.x;
}

export function getTextAnchorAttr(align: TextLayer["align"]): "start" | "middle" | "end" {
  if (align === "center") return "middle";
  if (align === "right") return "end";
  return "start";
}

export function buildLayeredSvgString(params: {
  width: number;
  height: number;
  backgroundDataUrl: string;
  imageLayers: ImageLayer[];
  textLayers: TextLayer[];
  includeBackground?: boolean;
}): string {
  const {
    width,
    height,
    backgroundDataUrl,
    imageLayers,
    textLayers,
    includeBackground = true,
  } = params;

  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
  );
  lines.push(`  <defs>`);
  lines.push(`    <style type="text/css"><![CDATA[`);
  lines.push(
    `      @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=JetBrains+Mono:wght@400;500&family=Playfair+Display:ital,wght@0,500;0,700;1,500&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap');`
  );
  lines.push(`    ]]></style>`);
  lines.push(`  </defs>`);

  if (includeBackground && backgroundDataUrl) {
    lines.push(`  <g id="fondo-continuo">`);
    lines.push(
      `    <image id="continuous-background" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" href="${backgroundDataUrl}" />`
    );
    lines.push(`  </g>`);
  }

  const visibleImages = imageLayers.filter((img) => img.visible && img.dataUrl);
  if (visibleImages.length > 0) {
    lines.push(`  <g id="imagenes-extraidas">`);
    for (const img of visibleImages) {
      lines.push(
        `    <image id="${escapeXml(img.id)}" data-label="${escapeXml(img.label)}" x="${Math.round(img.x)}" y="${Math.round(img.y)}" width="${Math.round(img.width)}" height="${Math.round(img.height)}" preserveAspectRatio="none" href="${img.dataUrl}" />`
      );
    }
    lines.push(`  </g>`);
  }

  const visibleTexts = textLayers.filter((t) => t.visible && t.text.trim().length > 0);
  if (visibleTexts.length > 0) {
    lines.push(`  <g id="textos-ocr-editables">`);
    for (const t of visibleTexts) {
      const anchorX = Math.round(getTextAnchorX(t) * 10) / 10;
      const baselineY = Math.round((t.y + t.fontSize * 0.88) * 10) / 10;
      const textAnchor = getTextAnchorAttr(t.align);
      const fontFamily = resolveSvgFontStack(t.fontFamily);
      const cx = Math.round((t.x + t.width / 2) * 10) / 10;
      const cy = Math.round((t.y + t.height / 2) * 10) / 10;
      const transformAttr = t.rotation !== 0 ? ` transform="rotate(${t.rotation} ${cx} ${cy})"` : "";
      const letterSpacingAttr = t.letterSpacing !== 0 ? ` letter-spacing="${t.letterSpacing}"` : "";
      const textLengthAttr =
        t.textLength && t.textLength > 0
          ? ` textLength="${Math.round(t.textLength * 10) / 10}" lengthAdjust="spacingAndGlyphs"`
          : "";

      const splitLines = t.text.split("\n");
      const lineStep = Math.round(t.fontSize * t.lineHeight * 10) / 10;

      lines.push(
        `    <text id="${escapeXml(t.id)}" x="${anchorX}" y="${baselineY}" fill="${escapeXml(t.color)}" font-family="${escapeXml(fontFamily)}" font-size="${t.fontSize}" font-weight="${t.fontWeight}" font-style="${t.fontStyle}" text-anchor="${textAnchor}"${letterSpacingAttr}${transformAttr}>`
      );
      splitLines.forEach((lineText, idx) => {
        if (idx === 0) {
          lines.push(
            `      <tspan x="${anchorX}"${textLengthAttr}>${escapeXml(lineText)}</tspan>`
          );
        } else {
          lines.push(
            `      <tspan x="${anchorX}" dy="${lineStep}"${textLengthAttr}>${escapeXml(lineText)}</tspan>`
          );
        }
      });
      lines.push(`    </text>`);
    }
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);
  return lines.join("\n");
}

export function triggerDownload(filename: string, content: string | Blob, mimeType?: string): void {
  const blob =
    content instanceof Blob ? content : new Blob([content], { type: mimeType ?? "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
