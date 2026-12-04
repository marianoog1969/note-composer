// Motor de grabado: convierte una partitura en primitivas de dibujo.
// Lo usan por igual la vista en pantalla (SVG) y la exportacion a PDF.
// Unidades: 1 espacio de pauta (SP) = 10 unidades.

import { GLYPHS } from "./glyphs";
import {
  CLEFS,
  Dur,
  Ev,
  NameStyle,
  POS_MAX,
  POS_MIN,
  Score,
  clefOf,
  evTicks,
  keyAlters,
  keySigPositions,
  noteName,
  posOf,
  staffRows,
} from "./model";

export const SP = 10;
export const STAFF_TOP = 60; // y local de la linea superior del pentagrama
export const SYS_H = 190; // alto de cada sistema
export const MARGIN = 24;
export const HEADER_H = 78;
export const STAFF_STEP = 150; // distancia entre pentagramas de un mismo sistema

const PAD_L = 12;
const PAD_R = 12;
const EMPTY_W = 56;
const REP_PAD = 14; // espacio extra junto a una barra de repeticion
const ACC_W = 14;
const CLEF_W = 34;
const STEM_LEN = 35;
const BEAM_T = 5; // grosor de una barra
const BEAM_GAP = 7.5; // distancia entre barras
const DYN_GLYPH = { pp: "dynPP", p: "dynP", mp: "dynMP", mf: "dynMF", f: "dynF", ff: "dynFF" } as const;
const BASE_W: Record<Dur, number> = { s: 32, e: 36, q: 44, h: 62, w: 86 };

export type Prim =
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; w: number; ev?: number }
  | { t: "glyph"; g: string; x: number; y: number; k?: number; ev?: number }
  | { t: "circle"; cx: number; cy: number; r: number; ev?: number }
  | { t: "path"; d: string; ev?: number }
  | {
      t: "text";
      x: number;
      y: number;
      s: string;
      size: number;
      anchor: "start" | "middle" | "end";
      bold?: boolean;
      role: "title" | "tempo" | "name" | "bar" | "chord" | "lyric";
      ev?: number;
    };

export interface EventInfo {
  id: number;
  x: number;
  y: number;
  cx0: number;
  cx1: number;
  rest: boolean;
}
export interface MeasureInfo {
  /** Pentagrama (orden real) y desplazamiento vertical de ese pentagrama dentro del sistema. */
  staff: number;
  dy: number;
  index: number;
  x0: number;
  x1: number;
  events: EventInfo[];
  slots: number[];
}
export interface SystemLayout {
  y: number;
  prims: Prim[];
  measures: MeasureInfo[];
}
export interface Layout {
  /** Posicion diatonica de la linea inferior del pentagrama (depende de la clave). */
  base: number;
  width: number;
  height: number;
  header: Prim[];
  systems: SystemLayout[];
  /** Alto de cada sistema (crece con el numero de pentagramas) y numero de pentagramas. */
  sysH: number;
  staves: number;
}
export interface LayoutOpts {
  width: number;
  showNames: boolean;
  nameStyle: NameStyle;
}

export const posY = (pos: number, base = 30) => STAFF_TOP + 40 - (pos - base) * 5;
const gw = (g: string) => (GLYPHS[g].bb[2] - GLYPHS[g].bb[0]) * SP;
const n2 = (v: number) => v.toFixed(2);

// ------------------------------------------------------------------ celdas

interface Cell {
  ev: Ev;
  acc: -1 | 0 | 1 | null;
  w: number;
}

function makeCells(m: Ev[], fifths: number): Cell[] {
  const ka = keyAlters(fifths);
  const state = new Map<number, number>();
  return m.map((ev) => {
    let acc: Cell["acc"] = null;
    if (ev.pitch) {
      const pos = posOf(ev.pitch);
      const cur = state.has(pos) ? (state.get(pos) as number) : ka[ev.pitch.step];
      if (ev.pitch.alter !== cur) {
        acc = ev.pitch.alter;
        state.set(pos, ev.pitch.alter);
      }
    }
    const w = BASE_W[ev.dur] * (ev.dots ? 1.25 : 1) * (ev.tup ? 0.85 : 1) + (acc !== null ? ACC_W : 0);
    return { ev, acc, w };
  });
}

const accGlyph = (a: -1 | 0 | 1) =>
  a === 1 ? "accidentalSharp" : a === -1 ? "accidentalFlat" : "accidentalNatural";

function digitsWidth(n: number) {
  return String(n)
    .split("")
    .reduce((a, d) => a + gw("timeSig" + d) + 1, -1);
}

function pushDigits(prims: Prim[], n: number, cx: number, cy: number) {
  const s = String(n);
  const total = digitsWidth(n);
  let x = cx - total / 2;
  for (const d of s) {
    const g = GLYPHS["timeSig" + d];
    // centra cada cifra en vertical sobre cy
    prims.push({ t: "glyph", g: "timeSig" + d, x: x - g.bb[0] * SP, y: cy - ((g.bb[1] + g.bb[3]) / 2) * SP });
    x += gw("timeSig" + d) + 1;
  }
}

// ------------------------------------------------------------------ barras

