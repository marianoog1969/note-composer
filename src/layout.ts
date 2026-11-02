// Motor de grabado: convierte una partitura en primitivas de dibujo.
// Lo usan por igual la vista en pantalla (SVG) y la exportacion a PDF.
// Unidades: 1 espacio de pauta (SP) = 10 unidades.

import { GLYPHS } from "./glyphs";
import {
  Dur,
  Ev,
  NameStyle,
  POS_MAX,
  POS_MIN,
  Score,
  evTicks,
  keyAlters,
  keySigPositions,
  noteName,
  posOf,
} from "./model";

export const SP = 10;
export const STAFF_TOP = 60; // y local de la linea superior del pentagrama
export const SYS_H = 190; // alto de cada sistema
export const MARGIN = 24;
export const HEADER_H = 78;

const PAD_L = 12;
const PAD_R = 12;
const EMPTY_W = 56;
const REP_PAD = 14; // espacio extra junto a una barra de repeticion
const ACC_W = 14;
const CLEF_W = 34;
const STEM_LEN = 35;
const BEAM_T = 5; // grosor de una barra
const BEAM_GAP = 7.5; // distancia entre barras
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
      role: "title" | "tempo" | "name" | "bar";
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
  width: number;
  height: number;
  header: Prim[];
  systems: SystemLayout[];
}
export interface LayoutOpts {
  width: number;
  showNames: boolean;
  nameStyle: NameStyle;
}

export const posY = (pos: number) => STAFF_TOP + 40 - (pos - 30) * 5;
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

