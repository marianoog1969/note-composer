// Modelo de datos de Note Composer: una sola voz, compases explicitos.

export type Dur = "w" | "h" | "q" | "e" | "s";
export type NameStyle = "es" | "en";

export const DURS: Dur[] = ["w", "h", "q", "e", "s"];
export const DUR_TICKS: Record<Dur, number> = { w: 1920, h: 960, q: 480, e: 240, s: 120 };
export const PPQ = 480;

export interface Pitch {
  step: number; // 0=C 1=D 2=E 3=F 4=G 5=A 6=B
  octave: number; // 4 = octava central (C4 = Do central)
  alter: -1 | 0 | 1;
}

export interface Ev {
  id: number;
  dur: Dur;
  dots: 0 | 1;
  pitch: Pitch | null; // null = silencio
  /** Ligada a la nota siguiente (solo si la siguiente es una nota igual). */
  tie?: boolean;
  /** Identificador del tresillo (3 eventos seguidos del mismo compas con el mismo valor). */
  tup?: number;
}

/** Marcas de un compas: repeticiones y casillas (1.ª / 2.ª vez). */
export interface Mark {
  repStart?: boolean; // barra de repeticion al inicio del compas
  repEnd?: boolean; // barra de repeticion al final del compas
  volta?: 1 | 2; // el compas pertenece a la casilla 1 o 2
}

export interface Score {
  title: string;
  tempo: number; // negras por minuto
  beats: number;
  beatType: 2 | 4 | 8;
  fifths: number; // armadura: -7..7
  measures: Ev[][];
  /** Anacrusa: duracion (ticks) del primer compas, menor que un compas completo. */
  pickup?: number;
  /** Marcas por indice de compas. */
  marks?: Record<number, Mark>;
}

export const MIN_MEASURES = 4;
export const POS_MIN = 21; // C3
export const POS_MAX = 49; // C7

let idCounter = 1;
export const newId = () => idCounter++;

/** Duracion en ticks (un tresillo dura 2/3 del valor escrito). */
export const evTicks = (e: Pick<Ev, "dur" | "dots" | "tup">) => {
  const base = e.dots ? (DUR_TICKS[e.dur] * 3) / 2 : DUR_TICKS[e.dur];
  return e.tup ? (base * 2) / 3 : base;
};

export const capacity = (s: Pick<Score, "beats" | "beatType">) => (s.beats * 1920) / s.beatType;

/** Capacidad del compas `mi` (el primero puede ser una anacrusa). */
export const capOf = (s: Pick<Score, "beats" | "beatType" | "pickup">, mi: number) =>
  mi === 0 && s.pickup ? s.pickup : capacity(s);

export const measureTicks = (m: Ev[]) => m.reduce((a, e) => a + evTicks(e), 0);

export const posOf = (p: Pitch) => p.octave * 7 + p.step;
export const pitchFromPos = (pos: number, alter: -1 | 0 | 1): Pitch => ({
  step: ((pos % 7) + 7) % 7,
  octave: Math.floor(pos / 7),
  alter,
});
export const samePitch = (a: Pitch, b: Pitch) => a.step === b.step && a.octave === b.octave && a.alter === b.alter;

const SEMI = [0, 2, 4, 5, 7, 9, 11];
export const midiOf = (p: Pitch) => 12 * (p.octave + 1) + SEMI[p.step] + p.alter;

const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

/** Alteracion que la armadura impone a cada nota (indice 0..6 = Do..Si). */
export function keyAlters(fifths: number): Array<-1 | 0 | 1> {
  const a: Array<-1 | 0 | 1> = [0, 0, 0, 0, 0, 0, 0];
  if (fifths > 0) for (let i = 0; i < fifths; i++) a[SHARP_ORDER[i]] = 1;
  if (fifths < 0) for (let i = 0; i < -fifths; i++) a[FLAT_ORDER[i]] = -1;
  return a;
}

/** Posiciones diatonicas (clave de Sol) de las alteraciones de la armadura. */
export function keySigPositions(fifths: number): number[] {
  const sharps = [38, 35, 39, 36, 33, 37, 34]; // F5 C5 G5 D5 A4 E5 B4
  const flats = [34, 37, 33, 36, 32, 35, 31]; // B4 E5 A4 D5 G4 C5 F4
  return fifths >= 0 ? sharps.slice(0, fifths) : flats.slice(0, -fifths);
}