interface Placed {
  c: Cell;
  cx0: number;
  cx1: number;
  hx: number;
  start: number;
  // solo notas
  pos: number;
  gy: number;
  headName: string;
  headW: number;
  hl: number;
  up: boolean;
  stemX: number;
  attachY: number;
  tipY: number;
  beam: BeamGroup | null;
}
interface BeamGroup {
  idx: number[];
  up: boolean;
  y0: number;
  m: number;
  x0: number;
}
const beamY = (g: BeamGroup, x: number) => g.y0 + g.m * (x - g.x0);

/** Duracion (ticks) de la ventana dentro de la que se agrupan las corcheas. */
function beamUnit(score: Score) {
  if (score.beatType === 8 && score.beats % 3 === 0) return 720; // negra con puntillo
  if (score.beatType === 2) return 960;
  return 480;
}

function beamGroups(ps: Placed[], unit: number): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  let key = "";
  const flush = () => {
    if (cur.length >= 2) out.push(cur);
    cur = [];
  };
  ps.forEach((p, i) => {
    const e = p.c.ev;
    if (e.pitch && (e.dur === "e" || e.dur === "s")) {
      const k = e.tup ? `t${e.tup}` : `w${Math.floor(p.start / unit)}`;
      if (cur.length && k !== key) flush();
      cur.push(i);
      key = k;
    } else flush();
  });
  flush();
  return out;
}

function computeBeam(ps: Placed[], up: boolean, has16: boolean): BeamGroup {
  const len = STEM_LEN + (has16 ? 8 : 0);
  const minLen = 28 + (has16 ? 8 : 0);
  const first = ps[0];
  const last = ps[ps.length - 1];
  const dx = last.stemX - first.stemX;
  const dy = last.attachY - first.attachY;
  const m = dx > 0 ? Math.max(-12, Math.min(12, dy * 0.5)) / dx : 0;
  let y0 = up ? first.attachY - len : first.attachY + len;
  for (const p of ps) {
    const lim = up ? p.attachY - minLen : p.attachY + minLen;
    const yb = y0 + m * (p.stemX - first.stemX);
    if (up ? yb > lim : yb < lim) y0 += lim - yb;
  }
  return { idx: [], up, y0, m, x0: first.stemX };
}

function beamPaths(g: BeamGroup, ps: Placed[]): string[] {
  const dir = g.up ? 1 : -1;
  const quad = (xa: number, xb: number, off: number) => {
    const ya = beamY(g, xa) + dir * off;
    const yb = beamY(g, xb) + dir * off;
    return `M${n2(xa)} ${n2(ya)}L${n2(xb)} ${n2(yb)}L${n2(xb)} ${n2(yb + dir * BEAM_T)}L${n2(xa)} ${n2(ya + dir * BEAM_T)}Z`;
  };
  const out = [quad(ps[0].stemX - 0.6, ps[ps.length - 1].stemX + 0.6, 0)];
  // segunda barra: tramos de semicorcheas; una suelta lleva una barra corta
  for (let i = 0; i < ps.length; ) {
    if (ps[i].c.ev.dur !== "s") {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < ps.length && ps[j + 1].c.ev.dur === "s") j++;
    if (j > i) out.push(quad(ps[i].stemX - 0.6, ps[j].stemX + 0.6, BEAM_GAP));
    else if (i > 0) out.push(quad(ps[i].stemX - 11, ps[i].stemX + 0.6, BEAM_GAP));
    else out.push(quad(ps[i].stemX - 0.6, ps[i].stemX + 11, BEAM_GAP));
    i = j + 1;
  }
  return out;
}

// ------------------------------------------------------------- ligaduras

function tiePath(xa: number, xb: number, y: number, below: boolean): string {
  const w = xb - xa;
  const dir = below ? 1 : -1;
  const h = Math.min(14, 5 + w * 0.1) * 1.33;
  const th = 2.6 * 1.33;
  const c1 = xa + w * 0.25;
  const c2 = xb - w * 0.25;
  return (
    `M${n2(xa)} ${n2(y)}C${n2(c1)} ${n2(y + dir * h)} ${n2(c2)} ${n2(y + dir * h)} ${n2(xb)} ${n2(y)}` +
    `C${n2(c2)} ${n2(y + dir * (h - th))} ${n2(c1)} ${n2(y + dir * (h - th))} ${n2(xa)} ${n2(y)}Z`
  );
}

interface HeadInfo {
  si: number;
  hx: number;
  gy: number;
  headW: number;
  up: boolean;
  dots: boolean;
}

// ------------------------------------------------------------------ layout

/** Columna de un instante: desplazamiento y ancho dentro del compas (compartidos por todos los pentagramas). */
interface Col {
  off: number;
  w: number;
  accW: number;
}
interface Shared {
  flex: number[];
  cols: Col[][]; // por compas, una columna por evento de este pentagrama
  primary: boolean; // solo el primer pentagrama lleva numeros de compas y casillas
}

