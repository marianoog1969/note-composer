#!/usr/bin/env python3
"""Extrae los glifos musicales de Bravura (SIL OFL 1.1) y genera src/glyphs.ts.

Uso:  python3 scripts/gen-glyphs.py Bravura.otf > src/glyphs.ts
Requiere: pip install fonttools

Las coordenadas se expresan en "espacios de pauta" (1 = distancia entre dos
lineas del pentagrama) con el eje Y hacia abajo (como SVG).
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

GLYPHS = {
    "gClef": 0xE050,
    "accidentalFlat": 0xE260,
    "accidentalNatural": 0xE261,
    "accidentalSharp": 0xE262,
    "noteheadWhole": 0xE0A2,
    "noteheadHalf": 0xE0A3,
    "noteheadBlack": 0xE0A4,
    "flag8thUp": 0xE240,
    "flag8thDown": 0xE241,
    "flag16thUp": 0xE242,
    "flag16thDown": 0xE243,
    "restWhole": 0xE4E3,
    "restHalf": 0xE4E4,
    "restQuarter": 0xE4E5,
    "rest8th": 0xE4E6,
    "rest16th": 0xE4E7,
    "metNoteQuarterUp": 0xE1D5,
    "tuplet3": 0xE883,
    "fClef": 0xE062,
    "cClef": 0xE05C,
    "dynP": 0xE520,
    "dynMezzo": 0xE521,
    "dynF": 0xE522,
    "dynPP": 0xE52B,
    "dynMP": 0xE52C,
    "dynMF": 0xE52D,
    "dynFF": 0xE52F,
    "articAccentAbove": 0xE4A0,
    "articAccentBelow": 0xE4A1,
    "articStaccatoAbove": 0xE4A2,
    "articStaccatoBelow": 0xE4A3,
    "articTenutoAbove": 0xE4A4,
    "articTenutoBelow": 0xE4A5,
    "fermataAbove": 0xE4C0,
    "fermataBelow": 0xE4C1,
}
for i in range(10):
    GLYPHS[f"timeSig{i}"] = 0xE080 + i

UNITS_PER_SPACE = 250.0  # Bravura: 1000 unidades/em, 4 espacios por em


def fmt(v):
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def main(path):
    font = TTFont(path)
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    k = 1.0 / UNITS_PER_SPACE
    matrix = (k, 0, 0, -k, 0, 0)  # escala + inversion de Y
    out = []
    for name, cp in GLYPHS.items():
        gname = cmap[cp]
        pen = SVGPathPen(gs, ntos=fmt)
        gs[gname].draw(TransformPen(pen, matrix))
        bp = BoundsPen(gs)
        gs[gname].draw(TransformPen(bp, matrix))
        x0, y0, x1, y1 = bp.bounds
        out.append(
            f'  {name}: {{ bb: [{fmt(x0)}, {fmt(y0)}, {fmt(x1)}, {fmt(y1)}], d: "{pen.getCommands()}" }},'
        )
    print("// Archivo generado por scripts/gen-glyphs.py a partir de Bravura (SIL OFL 1.1).")
    print("// Unidades: espacios de pauta, eje Y hacia abajo. No editar a mano.")
    print("export interface Glyph { bb: [number, number, number, number]; d: string }")
    print("export const GLYPHS: Record<string, Glyph> = {")
    print("\n".join(out))
    print("};")


if __name__ == "__main__":
    main(sys.argv[1])