const NAMES: Record<NameStyle, string[]> = {
  es: ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"],
  en: ["C", "D", "E", "F", "G", "A", "B"],
};
export function noteName(p: Pitch, style: NameStyle) {
  return NAMES[style][p.step] + (p.alter === 1 ? "#" : p.alter === -1 ? "b" : "");
}
export const noteNameOct = (p: Pitch, style: NameStyle) => noteName(p, style) + p.octave;

// ---------------------------------------------------------------- partitura

export function emptyScore(): Score {
  return {
    title: "",
    tempo: 100,
    beats: 4,
    beatType: 4,
    fifths: 0,
    measures: Array.from({ length: MIN_MEASURES }, () => []),
  };
}

/** Quita ligaduras y tresillos que ya no son validos (tras cualquier edicion). */
function cleanup(ms: Ev[][]): Ev[][] {
  // 1) tresillos: tres eventos seguidos, mismo identificador y mismo valor
  let out = ms.map((row) => {
    let r = row;
    for (let i = 0; i < r.length; ) {
      const e = r[i];
      if (!e.tup) {
        i++;
        continue;
      }
      const ok =
        i + 2 < r.length &&
        r[i + 1].tup === e.tup &&
        r[i + 2].tup === e.tup &&
        r[i + 1].dur === e.dur &&
        r[i + 2].dur === e.dur &&
        (i + 3 >= r.length || r[i + 3].tup !== e.tup) &&
        !e.dots &&
        !r[i + 1].dots &&
        !r[i + 2].dots;
      if (ok) {
        i += 3;
      } else {
        if (r === row) r = row.slice();
        r[i] = { ...e, tup: undefined };
        i++;
      }
    }
    return r;
  });
  // 2) ligaduras: solo entre dos notas consecutivas con la misma altura
  const flat = out.flat();
  const bad = new Set<number>();
  flat.forEach((e, i) => {
    if (!e.tie) return;
    const n = flat[i + 1];
    if (!(e.pitch && n && n.pitch && samePitch(e.pitch, n.pitch))) bad.add(e.id);
  });
  if (bad.size) out = out.map((row) => row.map((e) => (bad.has(e.id) ? { ...e, tie: false } : e)));
  return out;
}

/** Deja al menos MIN_MEASURES compases y exactamente un compas vacio tras el contenido. */
export function normalize(s: Score): Score {
  const ms = cleanup(s.measures.map((m) => m.slice()));
  let last = -1;
  ms.forEach((m, i) => {
    if (m.length) last = i;
  });
  const need = Math.max(MIN_MEASURES, last + 2);
  while (ms.length > need && ms[ms.length - 1].length === 0) ms.pop();
  while (ms.length < need) ms.push([]);
  const out: Score = { ...s, measures: ms };
  const cap = capacity(s);
  if (!(s.pickup && s.pickup > 0 && s.pickup < cap && s.pickup % 120 === 0)) delete out.pickup;
  const marks: Record<number, Mark> = {};
  for (const [k, v] of Object.entries(s.marks ?? {})) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i >= ms.length) continue;
    const mk: Mark = {};
    if (v?.repStart) mk.repStart = true;
    if (v?.repEnd) mk.repEnd = true;
    if (v?.volta === 1 || v?.volta === 2) mk.volta = v.volta;
    if (mk.repStart || mk.repEnd || mk.volta) marks[i] = mk;
  }
  if (Object.keys(marks).length) out.marks = marks;
  else delete out.marks;
  return out;
}

export const markOf = (s: Pick<Score, "marks">, m: number): Mark => s.marks?.[m] ?? {};