/** Reparte el ancho de cada compas entre columnas comunes a todos los pentagramas. */
function buildGrid(rows: Ev[][][], fifths: number): { flex: number[]; cols: Col[][][] } {
  const nm = Math.max(...rows.map((r) => r.length));
  const flex: number[] = [];
  const cols: Col[][][] = rows.map(() => []);
  for (let mi = 0; mi < nm; mi++) {
    const cells = rows.map((r) => makeCells(r[mi] ?? [], fifths));
    const spans = cells.map((cs) => {
      let t = 0;
      return cs.map((c) => {
        const a = t;
        t += evTicks(c.ev);
        return { c, a, b: t };
      });
    });
    const onsets = [...new Set(spans.flat().map((x) => x.a))].sort((x, y) => x - y);
    const colW = onsets.map(() => 0);
    const colAcc = onsets.map(() => 0);
    const own = (c: Cell) => (c.acc !== null ? ACC_W : 0);
    spans.flat().forEach((x) => {
      const o = onsets.indexOf(x.a);
      colAcc[o] = Math.max(colAcc[o], own(x.c));
    });
    const info = spans.flat().map((x) => {
      const o = onsets.indexOf(x.a);
      let e = o;
      while (e + 1 < onsets.length && onsets[e + 1] < x.b) e++;
      return { x, o, e };
    });
    // 1) eventos de una sola columna
    info.filter((i) => i.e === i.o).forEach((i) => (colW[i.o] = Math.max(colW[i.o], colAcc[i.o] + i.x.c.w - own(i.x.c))));
    // 2) eventos que abarcan varias columnas: si no caben, se reparte lo que falta
    info
      .filter((i) => i.e > i.o)
      .sort((p, q) => p.e - p.o - (q.e - q.o))
      .forEach((i) => {
        let sum = 0;
        for (let k = i.o; k <= i.e; k++) sum += colW[k];
        const need = i.x.c.w + (colAcc[i.o] - own(i.x.c));
        if (sum < need) for (let k = i.o; k <= i.e; k++) colW[k] += (need - sum) / (i.e - i.o + 1);
      });
    const off: number[] = [];
    let acc = 0;
    colW.forEach((w, k) => {
      off[k] = acc;
      acc += w;
    });
    flex.push(Math.max(acc, EMPTY_W));
    spans.forEach((sp, k) =>
      cols[k].push(
        sp.map((x) => {
          const o = onsets.indexOf(x.a);
          return { off: off[o], w: colW[o], accW: colAcc[o] };
        }),
      ),
    );
  }
  return { flex, cols };
}

function shiftPrim(p: Prim, dy: number): Prim {
  switch (p.t) {
    case "line":
      return { ...p, y1: p.y1 + dy, y2: p.y2 + dy };
    case "glyph":
      return { ...p, y: p.y + dy };
    case "circle":
      return { ...p, cy: p.cy + dy };
    case "text":
      return { ...p, y: p.y + dy };
    case "path": {
      // el trazado usa solo coordenadas absolutas: las impares son y
      let k = 0;
      return { ...p, d: p.d.replace(/-?\d+(\.\d+)?/g, (m) => (k++ % 2 === 1 ? n2(parseFloat(m) + dy) : m)) };
    }
  }
}

export function layoutScore(score: Score, opt: LayoutOpts): Layout {
  const rows = staffRows(score);
  const grid = buildGrid(rows, score.fifths);
  const lays = rows.map((r, k) =>
    layoutStaff({ ...score, measures: r, others: undefined, active: undefined }, opt, { flex: grid.flex, cols: grid.cols[k], primary: k === 0 }),
  );
  const n = rows.length;
  const out = lays[0];
  const sysH = SYS_H + (n - 1) * STAFF_STEP;
  out.systems.forEach((sys, si) => {
    sys.y = HEADER_H + si * sysH;
    sys.measures.forEach((m) => {
      m.staff = 0;
      m.dy = 0;
    });
    for (let k = 1; k < n; k++) {
      const dy = k * STAFF_STEP;
      const o = lays[k].systems[si];
      sys.prims.push(...o.prims.map((p) => shiftPrim(p, dy)));
      sys.measures.push(
        ...o.measures.map((m) => ({ ...m, staff: k, dy, events: m.events.map((e) => ({ ...e, y: e.y + dy })) })),
      );
    }
    if (n > 1) {
      const x0 = MARGIN;
      sys.prims.push({ t: "line", x1: x0, y1: STAFF_TOP, x2: x0, y2: STAFF_TOP + 40 + (n - 1) * STAFF_STEP, w: 1.6 });
    }
  });
  out.sysH = sysH;
  out.staves = n;
  out.height = HEADER_H + out.systems.length * sysH + 10;
  return out;
}

