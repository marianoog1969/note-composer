#!/usr/bin/env python3
"""Extrae las muestras de los .js de midi-js-soundfonts (FluidR3_GM, CC-BY 3.0)
a public/sf/<instrumento>/<nota midi>.mp3.

Uso: python3 scripts/gen-samples.py <carpeta_con_los_.js>
Descarga de los .js: https://github.com/gleitz/midi-js-soundfonts (carpeta FluidR3_GM, *-mp3.js)
"""
import base64, os, re, sys

INSTRUMENTS = ["acoustic_grand_piano", "flute", "acoustic_guitar_nylon", "violin",
               "church_organ", "xylophone", "alto_sax", "tenor_sax"]
LO, HI = 45, 99  # A2..D#7: cubre C3..C7 (rango de la app) con margen
SEMI = {"C": 0, "Db": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "Gb": 6, "G": 7, "Ab": 8, "A": 9, "Bb": 10, "B": 11}

src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), "..", "public", "sf")
for inst in INSTRUMENTS:
    txt = open(os.path.join(src, inst + ".js"), encoding="utf-8").read()
    d = os.path.join(out, inst)
    os.makedirs(d, exist_ok=True)
    n = 0
    for name, b64 in re.findall(r'"([A-G]b?-?\d)":\s*"data:audio/mp3;base64,([^"]+)"', txt):
        m = re.match(r"([A-G]b?)(-?\d)", name)
        midi = 12 * (int(m.group(2)) + 1) + SEMI[m.group(1)]
        if LO <= midi <= HI:
            open(os.path.join(d, f"{midi}.mp3"), "wb").write(base64.b64decode(b64))
            n += 1
    print(inst, n, "notas")