/** Orden de ejecucion de los compases, con repeticiones y casillas expandidas. */
export function playOrder(s: Pick<Score, "measures" | "marks">): number[] {
  const n = s.measures.length;
  const order: number[] = [];
  let i = 0;
  let start = 0;
  let pass = 0;
  let resume = false;
  let guard = 0;
  while (i < n && guard++ < 10000) {
    const mk = markOf(s, i);
    if (mk.repStart && !resume) {
      start = i;
      pass = 0;
    }
    resume = false;
    if (mk.volta === 1 && pass >= 1) {
      while (i < n && markOf(s, i).volta === 1) i++; // en la repeticion se salta la 1.ª casilla
      continue;
    }
    order.push(i);
    if (mk.repEnd) {
      if (pass === 0) {
        pass = 1;
        i = start;
        resume = true;
        continue;
      }
      pass = 0;
      start = i + 1;
    }
    i++;
  }
  return order;
}

export function findEvent(s: Score, id: number | null): { m: number; i: number } | null {
  if (id == null) return null;
  for (let m = 0; m < s.measures.length; m++) {
    const i = s.measures[m].findIndex((e) => e.id === id);
    if (i >= 0) return { m, i };
  }
  return null;
}

export interface FlatEv {
  ev: Ev;
  m: number;
  i: number;
  start: number; // ticks desde el inicio
  /** Esta nota es la continuacion de una ligadura (no vuelve a sonar). */
  tiedFromPrev: boolean;
  /** Ticks que suena desde este evento hasta el final de su cadena de ligaduras. */
  chain: number;
}

export function flatten(s: Score, order?: number[]): FlatEv[] {
  const out: FlatEv[] = [];
  let t = 0;
  for (const mi of order ?? s.measures.map((_, i) => i)) {
    s.measures[mi].forEach((ev, i) => {
      out.push({ ev, m: mi, i, start: t, tiedFromPrev: false, chain: evTicks(ev) });
      t += evTicks(ev);
    });
  }
  const joins = (a: Ev, b: Ev | undefined) => !!(a.tie && a.pitch && b && b.pitch && samePitch(a.pitch, b.pitch));
  for (let k = out.length - 1; k >= 0; k--) {
    if (k + 1 < out.length && joins(out[k].ev, out[k + 1].ev)) out[k].chain += out[k + 1].chain;
    if (k > 0 && joins(out[k - 1].ev, out[k].ev)) out[k].tiedFromPrev = true;
  }
  return out;
}

/** Lo que suena: igual que `flatten` pero siguiendo las repeticiones. */
export const flattenPlay = (s: Score) => flatten(s, playOrder(s));

export type EditResult = { ok: true; score: Score } | { ok: false; left: number; why?: "tuplet" };

export function insertEvents(s: Score, m: number, slot: number, evs: Ev[]): EditResult {
  const row = s.measures[m];
  const prev = row[slot - 1];
  const next = row[slot];
  if (prev?.tup && next?.tup === prev.tup) return { ok: false, left: 0, why: "tuplet" };
  const left = capOf(s, m) - measureTicks(row);
  const need = evs.reduce((a, e) => a + evTicks(e), 0);
  if (need > left) return { ok: false, left };
  const ms = s.measures.map((x) => x.slice());
  ms[m].splice(slot, 0, ...evs);
  return { ok: true, score: normalize({ ...s, measures: ms }) };
}

export const insertEvent = (s: Score, m: number, slot: number, ev: Ev) => insertEvents(s, m, slot, [ev]);

/** Sustituye el evento `id` por el resultado de `fn`, comprobando que cabe en el compas. */
export function updateEvent(s: Score, id: number, fn: (e: Ev) => Ev): EditResult {
  const f = findEvent(s, id);
  if (!f) return { ok: false, left: 0 };
  const row = s.measures[f.m];
  const old = row[f.i];
  let next = fn(old);
  if (next.tup) next = { ...next, dots: 0 };
  let newRow = row.slice();
  newRow[f.i] = next;
  let oldTicks = evTicks(old);
  if (old.tup && next.dur !== old.dur) {
    // cambiar el valor de un miembro cambia el de todo el tresillo
    oldTicks = row.filter((e) => e.tup === old.tup).reduce((a, e) => a + evTicks(e), 0);
    newRow = newRow.map((e) => (e.tup === old.tup ? { ...e, dur: next.dur, dots: 0 } : e));
  }
  const left = capOf(s, f.m) - (measureTicks(row) - oldTicks);
  if (measureTicks(newRow) > capOf(s, f.m)) return { ok: false, left };
  const ms = s.measures.map((x) => x.slice());
  ms[f.m] = newRow;
  return { ok: true, score: normalize({ ...s, measures: ms }) };
}