function layoutStaff(score: Score, opt: LayoutOpts, sh: Shared): Layout {
  const width = Math.max(520, opt.width);
  const clef = clefOf(score);
  const base = CLEFS[clef].base;
  const py = (pos: number) => posY(pos, base);
  const avail = width - 2 * MARGIN;
  const cells = score.measures.map((m) => makeCells(m, score.fifths));
  const nat = cells.map((_cs, mi) => ({
    flex: sh.flex[mi],
    fixed: PAD_L + PAD_R + (score.marks?.[mi]?.repStart ? REP_PAD : 0) + (score.marks?.[mi]?.repEnd ? REP_PAD : 0),
  }));

  const nAcc = Math.abs(score.fifths);
  const keyW = nAcc ? nAcc * 11 + 6 : 0;
  const timeW = Math.max(digitsWidth(score.beats), digitsWidth(score.beatType)) + 14;
  const prefix = (first: boolean) => 6 + CLEF_W + keyW + (first ? timeW : 0) + 8;
  const unit = beamUnit(score);

  // ---- reparto de compases en sistemas
  const lines: number[][] = [];
  let cur: number[] = [];
  let w = prefix(true);
  for (let i = 0; i < cells.length; i++) {
    const mw = nat[i].flex + nat[i].fixed;
    if (cur.length && w + mw > avail) {
      lines.push(cur);
      cur = [];
      w = prefix(false);
    }
    cur.push(i);
    w += mw;
  }
  lines.push(cur);

  const systems: SystemLayout[] = [];
  const lastMeasure = score.measures.length - 1;
  const heads = new Map<number, HeadInfo>();
  const sysStart: number[] = [];
  const sysEnd: number[] = [];
  const sysDynY: number[] = [];
  const evPos = new Map<number, { si: number; hx: number; dynW: number }>();

  lines.forEach((idxs, si) => {
    const first = si === 0;
    const last = si === lines.length - 1;
    const pre = prefix(first);
    const fixedSum = idxs.reduce((a, i) => a + nat[i].fixed, 0);
    const flexSum = idxs.reduce((a, i) => a + nat[i].flex, 0);
    let scale = (avail - pre - fixedSum) / flexSum;
    if (last) {
      const natural = pre + fixedSum + flexSum;
      scale = natural / avail < 0.6 ? 1 : Math.min(scale, 1.6);
    }
    scale = Math.max(0.85, scale);

    const x0 = MARGIN;
    const x1 = x0 + pre + fixedSum + flexSum * scale;
    const prims: Prim[] = [];
    const bottom = STAFF_TOP + 40;
    sysStart[si] = x0 + pre;
    sysEnd[si] = x1;

    // pentagrama
    for (let i = 0; i < 5; i++) {
      prims.push({ t: "line", x1: x0, y1: STAFF_TOP + i * SP, x2: x1, y2: STAFF_TOP + i * SP, w: 1.3 });
    }
    prims.push({ t: "line", x1: x0, y1: STAFF_TOP, x2: x0, y2: bottom, w: 1.6 });

    // clave, armadura y compas
    prims.push({ t: "glyph", g: CLEFS[clef].glyph, x: x0 + 6, y: py(CLEFS[clef].anchor) });
    let px = x0 + 6 + CLEF_W;
    const accName = score.fifths > 0 ? "accidentalSharp" : "accidentalFlat";
    keySigPositions(score.fifths, clef).forEach((pos, i) => {
      prims.push({ t: "glyph", g: accName, x: px + i * 11, y: py(pos) });
    });
    px += keyW;
    if (first) {
      const cx = px + timeW / 2 - 2;
      pushDigits(prims, score.beats, cx, STAFF_TOP + 10);
      pushDigits(prims, score.beatType, cx, STAFF_TOP + 30);
    }

    // nota mas grave del sistema (para colocar los nombres debajo)
    let lowY = bottom;
    for (const i of idxs) {
      for (const c of cells[i]) {
        if (c.ev.pitch) lowY = Math.max(lowY, py(posOf(c.ev.pitch)) + 5);
      }
    }
    const evs = idxs.flatMap((i) => cells[i].map((c) => c.ev));
    const hasDyn = evs.some((e) => e.dyn || e.hp);
    const dynY = Math.max(bottom + 30, lowY + 26);
    const nameY = Math.max(bottom + 48, lowY + 18, hasDyn ? dynY + 24 : 0);
    const lyricY = opt.showNames ? nameY + 18 : Math.max(bottom + 36, lowY + 22, hasDyn ? dynY + 22 : 0);
    sysDynY[si] = dynY;
    const sysPlaced: Placed[] = [];

    const mInfos: MeasureInfo[] = [];
    let mx0 = x0 + pre;
    for (const mi of idxs) {
      const cs = cells[mi];
      const flexAlloc = nat[mi].flex * scale;
      // numero de compas al inicio de cada sistema (salvo el primero), como en la edicion normal
      if (sh.primary && mi === idxs[0] && mi > 0) {
        prims.push({ t: "text", x: mx0 + 2, y: STAFF_TOP - 8, s: String(score.pickup ? mi : mi + 1), size: 10, anchor: "start", role: "bar" });
      }
      const events: EventInfo[] = [];
      const slots: number[] = [];

      // ---- 1) posiciones de cada evento
      const placed: Placed[] = [];
      const mk = score.marks?.[mi] ?? {};
      const xs = mx0 + PAD_L + (mk.repStart ? REP_PAD : 0);
      let x = xs;
      // en la anacrusa los tiempos se cuentan desde el final del compas, como si faltara el principio
      let tick = mi === 0 && score.pickup ? (score.beats * 1920) / score.beatType - score.pickup : 0;
      for (let ci = 0; ci < cs.length; ci++) {
        const c = cs[ci];
        const col = sh.cols[mi][ci];
        const cw = col.w * scale;
        const cx0 = xs + col.off * scale;
        const cx1 = cx0 + cw;
        x = cx1;
        const accW = col.accW;
        const hx = cx0 + accW + (cw - accW) / 2;
        const p: Placed = {
          c, cx0, cx1, hx, start: tick,
          pos: 0, gy: 0, headName: "", headW: 0, hl: 0,
          up: true, stemX: 0, attachY: 0, tipY: 0, beam: null,
        };
        tick += evTicks(c.ev);
        if (c.ev.pitch) {
          p.pos = posOf(c.ev.pitch);
          p.gy = py(p.pos);
          p.headName = c.ev.dur === "w" ? "noteheadWhole" : c.ev.dur === "h" ? "noteheadHalf" : "noteheadBlack";
          p.headW = gw(p.headName);
          p.hl = hx - p.headW / 2;
          p.up = p.pos < base + 4;
        }
        placed.push(p);
      }
      const setStem = (p: Placed) => {
        p.stemX = p.up ? p.hl + p.headW - 0.6 : p.hl + 0.6;
        p.attachY = p.up ? p.gy - 1.68 : p.gy + 1.68;
      };
      placed.forEach((p) => p.c.ev.pitch && setStem(p));

      // ---- 2) barras
      const beams: Array<{ g: BeamGroup; ps: Placed[] }> = [];
      for (const idx of beamGroups(placed, unit)) {
        const ps = idx.map((i) => placed[i]);
        // norma: manda la nota mas alejada de la linea central (Si4); si empatan, plicas abajo
        const mid = base + 4;
        const far = ps.reduce((a, p) => (Math.abs(p.pos - mid) > Math.abs(a - mid) ? p.pos : a), ps[0].pos);
        const up = far < mid;
        ps.forEach((p) => {
          p.up = up;
          setStem(p);
        });
        const g = computeBeam(ps, up, ps.some((p) => p.c.ev.dur === "s"));
        g.idx = idx;
        ps.forEach((p) => (p.beam = g));
        beams.push({ g, ps });
      }

      // ---- 3) dibujo de cada evento
      for (const p of placed) {
        const { c, hx, cx0, cx1 } = p;
        const ev = c.ev;
        slots.push(cx0);
        sysPlaced.push(p);
        const dw = ev.dyn ? gw(DYN_GLYPH[ev.dyn]) : 0;
        evPos.set(ev.id, { si, hx, dynW: dw });
        if (ev.dyn) {
          const g = DYN_GLYPH[ev.dyn];
          prims.push({ t: "glyph", g, x: hx - dw / 2 - GLYPHS[g].bb[0] * SP, y: dynY });
        }
        if (ev.lyric) prims.push({ t: "text", x: hx, y: lyricY, s: ev.lyric, size: 13, anchor: "middle", role: "lyric" });

        if (!ev.pitch) {
          // silencio
          const g = { w: "restWhole", h: "restHalf", q: "restQuarter", e: "rest8th", s: "rest16th" }[ev.dur];
          const bb = GLYPHS[g].bb;
          const gx = hx - ((bb[0] + bb[2]) / 2) * SP;
          let gy: number;
          if (ev.dur === "w") gy = STAFF_TOP + 10 - bb[1] * SP;
          else if (ev.dur === "h") gy = STAFF_TOP + 20 - bb[3] * SP;
          else gy = STAFF_TOP + 20 - ((bb[1] + bb[3]) / 2) * SP;
          prims.push({ t: "glyph", g, x: gx, y: gy, ev: ev.id });
          if (ev.dots) {
            prims.push({ t: "circle", cx: hx + ((bb[2] - bb[0]) * SP) / 2 + 5, cy: STAFF_TOP + 15, r: 1.5, ev: ev.id });
          }
          events.push({ id: ev.id, x: hx, y: STAFF_TOP + 20, cx0, cx1, rest: true });
          continue;
        }

        // nota
        const { pos, gy, hl, headW } = p;

        // lineas adicionales
        const ledA = hl - 4;
        const ledB = hl + headW + 4;
        if (pos <= base - 2) for (let q = base - 2; q >= pos; q -= 2) prims.push({ t: "line", x1: ledA, y1: py(q), x2: ledB, y2: py(q), w: 1.6, ev: ev.id });
        if (pos >= base + 10) for (let q = base + 10; q <= pos; q += 2) prims.push({ t: "line", x1: ledA, y1: py(q), x2: ledB, y2: py(q), w: 1.6, ev: ev.id });

        if (c.acc !== null) {
          const ag = accGlyph(c.acc);
          prims.push({ t: "glyph", g: ag, x: hl - 2.5 - GLYPHS[ag].bb[2] * SP, y: gy, ev: ev.id });
        }
        prims.push({ t: "glyph", g: p.headName, x: hl, y: gy, ev: ev.id });

        if (ev.dur !== "w") {
          let tip: number;
          if (p.beam) {
            tip = beamY(p.beam, p.stemX);
          } else {
            const len = STEM_LEN + (ev.dur === "s" ? 10 : 0);
            tip = p.up ? p.attachY - len : p.attachY + len;
            const mid = STAFF_TOP + 20;
            tip = p.up ? Math.min(tip, mid) : Math.max(tip, mid);
          }
          p.tipY = tip;
          prims.push({ t: "line", x1: p.stemX, y1: p.attachY, x2: p.stemX, y2: tip, w: 1.2, ev: ev.id });
          if (!p.beam && (ev.dur === "e" || ev.dur === "s")) {
            const fg = `flag${ev.dur === "e" ? "8th" : "16th"}${p.up ? "Up" : "Down"}`;
            prims.push({ t: "glyph", g: fg, x: p.stemX - 0.6, y: tip, ev: ev.id });
          }
        } else {
          p.tipY = p.up ? gy - 5 : gy + 5;
        }
        if (ev.dots) {
          prims.push({ t: "circle", cx: hl + headW + 5, cy: gy - (pos % 2 === 0 ? 5 : 0), r: 1.5, ev: ev.id });
        }
        if (ev.art) {
          const below = p.up; // junto a la cabeza, al lado contrario de la plica
          const g = { stac: "articStaccato", acc: "articAccent", ten: "articTenuto" }[ev.art] + (below ? "Below" : "Above");
          const bb = GLYPHS[g].bb;
          let ty = gy + (below ? 9 : -9);
          // dentro del pentagrama, el signo va en el espacio libre mas cercano (no sobre una linea ni sobre la cabeza)
          if (ty > STAFF_TOP && ty < STAFF_TOP + 40) {
            const k = below ? Math.ceil((gy + 7 - STAFF_TOP - 5) / 10) : Math.floor((gy - 7 - STAFF_TOP - 5) / 10);
            ty = STAFF_TOP + 5 + k * 10;
          }
          prims.push({ t: "glyph", g, x: hx - ((bb[0] + bb[2]) / 2) * SP, y: ty - ((bb[1] + bb[3]) / 2) * SP });
        }
        if (opt.showNames) {
          prims.push({
            t: "text",
            x: hx,
            y: nameY,
            s: noteName(ev.pitch, opt.nameStyle),
            size: 12,
            anchor: "middle",
            role: "name",
            ev: ev.id,
          });
        }
        heads.set(ev.id, { si, hx, gy, headW, up: p.up, dots: !!ev.dots });
        events.push({ id: ev.id, x: hx, y: gy, cx0, cx1, rest: false });
      }

      // ---- 4) barras dibujadas
      for (const { g, ps } of beams) for (const d of beamPaths(g, ps)) prims.push({ t: "path", d });

      // ---- 5) tresillos: numero (con barra) o corchete con numero
      for (let i = 0; i < placed.length; ) {
        const e = placed[i].c.ev;
        if (e.tup && placed[i + 1]?.c.ev.tup === e.tup && placed[i + 2]?.c.ev.tup === e.tup) {
          const ps = [placed[i], placed[i + 1], placed[i + 2]];
          const notes = ps.filter((p) => p.c.ev.pitch);
          const beamed = ps.every((p) => p.beam && p.beam === ps[0].beam);
          const up = beamed
            ? (ps[0].beam as BeamGroup).up
            : notes.length
              ? notes.filter((n) => n.up).length >= notes.length - notes.filter((n) => n.up).length
              : true;
          const f = ps[0];
          const l = ps[2];
          const xL = f.c.ev.pitch ? f.hl - 1 : f.hx - 6;
          const xR = l.c.ev.pitch ? l.hl + l.headW + 1 : l.hx + 6;
          const cx = (xL + xR) / 2;
          const bb = GLYPHS.tuplet3.bb;
          const gh = (bb[3] - bb[1]) * SP;
          const put = (cy: number) =>
            prims.push({
              t: "glyph",
              g: "tuplet3",
              x: cx - ((bb[0] + bb[2]) / 2) * SP,
              y: cy - ((bb[1] + bb[3]) / 2) * SP,
            });
          if (beamed) {
            const edge = beamY(ps[0].beam as BeamGroup, cx);
            put(up ? edge - 6 - gh / 2 : edge + 6 + gh / 2);
          } else {
            const ext = up
              ? Math.min(STAFF_TOP, ...notes.map((n) => Math.min(n.tipY, n.gy - 5)))
              : Math.max(STAFF_TOP + 40, ...notes.map((n) => Math.max(n.tipY, n.gy + 5)));
            const by = up ? ext - 9 : ext + 9;
            const hook = up ? 5 : -5;
            const seg = (ax: number, ay: number, bx: number, byy: number) =>
              prims.push({ t: "line", x1: ax, y1: ay, x2: bx, y2: byy, w: 1.2 });
            seg(xL, by, cx - 8, by);
            seg(cx + 8, by, xR, by);
            seg(xL, by, xL, by + hook);
            seg(xR, by, xR, by + hook);
            put(by);
          }
          i += 3;
        } else i++;
      }

      const mx1 = mx0 + PAD_L + (mk.repStart ? REP_PAD : 0) + flexAlloc + PAD_R + (mk.repEnd ? REP_PAD : 0);
      slots.push(cs.length ? x + 4 : (mx0 + mx1) / 2);
      const dots = (cx: number) => {
        prims.push({ t: "circle", cx, cy: STAFF_TOP + 15, r: 2 });
        prims.push({ t: "circle", cx, cy: STAFF_TOP + 25, r: 2 });
      };
      if (mk.repStart) {
        prims.push({ t: "line", x1: mx0 + 2.5, y1: STAFF_TOP, x2: mx0 + 2.5, y2: bottom, w: 5 });
        prims.push({ t: "line", x1: mx0 + 8, y1: STAFF_TOP, x2: mx0 + 8, y2: bottom, w: 1.6 });
        dots(mx0 + 14);
      }
      if (mk.repEnd) {
        dots(mx1 - 16);
        prims.push({ t: "line", x1: mx1 - 9, y1: STAFF_TOP, x2: mx1 - 9, y2: bottom, w: 1.6 });
        prims.push({ t: "line", x1: mx1 - 3, y1: STAFF_TOP, x2: mx1 - 3, y2: bottom, w: 5 });
      } else if (mi === lastMeasure) {
        prims.push({ t: "line", x1: mx1 - 6, y1: STAFF_TOP, x2: mx1 - 6, y2: bottom, w: 1.6 });
        prims.push({ t: "line", x1: mx1 - 2.5, y1: STAFF_TOP, x2: mx1 - 2.5, y2: bottom, w: 5 });
      } else {
        prims.push({ t: "line", x1: mx1, y1: STAFF_TOP, x2: mx1, y2: bottom, w: 1.6 });
      }
      mInfos.push({ staff: 0, dy: 0, index: mi, x0: mx0, x1: mx1, events, slots });
      mx0 = mx1;
    }

    // cifrados y fermatas, sobre el pentagrama (a una altura comun en todo el sistema)
    let topY = STAFF_TOP;
    for (const p of sysPlaced) if (p.c.ev.pitch) topY = Math.min(topY, p.tipY, p.gy - 5);
    const hasFerm = sysPlaced.some((p) => p.c.ev.ferm);
    const fermY = Math.min(STAFF_TOP - 8, topY - 6);
    const chordY = Math.min(STAFF_TOP - 16, topY - 10) - (hasFerm ? 14 : 0);
    let hasChord = false;
    for (const p of sysPlaced) {
      const ev = p.c.ev;
      if (ev.ferm) {
        const bb = GLYPHS.fermataAbove.bb;
        prims.push({ t: "glyph", g: "fermataAbove", x: p.hx - ((bb[0] + bb[2]) / 2) * SP, y: fermY });
      }
      if (ev.chord) {
        hasChord = true;
        prims.push({ t: "text", x: p.hx - 4, y: chordY, s: ev.chord, size: 14, anchor: "start", bold: true, role: "chord" });
      }
    }

    // casillas de 1.ª y 2.ª vez: un corchete sobre los compases consecutivos que comparten numero
    for (let k = 0; k < mInfos.length; ) {
      const v = sh.primary ? score.marks?.[mInfos[k].index]?.volta : undefined;
      if (!v) {
        k++;
        continue;
      }
      let j = k;
      while (j + 1 < mInfos.length && score.marks?.[mInfos[j + 1].index]?.volta === v) j++;
      const xa = mInfos[k].x0 + 3;
      const xb = mInfos[j].x1 - 3;
      const yb = hasChord ? Math.min(STAFF_TOP - 34, chordY - 26) : STAFF_TOP - 34;
      const contFromPrev = k === 0 && score.marks?.[mInfos[0].index - 1]?.volta === v;
      const contToNext = j === mInfos.length - 1 && score.marks?.[mInfos[j].index + 1]?.volta === v;
      prims.push({ t: "line", x1: xa, y1: yb, x2: xb, y2: yb, w: 1.2 });
      if (!contFromPrev) prims.push({ t: "line", x1: xa, y1: yb, x2: xa, y2: yb + 12, w: 1.2 });
      if (v === 1 && !contToNext) prims.push({ t: "line", x1: xb, y1: yb, x2: xb, y2: yb + 12, w: 1.2 });
      if (!contFromPrev) prims.push({ t: "text", x: xa + 5, y: yb + 11, s: `${v}.`, size: 11, anchor: "start", role: "bar" });
      k = j + 1;
    }

    systems.push({ y: HEADER_H + si * SYS_H, prims, measures: mInfos });
  });

  // ---- ligaduras (pueden cruzar compases y sistemas)
  const seq = score.measures.flat();
  for (let k = 0; k + 1 < seq.length; k++) {
    const a = seq[k];
    if (!a.tie) continue;
    const b = seq[k + 1];
    const ha = heads.get(a.id);
    const hb = heads.get(b.id);
    if (!ha || !hb) continue;
    const below = ha.up;
    const ya = ha.gy + (below ? 4.5 : -4.5);
    const xa = ha.hx + ha.headW / 2 + 1 + (ha.dots ? 8 : 0);
    const xb = hb.hx - hb.headW / 2 - 1;
    if (ha.si === hb.si) {
      if (xb - xa > 8) systems[ha.si].prims.push({ t: "path", d: tiePath(xa, xb, ya, below), ev: a.id });
    } else {
      const ea = sysEnd[ha.si] - 6;
      const sb = sysStart[hb.si] + 4;
      if (ea - xa > 8) systems[ha.si].prims.push({ t: "path", d: tiePath(xa, ea, ya, below), ev: a.id });
      if (xb - sb > 8) systems[hb.si].prims.push({ t: "path", d: tiePath(sb, xb, hb.gy + (below ? 4.5 : -4.5), below), ev: a.id });
    }
  }

  // ---- reguladores (crescendo / diminuendo), pueden cruzar sistemas
  const dynW = (id: number) => evPos.get(id)?.dynW ?? 0;
  for (let k = 0; k < seq.length; k++) {
    const a = seq[k];
    if (a.hp !== "cresc" && a.hp !== "dim") continue;
    let j = k + 1;
    while (j < seq.length && !seq[j].dyn && !seq[j].hp) j++;
    const A = evPos.get(a.id);
    const endEv = j < seq.length ? seq[j] : seq[seq.length - 1];
    const B = evPos.get(endEv.id);
    if (!A || !B) continue;
    const xa = A.hx + (a.dyn ? dynW(a.id) / 2 + 4 : -4);
    const xb = j < seq.length ? B.hx - (endEv.dyn ? dynW(endEv.id) / 2 + 4 : 4) : B.hx + 8;
    const segs: Array<{ si: number; x0: number; x1: number }> = [];
    for (let si = A.si; si <= B.si; si++) {
      segs.push({ si, x0: si === A.si ? xa : sysStart[si] + 2, x1: si === B.si ? xb : sysEnd[si] - 6 });
    }
    const total = segs.reduce((t, g) => t + Math.max(0, g.x1 - g.x0), 0);
    if (total < 10) continue;
    let acc = 0;
    for (const g of segs) {
      const len = Math.max(0, g.x1 - g.x0);
      if (len < 2) continue;
      const f0 = acc / total;
      const f1 = (acc + len) / total;
      acc += len;
      const h = (f: number) => 1 + 3.5 * (a.hp === "cresc" ? f : 1 - f);
      const y = sysDynY[g.si] - 4;
      const put = (x1: number, h1: number, x2: number, h2: number) => {
        systems[g.si].prims.push({ t: "line", x1, y1: y - h1, x2, y2: y - h2, w: 1.1 });
        systems[g.si].prims.push({ t: "line", x1, y1: y + h1, x2, y2: y + h2, w: 1.1 });
      };
      put(g.x0, h(f0), g.x1, h(f1));
    }
  }

  const header: Prim[] = [];
  if (score.title.trim()) {
    header.push({ t: "text", x: width / 2, y: 40, s: score.title.trim(), size: 26, anchor: "middle", bold: true, role: "title" });
  }
  header.push({ t: "glyph", g: "metNoteQuarterUp", x: MARGIN, y: 70, k: 0.55 });
  header.push({ t: "text", x: MARGIN + 14, y: 70, s: `= ${score.tempo}`, size: 15, anchor: "start", role: "tempo" });

  return { base, width, height: HEADER_H + systems.length * SYS_H + 10, header, systems, sysH: SYS_H, staves: 1 };
}

