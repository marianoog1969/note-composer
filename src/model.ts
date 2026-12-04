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
  /** Matiz que empieza en este evento (se mantiene hasta el siguiente). */
  dyn?: Dyn;
  /** Reguladores: crescendo / diminuendo desde este evento hasta el siguiente matiz o "stop". */
  hp?: Hairpin;
  /** Articulacion de la nota. */
  art?: Art;
  /** Fermata (nota o silencio). */
  ferm?: boolean;
  /** Cifrado de acorde sobre el pentagrama (texto libre: Am7, C/G...). */
  chord?: string;
  /** Silaba de letra bajo la nota. */
  lyric?: string;
}

export type Dyn = "pp" | "p" | "mp" | "mf" | "f" | "ff";
export const DYNS: Dyn[] = ["pp", "p", "mp", "mf", "f", "ff"];
/** Fuerza de reproduccion (0..1) de cada matiz. */
export const DYN_LEVEL: Record<Dyn, number> = { pp: 0.3, p: 0.45, mp: 0.6, mf: 0.75, f: 0.9, ff: 1 };
export const DEFAULT_LEVEL = DYN_LEVEL.mf;
export type Hairpin = "cresc" | "dim" | "stop";
export type Art = "stac" | "acc" | "ten";
export const ARTS: Art[] = ["stac", "acc", "ten"];

export type Clef = "g" | "f" | "c3" | "c4";
export const CLEF_IDS: Clef[] = ["g", "f", "c3", "c4"];
/** `base`: posicion diatonica de la linea inferior; `anchor`: la de la linea donde se apoya el simbolo. */
export const CLEFS: Record<Clef, { base: number; anchor: number; glyph: "gClef" | "fClef" | "cClef"; sign: "G" | "F" | "C"; line: number }> = {
  g: { base: 30, anchor: 32, glyph: "gClef", sign: "G", line: 2 },
  f: { base: 18, anchor: 24, glyph: "fClef", sign: "F", line: 4 },
  c3: { base: 24, anchor: 28, glyph: "cClef", sign: "C", line: 3 },
  c4: { base: 22, anchor: 28, glyph: "cClef", sign: "C", line: 4 },
};
export const isClef = (v: unknown): v is Clef => CLEF_IDS.includes(v as Clef);
export const clefOf = (s: Pick<Score, "clef">): Clef => s.clef ?? "g";

/** Semitonos de transposicion del instrumento (sonido real = escrito + n). */
export const TRANSPOSITIONS = [0, -2, -3, -7, -9, -14, -12, 12, 3] as const;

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
  /** Clave (por defecto Sol). */
  clef?: Clef;
  /** Instrumento transpositor: semitonos entre lo escrito y lo que suena (por defecto 0). */
  transpose?: number;
  /** Otros pentagramas (el que se edita, el activo, es siempre `measures`). */
  others?: Ev[][][];
  /** Posicion del pentagrama activo en el orden real de la partitura (0 = el de arriba). */
  active?: number;
  /** Nombres de los pentagramas, en orden real. */
  staffNames?: string[];
}

// ---------------------------------------------------------------- pentagramas
// `measures` guarda el pentagrama que se edita; el resto va en `others`. Asi todas las
// funciones de edicion de un pentagrama funcionan sin cambios; las que afectan a la
// estructura (insertar/borrar compases, cambio de compas...) tocan tambien `others`.

export const staffCount = (s: Pick<Score, "others">) => 1 + (s.others?.length ?? 0);
export const activeOf = (s: Pick<Score, "others" | "active">) => Math.max(0, Math.min(s.active ?? 0, staffCount(s) - 1));

/** Todos los pentagramas en orden real (de arriba abajo). */
export function staffRows(s: Pick<Score, "measures" | "others" | "active">): Ev[][][] {
  const rows = (s.others ?? []).slice();
  rows.splice(activeOf(s), 0, s.measures);
  return rows;
}

function withRows(s: Score, rows: Ev[][][], active: number, names?: string[]): Score {
  const k = Math.max(0, Math.min(active, rows.length - 1));
  const out: Score = { ...s, measures: rows[k] };
  const rest = rows.filter((_, i) => i !== k);
  if (rest.length) {
    out.others = rest;
    if (k) out.active = k;
    else delete out.active;
  } else {
    delete out.others;
    delete out.active;
  }
  if (names !== undefined) {
    if (names.some((n) => n)) out.staffNames = names;
    else delete out.staffNames;
  }
  return out;
}

export const setActiveStaff = (s: Score, k: number): Score => (staffCount(s) < 2 || k === activeOf(s) ? s : withRows(s, staffRows(s), k));

