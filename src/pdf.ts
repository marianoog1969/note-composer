// Exportacion a PDF vectorial (A4) con pdf-lib, reutilizando el motor de grabado.

import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { GLYPHS } from "./glyphs";
import { HEADER_H, Layout, MARGIN, Prim, SP, layoutScore } from "./layout";
import { NameStyle, Score } from "./model";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const K = 0.6; // puntos por unidad de layout (1 espacio de pauta = 6 pt)
const OX = 40 - MARGIN * K; // el pentagrama empieza a 40 pt del borde
const OY = 32;

export interface PdfOpts {
  showNames: boolean;
  nameStyle: NameStyle;
}

const clean = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const black = rgb(0, 0, 0);

function drawPrim(page: PDFPage, p: Prim, yOff: number, fonts: { r: PDFFont; b: PDFFont }) {
  const X = (x: number) => OX + x * K;
  const Y = (y: number) => PAGE_H - OY - (y + yOff) * K;
  switch (p.t) {
    case "line":
      page.drawLine({
        start: { x: X(p.x1), y: Y(p.y1) },
        end: { x: X(p.x2), y: Y(p.y2) },
        thickness: p.w * K,
        color: black,
      });
      break;
    case "glyph":
      page.drawSvgPath(GLYPHS[p.g].d, {
        x: X(p.x),
        y: Y(p.y),
        scale: SP * (p.k ?? 1) * K,
        color: black,
        borderWidth: 0,
      });
      break;
    case "path":
      page.drawSvgPath(p.d, { x: X(0), y: Y(0), scale: K, color: black, borderWidth: 0 });
      break;
    case "circle":
      page.drawCircle({ x: X(p.cx), y: Y(p.cy), size: p.r * K, color: black, borderWidth: 0 });
      break;
    case "text": {
      const font = p.bold ? fonts.b : fonts.r;
      const s = clean(p.s);
      const size = p.size * K;
      const w = font.widthOfTextAtSize(s, size);
      const x = p.anchor === "middle" ? X(p.x) - w / 2 : p.anchor === "end" ? X(p.x) - w : X(p.x);
      page.drawText(s, { x, y: Y(p.y), size, font, color: black });
      break;
    }
  }
}

export function pdfLayout(score: Score, opts: PdfOpts): Layout {
  return layoutScore(score, {
    width: (PAGE_W - 2 * OX) / K,
    showNames: opts.showNames,
    nameStyle: opts.nameStyle,
  });
}

export async function scoreToPdf(score: Score, opts: PdfOpts): Promise<Uint8Array> {
  const layout = pdfLayout(score, opts);
  const doc = await PDFDocument.create();
  doc.setTitle(clean(score.title.trim() || "Note Composer"));
  doc.setCreator("Note Composer");
  doc.setProducer("Note Composer");
  const fonts = {
    r: await doc.embedFont(StandardFonts.Helvetica),
    b: await doc.embedFont(StandardFonts.HelveticaBold),
  };

  const usable = (PAGE_H - 2 * OY) / K;
  const firstCount = Math.max(1, Math.floor((usable - HEADER_H) / layout.sysH));
  const otherCount = Math.max(1, Math.floor(usable / layout.sysH));

  const pages: number[][] = [];
  let i = 0;
  while (i < layout.systems.length) {
    const n = pages.length === 0 ? firstCount : otherCount;
    pages.push(layout.systems.slice(i, i + n).map((_, k) => i + k));
    i += n;
  }
  if (pages.length === 0) pages.push([]);

  pages.forEach((idxs, pi) => {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    let yOff = 0;
    if (pi === 0) layout.header.forEach((p) => drawPrim(page, p, 0, fonts));
    else yOff = -layout.systems[idxs[0]].y;
    for (const si of idxs) {
      const s = layout.systems[si];
      for (const p of s.prims) drawPrim(page, { ...p } as Prim, yOff + s.y, fonts);
    }
    if (pages.length > 1) {
      const label = `${pi + 1} / ${pages.length}`;
      const w = fonts.r.widthOfTextAtSize(label, 8);
      page.drawText(label, { x: (PAGE_W - w) / 2, y: 16, size: 8, font: fonts.r, color: rgb(0.4, 0.4, 0.4) });
    }
  });

  return doc.save();
}