// ------------------------------------------------------------ interaccion

export interface Loc {
  system: number;
  /** Pentagrama (orden real) sobre el que esta el raton. */
  staff: number;
  measure: number;
  slot: number;
  pos: number;
  hitId: number | null;
  ghostX: number;
  ghostY: number;
}

export function locate(l: Layout, x: number, y: number): Loc | null {
  const si = l.systems.findIndex((s) => y >= s.y && y < s.y + l.sysH);
  if (si < 0) return null;
  const s = l.systems[si];
  const rel = y - s.y;
  // cada pentagrama se queda con la franja que empieza 45 unidades por encima de su primera linea
  const k = Math.max(0, Math.min(l.staves - 1, Math.floor((rel - (STAFF_TOP - 45)) / STAFF_STEP)));
  const ly = rel - k * STAFF_STEP;
  if (ly < STAFF_TOP - 45 || ly > STAFF_TOP + 40 + 95) return null;
  const ms = s.measures.filter((mm) => mm.staff === k);
  const m = ms.find((mm) => x < mm.x1) ?? ms[ms.length - 1];
  if (!m) return null;
  const pos = Math.min(POS_MAX, Math.max(POS_MIN, Math.round(l.base + (STAFF_TOP + 40 - ly) / 5)));
  let hitId: number | null = null;
  for (const e of m.events) {
    if (Math.abs(x - e.x) > 9) continue;
    if (e.rest ? ly >= STAFF_TOP && ly <= STAFF_TOP + 40 : Math.abs(ly - (e.y - m.dy)) <= 7) {
      hitId = e.id;
      break;
    }
  }
  let slot = 0;
  for (const e of m.events) if ((e.cx0 + e.cx1) / 2 < x) slot++;
  return {
    system: si,
    staff: k,
    measure: m.index,
    slot,
    pos,
    hitId,
    ghostX: m.slots[slot],
    ghostY: s.y + m.dy + posY(pos, l.base),
  };
}

/** Posicion absoluta (unidades de layout) de un evento, para desplazar la vista hasta el. */
export function eventPos(l: Layout, id: number): { x: number; y: number } | null {
  for (const s of l.systems)
    for (const m of s.measures)
      for (const e of m.events) if (e.id === id) return { x: e.x, y: s.y + e.y };
  return null;
}