export const MAX_STAVES = 6;

/** Anade un pentagrama vacio al final y lo activa. */
export function addStaff(s: Score): Score {
  if (staffCount(s) >= MAX_STAVES) return s;
  const rows = staffRows(s);
  const names = rows.map((_, i) => s.staffNames?.[i] ?? "");
  rows.push(s.measures.map(() => []));
  names.push("");
  return withRows(s, rows, rows.length - 1, names);
}

/** Elimina el pentagrama `k` (siempre queda al menos uno). */
export function removeStaff(s: Score, k: number): Score {
  if (staffCount(s) < 2) return s;
  const rows = staffRows(s);
  const names = rows.map((_, i) => s.staffNames?.[i] ?? "");
  const wasActive = k === activeOf(s);
  rows.splice(k, 1);
  names.splice(k, 1);
  const act = wasActive ? Math.min(k, rows.length - 1) : activeOf(s) > k ? activeOf(s) - 1 : activeOf(s);
  return withRows(s, rows, act, names);
}

export const staffName = (s: Pick<Score, "staffNames">, k: number) => s.staffNames?.[k]?.trim() || "";

/** Aplica `fn` a cada pentagrama que no es el activo (para operaciones de estructura). */
const mapOthers = (s: Score, fn: (rows: Ev[][]) => Ev[][]): Ev[][][] | undefined => (s.others ? s.others.map(fn) : undefined);
function withOthers(s: Score, others: Ev[][][] | undefined): Score {
  const out = { ...s };
  if (others) out.others = others;
  return out;
}

export const MIN_MEASURES = 4;
export const POS_MIN = 14; // C2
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

/** Posiciones diatonicas de las alteraciones de la armadura en la clave dada. */
export function keySigPositions(fifths: number, clef: Clef = "g"): number[] {
  const sharps = [38, 35, 39, 36, 33, 37, 34]; // F5 C5 G5 D5 A4 E5 B4 (clave de Sol)
  const flats = [34, 37, 33, 36, 32, 35, 31]; // B4 E5 A4 D5 G4 C5 F4
  const g = fifths >= 0 ? sharps.slice(0, fifths) : flats.slice(0, -fifths);
  if (clef === "g") return g;
  const base = CLEFS[clef].base;
  // misma letra, en la octava que deje el signo a la misma altura sobre el pentagrama
  return g.map((pos) => {
    const target = base + (pos - 30);
    const step = ((pos % 7) + 7) % 7;
    for (const d of [0, -1, 1, -2, 2, -3, 3]) if ((((target + d) % 7) + 7) % 7 === step) return target + d;
    return target;
  });
}

/** Escribe una nota MIDI con la ortografia propia de una armadura. */
export function pitchFromMidi(midi: number, fifths: number): Pitch {
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  const ka = keyAlters(fifths);
  for (let st = 0; st < 7; st++) if ((SEMI[st] + ka[st] + 12) % 12 === pc) return fixOct(st, ka[st], midi);
  for (let st = 0; st < 7; st++) if (SEMI[st] === pc) return fixOct(st, 0, midi);
  void oct;
  const flat = fifths < 0;
  for (let st = 0; st < 7; st++) {
    const a = flat ? -1 : 1;
    if ((SEMI[st] + a + 12) % 12 === pc) return fixOct(st, a, midi);
  }
  return fixOct(0, 0, midi);
}
function fixOct(step: number, alter: -1 | 0 | 1, midi: number): Pitch {
  // octava tal que 12*(oct+1) + SEMI[step] + alter === midi
  const octave = Math.round((midi - SEMI[step] - alter) / 12) - 1;
  return { step, octave, alter };
}