export function layoutScore(score: Score, opt: LayoutOpts): Layout {
  const width = Math.max(520, opt.width);
  const avail = width - 2 * MARGIN;
  const cells = score.measures.map((m) => makeCells(m, score.fifths));
  const nat = cells.map((cs, mi) => ({
    flex: Math.max(
      cs.reduce((a, c) => a + c.w, 0),
      EMPTY_W,
    ),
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
    prims.push({ t: "glyph", g: "gClef", x: x0 + 6, y: posY(32) });
    let px = x0 + 6 + CLEF_W;
    const accName = score.fifths > 0 ? "accidentalSharp" : "accidentalFlat";
    keySigPositions(score.fifths).forEach((pos, i) => {
      prims.push({ t: "glyph", g: accName, x: px + i * 11, y: posY(pos) });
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
        if (c.ev.pitch) lowY = Math.max(lowY, posY(posOf(c.ev.pitch)) + 5);
      }
    }
    const nameY = Math.max(bottom + 48, lowY + 18);

    const mInfos: MeasureInfo[] = [];
    let mx0 = x0 + pre;
    for (const mi of idxs) {
      const cs = cells[mi];
      const flexAlloc = nat[mi].flex * scale;
      // numero de compas al inicio de cada sistema (salvo el primero), como en la edicion normal
      if (mi === idxs[0] && mi > 0) {
        prims.push({ t: "text", x: mx0 + 2, y: STAFF_TOP - 8, s: String(score.pickup ? mi : mi + 1), size: 10, anchor: "start", role: "bar" });
      }
      const events: EventInfo[] = [];
      const slots: number[] = [];

      // ---- 1) posiciones de cada evento
      const placed: Placed[] = [];
      const mk = score.marks?.[mi] ?? {};
      let x = mx0 + PAD_L + (mk.repStart ? REP_PAD : 0);
      // en la anacrusa los tiempos se cuentan desde el final del compas, como si faltara el principio
      let tick = mi === 0 && score.pickup ? (score.beats * 1920) / score.beatType - score.pickup : 0;
      for (const c of cs) {
        const cw = c.w * scale;
        const cx0 = x;
        const cx1 = x + cw;
        x = cx1;
        const accW = c.acc !== null ? ACC_W : 0;
        const hx = cx0 + accW + (cw - accW) / 2;
        const p: Placed = {
          c, cx0, cx1, hx, start: tick,
          pos: 0, gy: 0, headName: "", headW: 0, hl: 0,
          up: true, stemX: 0, attachY: 0, tipY: 0, beam: null,
        };
        tick += evTicks(c.ev);
        if (c.ev.pitch) {
          p.pos = posOf(c.ev.pitch);
          p.gy = posY(p.pos);
          p.headName = c.ev.dur === "w" ? "noteheadWhole" : c.ev.dur === "h" ? "noteheadHalf" : "noteheadBlack";
          p.headW = gw(p.headName);
          p.hl = hx - p.headW / 2;
          p.up = p.pos < 34;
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
        const far = ps.reduce((a, p) => (Math.abs(p.pos - 34) > Math.abs(a - 34) ? p.pos : a), ps[0].pos);
        const up = far < 34;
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
        if (pos <= 28) for (let q = 28; q >= pos; q -= 2) prims.push({ t: "line", x1: ledA, y1: posY(q), x2: ledB, y2: posY(q), w: 1.6, ev: ev.id });
        if (pos >= 40) for (let q = 40; q <= pos; q += 2) prims.push({ t: "line", x1: ledA, y1: posY(q), x2: ledB, y2: posY(q), w: 1.6, ev: ev.id });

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
      mInfos.push({ index: mi, x0: mx0, x1: mx1, events, slots });
      mx0 = mx1;
    }

    // casillas de 1.ª y 2.ª vez: un corchete sobre los compases consecutivos que comparten numero
    for (let k = 0; k < mInfos.length; ) {
      const v = score.marks?.[mInfos[k].index]?.volta;
      if (!v) {
        k++;
        continue;
      }
      let j = k;
      while (j + 1 < mInfos.length && score.marks?.[mInfos[j + 1].index]?.volta === v) j++;
      const xa = mInfos[k].x0 + 3;
      const xb = mInfos[j].x1 - 3;
      const yb = STAFF_TOP - 34;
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

  const header: Prim[] = [];
  if (score.title.trim()) {
    header.push({ t: "text", x: width / 2, y: 40, s: score.title.trim(), size: 26, anchor: "middle", bold: true, role: "title" });
  }
  header.push({ t: "glyph", g: "metNoteQuarterUp", x: MARGIN, y: 70, k: 0.55 });
  header.push({ t: "text", x: MARGIN + 14, y: 70, s: `= ${score.tempo}`, size: 15, anchor: "start", role: "tempo" });

  return { width, height: HEADER_H + systems.length * SYS_H + 10, header, systems };
}

// ------------------------------------------------------------ interaccion

export interface Loc {
  system: number;
  measure: number;
  slot: number;
  pos: number;
  hitId: number | null;
  ghostX: number;
  ghostY: number;
}

export function locate(l: Layout, x: number, y: number): Loc | null {
  const si = l.systems.findIndex((s) => y >= s.y && y < s.y + SYS_H);
  if (si < 0) return null;
  const s = l.systems[si];
  const ly = y - s.y;
  if (ly < STAFF_TOP - 45 || ly > STAFF_TOP + 40 + 95) return null;
  const m = s.measures.find((mm) => x < mm.x1) ?? s.measures[s.measures.length - 1];
  if (!m) return null;
  const pos = Math.min(POS_MAX, Math.max(POS_MIN, Math.round(30 + (STAFF_TOP + 40 - ly) / 5)));
  let hitId: number | null = null;
  for (const e of m.events) {
    if (Math.abs(x - e.x) > 9) continue;
    if (e.rest ? ly >= STAFF_TOP && ly <= STAFF_TOP + 40 : Math.abs(ly - e.y) <= 7) {
      hitId = e.id;
      break;
    }
  }
  let slot = 0;
  for (const e of m.events) if ((e.cx0 + e.cx1) / 2 < x) slot++;
  return {
    system: si,
    measure: m.index,
    slot,
    pos,
    hitId,
    ghostX: m.slots[slot],
    ghostY: s.y + posY(pos),
  };
}

/** Posicion absoluta (unidades de layout) de un evento, para desplazar la vista hasta el. */
export function eventPos(l: Layout, id: number): { x: number; y: number } | null {
  for (const s of l.systems)
    for (const m of s.measures)
      for (const e of m.events) if (e.id === id) return { x: e.x, y: s.y + e.y };
  return null;
}