/** Elimina un evento; si pertenece a un tresillo, elimina el tresillo entero. */
export function removeEvent(s: Score, id: number): Score {
  const f = findEvent(s, id);
  if (!f) return s;
  const ms = s.measures.map((x) => x.slice());
  const tup = ms[f.m][f.i].tup;
  ms[f.m] = tup ? ms[f.m].filter((e) => e.tup !== tup) : ms[f.m].filter((e) => e.id !== id);
  return normalize({ ...s, measures: ms });
}

/** Convierte un tresillo en notas normales (ocupan mas: se comprueba que cabe). */
export function removeTuplet(s: Score, id: number): EditResult {
  const f = findEvent(s, id);
  if (!f) return { ok: false, left: 0 };
  const row = s.measures[f.m];
  const tup = row[f.i].tup;
  if (!tup) return { ok: false, left: 0 };
  const newRow = row.map((e) => (e.tup === tup ? { ...e, tup: undefined } : e));
  const oldTicks = row.filter((e) => e.tup === tup).reduce((a, e) => a + evTicks(e), 0);
  if (measureTicks(newRow) > capOf(s, f.m)) return { ok: false, left: capOf(s, f.m) - (measureTicks(row) - oldTicks) };
  const ms = s.measures.map((x) => x.slice());
  ms[f.m] = newRow;
  return { ok: true, score: normalize({ ...s, measures: ms }) };
}

/** Activa o quita la ligadura con la nota siguiente. Devuelve null si no es posible. */
export function toggleTie(s: Score, id: number): Score | null {
  const flat = flatten(s);
  const k = flat.findIndex((f) => f.ev.id === id);
  if (k < 0) return null;
  const a = flat[k].ev;
  const b = flat[k + 1]?.ev;
  if (!a.tie && !(a.pitch && b && b.pitch && samePitch(a.pitch, b.pitch))) return null;
  const ms = s.measures.map((row) => row.map((e) => (e.id === id ? { ...e, tie: !a.tie } : e)));
  return normalize({ ...s, measures: ms });
}

/** Punto de insercion "al final": primer hueco tras la ultima nota escrita. */
export function endCursor(s: Score): { m: number; slot: number } {
  let last = -1;
  s.measures.forEach((m, i) => {
    if (m.length) last = i;
  });
  if (last < 0) return { m: 0, slot: 0 };
  const full = measureTicks(s.measures[last]) >= capOf(s, last);
  return full ? { m: last + 1, slot: 0 } : { m: last, slot: s.measures[last].length };
}

/** Recoloca todos los eventos con un nuevo compas (cambio de compas). */
export function reflow(s: Score, beats: number, beatType: 2 | 4 | 8, pickup: number | undefined = s.pickup): Score {
  const cap = (beats * 1920) / beatType;
  const pk = pickup && pickup > 0 && pickup < cap ? pickup : 0;
  // unidades indivisibles: un evento suelto o un tresillo completo
  const raw = s.measures.flat();
  const units: Ev[][] = [];
  for (let i = 0; i < raw.length; ) {
    const e = raw[i];
    if (e.tup && raw[i + 1]?.tup === e.tup && raw[i + 2]?.tup === e.tup) {
      units.push([e, raw[i + 1], raw[i + 2]]);
      i += 3;
    } else {
      units.push([e.tup ? { ...e, tup: undefined } : e]);
      i++;
    }
  }
  const fit = (e: Ev): Ev => {
    let ev = { ...e };
    if (evTicks(ev) > cap) ev = { ...ev, dots: 0 };
    let k = DURS.indexOf(ev.dur);
    while (evTicks(ev) > cap && k < DURS.length - 1) {
      k++;
      ev = { ...ev, dur: DURS[k] };
    }
    return ev;
  };
  const placed: Ev[][] = [];
  for (const u of units) {
    if (u.length === 3 && u.reduce((a, e) => a + evTicks(e), 0) > cap) {
      u.forEach((e) => placed.push([fit({ ...e, tup: undefined })]));
    } else if (u.length === 1) {
      placed.push([fit(u[0])]);
    } else {
      placed.push(u);
    }
  }
  const ms: Ev[][] = [[]];
  let t = 0;
  for (const u of placed) {
    const d = u.reduce((a, e) => a + evTicks(e), 0);
    if (t + d > (ms.length === 1 && pk ? pk : cap)) {
      ms.push([]);
      t = 0;
    }
    ms[ms.length - 1].push(...u);
    t += d;
  }
  const out = { ...s, beats, beatType, measures: ms, pickup: pk || undefined };
  return normalize(out);
}