/** Transpone toda la obra `semis` semitonos (cambia las notas escritas y la armadura). */
export function transposeScore(s: Score, semis: number): Score {
  if (!semis) return s;
  // armadura nueva: la mas cercana a 0 que contenga la tonica desplazada
  const k = ((semis * 7) % 12 + 12) % 12; // quintas en 0..11
  const cands = [k, k - 12];
  let fifths = cands.reduce((a, b) => (Math.abs(a + s.fifths) <= Math.abs(b + s.fifths) ? a : b)) + s.fifths;
  if (fifths > 7) fifths -= 12;
  if (fifths < -7) fifths += 12;
  const tr = (rows: Ev[][]) =>
    rows.map((m) => m.map((e) => (e.pitch ? { ...e, pitch: pitchFromMidi(midiOf(e.pitch) + semis, fifths) } : e)));
  return normalize(withOthers({ ...s, fifths, measures: tr(s.measures) }, mapOthers(s, tr)));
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
  // 0) las articulaciones solo van en notas (la fermata tambien en silencios)
  ms = ms.map((row) => (row.some((e) => e.art && !e.pitch) ? row.map((e) => (e.art && !e.pitch ? { ...e, art: undefined } : e)) : row));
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
  const oth = s.others?.map((r) => cleanup(r.map((m) => m.slice())));
  let last = -1;
  [ms, ...(oth ?? [])].forEach((rows) =>
    rows.forEach((m, i) => {
      if (m.length && i > last) last = i;
    }),
  );
  const need = Math.max(MIN_MEASURES, last + 2);
  const fit = (rows: Ev[][]) => {
    while (rows.length > need && rows[rows.length - 1].length === 0) rows.pop();
    while (rows.length < need) rows.push([]);
  };
  fit(ms);
  oth?.forEach(fit);
  const out: Score = { ...s, measures: ms };
  if (oth) out.others = oth;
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
  /** Fuerza (0..1) segun matices, reguladores y acentos. */
  vel: number;
  /** Fraccion de la duracion que suena (staccato < 1). */
  gate: number;
  /** Pentagrama (orden real) al que pertenece. */
  staff: number;
}

function flattenRows(rows: Ev[][], order?: number[]): FlatEv[] {
  const out: FlatEv[] = [];
  let t = 0;
  for (const mi of order ?? rows.map((_, i) => i)) {
    rows[mi].forEach((ev, i) => {
      out.push({ ev, m: mi, i, start: t, tiedFromPrev: false, chain: evTicks(ev), vel: DEFAULT_LEVEL, gate: 1, staff: 0 });
      t += evTicks(ev);
    });
  }
  const joins = (a: Ev, b: Ev | undefined) => !!(a.tie && a.pitch && b && b.pitch && samePitch(a.pitch, b.pitch));
  for (let k = out.length - 1; k >= 0; k--) {
    if (k + 1 < out.length && joins(out[k].ev, out[k + 1].ev)) out[k].chain += out[k + 1].chain;
    if (k > 0 && joins(out[k - 1].ev, out[k].ev)) out[k].tiedFromPrev = true;
  }
  // matices y reguladores
  let level = DEFAULT_LEVEL;
  for (let i = 0; i < out.length; i++) {
    const ev = out[i].ev;
    if (ev.dyn) level = DYN_LEVEL[ev.dyn];
    if (ev.hp === "cresc" || ev.hp === "dim") {
      let j = i + 1;
      while (j < out.length && !out[j].ev.dyn && !out[j].ev.hp) j++;
      const end = j < out.length ? out[j] : null;
      const target = end?.ev.dyn
        ? DYN_LEVEL[end.ev.dyn]
        : ev.hp === "cresc"
          ? Math.min(1, level + 0.25)
          : Math.max(0.2, level - 0.25);
      const t0 = out[i].start;
      const t1 = end ? end.start : out[out.length - 1].start + evTicks(out[out.length - 1].ev);
      for (let k = i; k < (end ? j : out.length); k++) {
        const f = t1 > t0 ? (out[k].start - t0) / (t1 - t0) : 1;
        out[k].vel = level + (target - level) * f;
      }
      level = target;
      i = (end ? j : out.length) - 1;
      // el evento final conserva su propio matiz (se trata en la siguiente vuelta)
      continue;
    }
    out[i].vel = level;
  }
  for (const f of out) {
    if (f.ev.art === "acc") f.vel = Math.min(1, f.vel * 1.25);
    if (f.ev.art === "stac") f.gate = 0.5;
  }
  return out;
}

/**
 * Eventos en orden de tiempo. `sel` = pentagramas (orden real) que se incluyen; si se
 * omite, solo el activo. Los pentagramas elegidos se mezclan sobre el mismo eje de tiempo.
 */
export function flatten(s: Score, order?: number[], sel?: number[]): FlatEv[] {
  const rows = staffRows(s);
  const ks = (sel ?? [activeOf(s)]).filter((k, i, a) => k >= 0 && k < rows.length && a.indexOf(k) === i).sort((a, b) => a - b);
  const parts = ks.map((k) => flattenRows(rows[k], order).map((f) => ({ ...f, staff: k })));
  if (parts.length === 1) return parts[0];
  return parts.flat().sort((a, b) => a.start - b.start || a.staff - b.staff);
}

/** Lo que suena, siguiendo las repeticiones. `sel` = pentagramas que suenan (por defecto, todos). */
export const flattenPlay = (s: Score, sel?: number[]) => flatten(s, playOrder(s), sel ?? staffRows(s).map((_, i) => i));

