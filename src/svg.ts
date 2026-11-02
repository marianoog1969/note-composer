// Exportacion a imagen: SVG vectorial y PNG (rasterizando ese SVG), reutilizando el motor de grabado.

import { GLYPHS } from "./glyphs";
import { Layout, Prim, SP, layoutScore } from "./layout";
import { NameStyle, Score } from "./model";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function layoutToSvg(l: Layout): string {
  const el = (p: Prim, dy: number) => {
    switch (p.t) {
      case "line":
        return `<line x1="${p.x1}" y1="${p.y1 + dy}" x2="${p.x2}" y2="${p.y2 + dy}" stroke="#000" stroke-width="${p.w}"/>`;
      case "glyph":
        return `<path d="${GLYPHS[p.g].d}" transform="translate(${p.x} ${p.y + dy}) scale(${SP * (p.k ?? 1)})"/>`;
      case "path":
        return `<path d="${p.d}" transform="translate(0 ${dy})"/>`;
      case "circle":
        return `<circle cx="${p.cx}" cy="${p.cy + dy}" r="${p.r}"/>`;
      case "text":
        return `<text x="${p.x}" y="${p.y + dy}" font-size="${p.size}" font-family="Helvetica,Arial,sans-serif" font-weight="${p.bold ? 700 : 400}" text-anchor="${p.anchor}">${esc(p.s)}</text>`;
    }
  };
  const body = [...l.header.map((p) => el(p, 0)), ...l.systems.flatMap((s) => s.prims.map((p) => el(p, s.y)))].join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}"><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
}

export interface ImgOpts {
  showNames: boolean;
  nameStyle: NameStyle;
}

const IMG_WIDTH = 1100; // unidades de layout (1 espacio de pauta = 10)

export function scoreToSvg(score: Score, o: ImgOpts): string {
  return layoutToSvg(layoutScore(score, { width: IMG_WIDTH, showNames: o.showNames, nameStyle: o.nameStyle }));
}

/** Rasteriza el SVG de la partitura a PNG (necesita DOM: canvas e Image). */
export async function scoreToPng(score: Score, o: ImgOpts, scale = 2): Promise<Uint8Array> {
  const svg = scoreToSvg(score, o);
  const m = /width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  const w = Math.round(Number(m?.[1] ?? IMG_WIDTH));
  const h = Math.round(Number(m?.[2] ?? 400));
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("no se pudo generar la imagen"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas no disponible");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    if (!blob) throw new Error("no se pudo codificar el PNG");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