// ---------------------------------------------------------------- operaciones con compases

/** Contenido copiado: compases completos (con sus marcas) y el compas en que se copiaron. */
export interface Clip {
  beats: number;
  beatType: 2 | 4 | 8;
  measures: Ev[][];
  marks: Mark[];
}

export function copyMeasures(s: Score, a: number, b: number): Clip {
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(s.measures.length - 1, Math.max(a, b));
  const measures: Ev[][] = [];
  const marks: Mark[] = [];
  for (let i = lo; i <= hi; i++) {
    measures.push(s.measures[i].map((e) => ({ ...e })));
    marks.push({ ...markOf(s, i) });
  }
  return { beats: s.beats, beatType: s.beatType, measures, marks };
}

/** Desplaza las marcas de los compases con indice >= from. */
function shiftMarks(marks: Record<number, Mark> | undefined, from: number, delta: number): Record<number, Mark> {
  const out: Record<number, Mark> = {};
  for (const [k, v] of Object.entries(marks ?? {})) {
    const i = Number(k);
    out[i >= from ? i + delta : i] = v;
  }
  return out;
}

export type MeasureOp = { ok: true; score: Score; at: number; n: number } | { ok: false; why: "meter" | "fit" };

/** Inserta compases nuevos en la posicion `at` (nunca antes de la anacrusa). */
export function pasteMeasures(s: Score, at: number, clip: Clip): MeasureOp {
  if (clip.beats !== s.beats || clip.beatType !== s.beatType) return { ok: false, why: "meter" };
  const pos = Math.max(s.pickup ? 1 : 0, Math.min(at, s.measures.length));
  if (clip.measures.some((m) => measureTicks(m) > capacity(s))) return { ok: false, why: "fit" };
  const gids = new Map<number, number>();
  const rows = clip.measures.map((m) =>
    m.map((e): Ev => {
      const ev: Ev = { ...e, id: newId() };
      if (e.tup !== undefined) {
        if (!gids.has(e.tup)) gids.set(e.tup, newId());
        ev.tup = gids.get(e.tup);
      }
      return ev;
    }),
  );
  const ms = s.measures.map((x) => x.slice());
  ms.splice(pos, 0, ...rows);
  const marks = shiftMarks(s.marks, pos, rows.length);
  clip.marks.forEach((mk, i) => {
    if (mk.repStart || mk.repEnd || mk.volta) marks[pos + i] = { ...mk };
    else delete marks[pos + i];
  });
  return { ok: true, score: normalize({ ...s, measures: ms, marks }), at: pos, n: rows.length };
}

export const insertEmptyMeasures = (s: Score, at: number, n = 1): MeasureOp =>
  pasteMeasures(s, at, { beats: s.beats, beatType: s.beatType, measures: Array.from({ length: n }, () => []), marks: Array.from({ length: n }, () => ({})) });

/** Elimina compases (con sus marcas). Si se elimina el primero, la anacrusa desaparece. */
export function deleteMeasures(s: Score, a: number, b: number): Score {
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(s.measures.length - 1, Math.max(a, b));
  const n = hi - lo + 1;
  const ms = s.measures.map((x) => x.slice());
  ms.splice(lo, n);
  const marks: Record<number, Mark> = {};
  for (const [k, v] of Object.entries(s.marks ?? {})) {
    const i = Number(k);
    if (i < lo) marks[i] = v;
    else if (i > hi) marks[i - n] = v;
  }
  return normalize({ ...s, measures: ms, marks, pickup: lo === 0 ? undefined : s.pickup });
}