/** Pentagramas con contenido sonoro entre los elegidos. */
export const allStaves = (s: Score) => staffRows(s).map((_, i) => i);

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
  const reflowRows = (rows: Ev[][]): Ev[][] => {
  // unidades indivisibles: un evento suelto o un tresillo completo
  const raw = rows.flat();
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
  return ms;
  };
  const out = { ...s, beats, beatType, measures: reflowRows(s.measures), pickup: pk || undefined };
  return normalize(withOthers(out, mapOthers(s, reflowRows)));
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
  // los demas pentagramas reciben compases vacios en el mismo sitio
  const others = mapOthers(s, (r) => {
    const x = r.map((m) => m.slice());
    x.splice(pos, 0, ...rows.map((): Ev[] => []));
    return x;
  });
  const marks = shiftMarks(s.marks, pos, rows.length);
  clip.marks.forEach((mk, i) => {
    if (mk.repStart || mk.repEnd || mk.volta) marks[pos + i] = { ...mk };
    else delete marks[pos + i];
  });
  return { ok: true, score: normalize(withOthers({ ...s, measures: ms, marks }, others)), at: pos, n: rows.length };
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
  const others = mapOthers(s, (r) => {
    const x = r.map((m) => m.slice());
    x.splice(lo, n);
    return x;
  });
  const marks: Record<number, Mark> = {};
  for (const [k, v] of Object.entries(s.marks ?? {})) {
    const i = Number(k);
    if (i < lo) marks[i] = v;
    else if (i > hi) marks[i - n] = v;
  }
  return normalize(withOthers({ ...s, measures: ms, marks, pickup: lo === 0 ? undefined : s.pickup }, others));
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
  const parseRows = (rawRows: any): Ev[][] =>
    Array.isArray(rawRows)
    ? rawRows.map((m: any) =>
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
              ...(DYNS.includes(e.dyn) ? { dyn: e.dyn } : {}),
              ...(e.hp === "cresc" || e.hp === "dim" || e.hp === "stop" ? { hp: e.hp } : {}),
              ...(ARTS.includes(e.art) && e.pitch ? { art: e.art } : {}),
              ...(e.ferm ? { ferm: true } : {}),
              ...(typeof e.chord === "string" && e.chord.trim() ? { chord: e.chord.trim().slice(0, 24) } : {}),
              ...(typeof e.lyric === "string" && e.lyric.trim() ? { lyric: e.lyric.trim().slice(0, 32) } : {}),
            };
          }),
      )
    : base.measures;
  const ms: Ev[][] = parseRows(raw?.measures);
  const oth: Ev[][][] = Array.isArray(raw?.others) ? raw.others.slice(0, MAX_STAVES - 1).map(parseRows) : [];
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
    ...(oth.length
      ? {
          others: oth,
          ...(Number.isInteger(raw?.active) && raw.active > 0 ? { active: Math.min(raw.active, oth.length) } : {}),
          ...(Array.isArray(raw?.staffNames) ? { staffNames: raw.staffNames.slice(0, MAX_STAVES).map((n: unknown) => (typeof n === "string" ? n.slice(0, 24) : "")) } : {}),
        }
      : {}),
    ...(isClef(raw?.clef) && raw.clef !== "g" ? { clef: raw.clef as Clef } : {}),
    ...(Number.isInteger(raw?.transpose) && raw.transpose !== 0 && Math.abs(raw.transpose) <= 24 ? { transpose: raw.transpose as number } : {}),
  });
}

/** Lista plana para el exportador MIDI de Rust: ticks + nota (null = silencio). */
export function toMidiPayload(s: Score, sel?: number[]) {
  const ks = (sel ?? allStaves(s)).filter((k, i, a) => k >= 0 && k < staffCount(s) && a.indexOf(k) === i).sort((a, b) => a - b);
  // una pista por pentagrama; las notas ligadas se funden en una sola
  const tracks = ks.map((k) =>
    flatten(s, playOrder(s), [k])
      .filter((f) => !f.tiedFromPrev)
      .map((f) => ({
        midi: f.ev.pitch ? midiOf(f.ev.pitch) + (s.transpose ?? 0) : null,
        ticks: f.chain,
        vel: Math.round(30 + f.vel * 80),
      })),
  );
  return {
    title: s.title,
    tempo: s.tempo,
    beats: s.beats,
    beat_type: s.beatType,
    events: tracks[0] ?? [],
    extra_tracks: tracks.slice(1),
  };
}