/** Vacia el contenido de los compases, conservando las marcas. */
export function clearMeasures(s: Score, a: number, b: number): Score {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return normalize({ ...s, measures: s.measures.map((m, i) => (i >= lo && i <= hi ? [] : m)) });
}

/** Activa o quita una marca: repStart en el primer compas, repEnd en el ultimo, volta en todos. */
export function toggleMark(s: Score, a: number, b: number, kind: "repStart" | "repEnd" | "volta1" | "volta2"): Score {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const marks: Record<number, Mark> = { ...(s.marks ?? {}) };
  const set = (i: number, patch: Mark) => {
    marks[i] = { ...(marks[i] ?? {}), ...patch };
  };
  if (kind === "repStart") set(lo, { repStart: !markOf(s, lo).repStart });
  else if (kind === "repEnd") set(hi, { repEnd: !markOf(s, hi).repEnd });
  else {
    const v = kind === "volta1" ? 1 : 2;
    let all = true;
    for (let i = lo; i <= hi; i++) if (markOf(s, i).volta !== v) all = false;
    for (let i = lo; i <= hi; i++) set(i, { volta: all ? undefined : v });
  }
  return normalize({ ...s, marks });
}

/** Reasigna ids (tras cargar un fichero) y valida la estructura. */
export function sanitize(raw: any): Score {
  const base = emptyScore();
  const dursOk = (d: any): d is Dur => DURS.includes(d);
  const bt = [2, 4, 8].includes(raw?.beatType) ? raw.beatType : 4;
  const beats = Math.min(12, Math.max(1, Math.round(Number(raw?.beats) || 4)));
  const gids = new Map<unknown, number>();
  const gid = (g: unknown) => {
    if (!gids.has(g)) gids.set(g, newId());
    return gids.get(g) as number;
  };
  const ms: Ev[][] = Array.isArray(raw?.measures)
    ? raw.measures.map((m: any) =>
        (Array.isArray(m) ? m : [])
          .filter((e: any) => e && dursOk(e.dur))
          .map((e: any): Ev => {
            const tup = e.tup != null ? gid(e.tup) : undefined;
            return {
              id: newId(),
              dur: e.dur,
              dots: e.dots && tup === undefined ? 1 : 0,
              pitch: e.pitch
                ? {
                    step: Math.min(6, Math.max(0, Math.round(e.pitch.step) || 0)),
                    octave: Math.min(7, Math.max(2, Math.round(e.pitch.octave) || 4)),
                    alter: e.pitch.alter === 1 ? 1 : e.pitch.alter === -1 ? -1 : 0,
                  }
                : null,
              ...(e.tie ? { tie: true } : {}),
              ...(tup !== undefined ? { tup } : {}),
            };
          }),
      )
    : base.measures;
  const marks: Record<number, Mark> = {};
  if (raw?.marks && typeof raw.marks === "object") {
    for (const [k, v] of Object.entries<any>(raw.marks)) {
      const i = Number(k);
      if (!Number.isInteger(i) || !v || typeof v !== "object") continue;
      marks[i] = { repStart: !!v.repStart, repEnd: !!v.repEnd, volta: v.volta === 1 || v.volta === 2 ? v.volta : undefined };
    }
  }
  const pk = Math.round(Number(raw?.pickup) || 0);
  return normalize({
    pickup: pk > 0 ? pk : undefined,
    marks,
    title: typeof raw?.title === "string" ? raw.title.slice(0, 120) : "",
    tempo: Math.min(300, Math.max(20, Math.round(Number(raw?.tempo) || 100))),
    beats,
    beatType: bt,
    fifths: Math.min(7, Math.max(-7, Math.round(Number(raw?.fifths) || 0))),
    measures: ms,
  });
}

/** Lista plana para el exportador MIDI de Rust: ticks + nota (null = silencio). */
export function toMidiPayload(s: Score) {
  return {
    title: s.title,
    tempo: s.tempo,
    beats: s.beats,
    beat_type: s.beatType,
    // las notas ligadas se funden en una sola
    events: flattenPlay(s)
      .filter((f) => !f.tiedFromPrev)
      .map((f) => ({ midi: f.ev.pitch ? midiOf(f.ev.pitch) : null, ticks: f.chain })),
  };
}
