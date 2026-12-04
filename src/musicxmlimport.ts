// Importacion de MusicXML (partwise sin comprimir): cada parte (y cada pentagrama de una parte)
// pasa a ser un pentagrama de Note Composer. Cada pentagrama es de una sola voz: si hay
// varias voces se conserva la principal y los acordes se quedan con su nota mas aguda.

import {
  Art,
  Clef,
  DURS,
  DUR_TICKS,
  DYNS,
  Dur,
  Dyn,
  Ev,
  MAX_STAVES,
  Mark,
  Score,
  emptyScore,
  evTicks,
  newId,
  normalize,
} from "./model";

interface XNode {
  name: string;
  attrs: Record<string, string>;
  kids: XNode[];
  text: string;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const dec = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m),
  );

/** Lector XML minimo (suficiente para MusicXML bien formado). */
export function parseXml(src: string): XNode {
  const root: XNode = { name: "#root", attrs: {}, kids: [], text: "" };
  const stack: XNode[] = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (stack.length > 1) stack.pop();
    } else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = dec(a[2] ?? a[3] ?? "");
      const n: XNode = { name: m[3], attrs, kids: [], text: "" };
      top.kids.push(n);
      if (!m[5]) stack.push(n);
    } else if (m[6] !== undefined) top.text += dec(m[6]);
  }
  return root;
}

const kid = (n: XNode | undefined, name: string) => n?.kids.find((k) => k.name === name);
const kids = (n: XNode | undefined, name: string) => (n ? n.kids.filter((k) => k.name === name) : []);
const txt = (n: XNode | undefined, name: string) => kid(n, name)?.text.trim() ?? "";
const num = (n: XNode | undefined, name: string, d = 0) => {
  const v = parseFloat(txt(n, name));
  return Number.isFinite(v) ? v : d;
};

const STEP: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const TYPE_DUR: Record<string, Dur> = { whole: "w", half: "h", quarter: "q", eighth: "e", "16th": "s" };
/** Duraciones representables (ticks) con su valor y puntillo, de mayor a menor. */
const SIZES: Array<{ t: number; dur: Dur; dots: 0 | 1 }> = DURS.flatMap((d) => [
  { t: DUR_TICKS[d] * 1.5, dur: d, dots: 1 as const },
  { t: DUR_TICKS[d], dur: d, dots: 0 as const },
])
  .filter((x) => x.t >= 120 && x.t <= 2880 && !(x.dur === "w" && x.dots))
  .sort((a, b) => b.t - a.t);

const KIND: Record<string, string> = {
  major: "",
  minor: "m",
  augmented: "aug",
  diminished: "dim",
  dominant: "7",
  "major-seventh": "maj7",
  "minor-seventh": "m7",
  "diminished-seventh": "dim7",
  "half-diminished": "m7b5",
  "major-sixth": "6",
  "minor-sixth": "m6",
  "suspended-fourth": "sus4",
  "suspended-second": "sus2",
  "dominant-ninth": "9",
};

interface RawNote {
  start: number; // en ticks desde el inicio del compas
  ticks: number;
  rest: boolean;
  midi: number;
  pitch: Ev["pitch"];
  tie: boolean;
  tupType: Dur | null; // si lleva modificacion de tiempo 3:2, su valor escrito
  extra: Partial<Pick<Ev, "dyn" | "hp" | "art" | "ferm" | "chord" | "lyric">>;
  wholeRest: boolean;
}

export interface ImportResult {
  score: Score;
  warnings: string[];
}

export function importMusicXml(src: string): ImportResult {
  const doc = parseXml(src);
  const root = kid(doc, "score-partwise");
  if (!root) throw new Error(kid(doc, "score-timewise") ? "MusicXML «timewise» no soportado" : "No es un archivo MusicXML");
  const warnings: string[] = [];
  const warn = (w: string) => {
    if (!warnings.includes(w)) warnings.push(w);
  };

  const names = new Map<string, string>();
  for (const sp of kids(kid(root, "part-list"), "score-part")) names.set(sp.attrs.id, txt(sp, "part-name"));
  const parts = kids(root, "part");
  if (!parts.length) throw new Error("El archivo no contiene partes");

  const score = emptyScore();
  score.title = (txt(kid(root, "work"), "work-title") || txt(root, "movement-title")).slice(0, 120);
  let meterSet = false;
  let fifthsSet = false;
  let clefSet = false;
  let tempoSet = false;
  const marks: Record<number, Mark> = {};
  const rowsOut: Ev[][][] = [];
  const rowNames: string[] = [];
  let pickup: number | undefined;
  let capNow = 1920;

  parts.forEach((part, pi) => {
    let divisions = 1;
    let nStaves = 1;
    let beats = 4;
    let beatType = 4;
    const ms = kids(part, "measure");
    // por pentagrama y voz: notas de cada compas
    const bag: Array<Map<number, Map<string, RawNote[]>>> = []; // staff -> measure -> voice -> notas
    const voiceCount: Array<Map<string, number>> = [];
    const measureLen: number[] = [];
    let voltaOpen: 1 | 2 | undefined;
    const pendDyn: Record<number, Partial<RawNote["extra"]>> = {};
    let pendChord = "";

    ms.forEach((m, mi) => {
      let cursor = 0;
      let closing = false;
      let maxCursor = 0;
      let lastStart = 0;
      const tk = (d: number) => Math.round((d * 480) / divisions);
      const at = (s: number) => {
        bag[s] ??= new Map();
        voiceCount[s] ??= new Map();
        if (!bag[s].has(mi)) bag[s].set(mi, new Map());
        return bag[s].get(mi) as Map<string, RawNote[]>;
      };
      for (const c of m.kids) {
        if (c.name === "attributes") {
          const dv = num(c, "divisions", 0);
          if (dv > 0) divisions = dv;
          const st = num(c, "staves", 0);
          if (st > 0) nStaves = Math.min(st, MAX_STAVES);
          const time = kid(c, "time");
          if (time) {
            const b = num(time, "beats", 4);
            const bt = num(time, "beat-type", 4);
            if (![2, 4, 8].includes(bt)) warn(`Compás con denominador ${bt} no soportado (se usa 4)`);
            beats = Math.min(12, Math.max(1, Math.round(b)));
            beatType = [2, 4, 8].includes(bt) ? bt : 4;
            if (pi === 0) {
              if (!meterSet) {
                score.beats = beats;
                score.beatType = beatType as 2 | 4 | 8;
                meterSet = true;
              } else if (beats !== score.beats || beatType !== score.beatType) {
                warn("La partitura cambia de compás a mitad de obra; esos compases no se reproducen bien (aún no se admite)");
              }
            }
          }
          const key = kid(c, "key");
          if (key && !fifthsSet && pi === 0) {
            score.fifths = Math.max(-7, Math.min(7, Math.round(num(key, "fifths", 0))));
            fifthsSet = true;
          }
          const clef = kid(c, "clef");
          if (clef && !clefSet) {
            const sign = txt(clef, "sign");
            const line = num(clef, "line", 0);
            const cf: Clef = sign === "F" ? "f" : sign === "C" ? (line === 4 ? "c4" : "c3") : "g";
            if (cf !== "g") score.clef = cf;
            clefSet = true;
          }
        } else if (c.name === "note") {
          const staff = Math.max(1, Math.min(nStaves, num(c, "staff", 1))) - 1;
          if (kid(c, "grace")) {
            warn("Se omiten las notas de adorno");
            continue;
          }
          if (kid(c, "cue")) continue;
          const isChord = !!kid(c, "chord");
          const dur = tk(num(c, "duration", 0));
          const start = isChord ? lastStart : cursor;
          const voice = txt(c, "voice") || "1";
          const rest = !!kid(c, "rest");
          const p = kid(c, "pitch");
          const alter = p ? Math.round(num(p, "alter", 0)) : 0;
          const octave = p ? Math.round(num(p, "octave", 4)) : 0;
          const step = p ? (STEP[txt(p, "step")] ?? 0) : 0;
          const tm = kid(c, "time-modification");
          const tupOk = tm && num(tm, "actual-notes") === 3 && num(tm, "normal-notes") === 2 && TYPE_DUR[txt(c, "type")];
          if (tm && !tupOk) warn("Se omiten los grupos irregulares que no son tresillos (se usa su duración real)");
          const extra: RawNote["extra"] = {};
          if (!isChord) {
            Object.assign(extra, pendDyn[staff] ?? {});
            // un matiz explicito ya cierra el regulador anterior
            if (extra.hp === "stop" && extra.dyn) delete extra.hp;
            pendDyn[staff] = {};
            if (pendChord) {
              extra.chord = pendChord;
              pendChord = "";
            }
          }
          const nots = kid(c, "notations");
          const art = kid(nots, "articulations");
          if (art) {
            const a: Art | null = kid(art, "staccato") ? "stac" : kid(art, "accent") ? "acc" : kid(art, "tenuto") ? "ten" : null;
            if (a) extra.art = a;
          }
          if (kid(nots, "fermata")) extra.ferm = true;
          const ly = kid(c, "lyric");
          if (ly && !rest) {
            const t = txt(ly, "text");
            const syl = txt(ly, "syllabic");
            if (t) {
              extra.lyric = syl === "begin" || syl === "middle" ? t + "-" : t;
            }
          }
          const note: RawNote = {
            start,
            ticks: dur,
            rest,
            midi: p ? 12 * (octave + 1) + [0, 2, 4, 5, 7, 9, 11][step] + alter : 0,
            pitch: p ? { step, octave, alter: (Math.max(-1, Math.min(1, alter)) as -1 | 0 | 1) } : null,
            tie: kids(c, "tie").some((t) => t.attrs.type === "start"),
            tupType: tupOk ? TYPE_DUR[txt(c, "type")] : null,
            extra,
            wholeRest: !!kid(c, "rest")?.attrs.measure,
          };
          const v = at(staff);
          if (!v.has(voice)) v.set(voice, []);
          (v.get(voice) as RawNote[]).push(note);
          if (!rest && !isChord) voiceCount[staff].set(voice, (voiceCount[staff].get(voice) ?? 0) + 1);
          if (!isChord) {
            lastStart = start;
            cursor += dur;
            maxCursor = Math.max(maxCursor, cursor);
          }
        } else if (c.name === "backup") cursor = Math.max(0, cursor - tk(num(c, "duration", 0)));
        else if (c.name === "forward") {
          cursor += tk(num(c, "duration", 0));
          maxCursor = Math.max(maxCursor, cursor);
        } else if (c.name === "direction") {
          const staff = Math.max(1, Math.min(nStaves, num(c, "staff", 1))) - 1;
          pendDyn[staff] ??= {};
          for (const dt of kids(c, "direction-type")) {
            const d = kid(dt, "dynamics");
            const dyn = d?.kids.map((k) => k.name).find((k): k is Dyn => (DYNS as string[]).includes(k));
            if (dyn) pendDyn[staff].dyn = dyn;
            const w = kid(dt, "wedge");
            if (w) pendDyn[staff].hp = w.attrs.type === "crescendo" ? "cresc" : w.attrs.type === "diminuendo" ? "dim" : "stop";
            const sound = kid(c, "sound");
            if (!tempoSet && pi === 0) {
              const tp = parseFloat(sound?.attrs.tempo ?? "");
              if (Number.isFinite(tp) && tp > 0) {
                score.tempo = Math.max(20, Math.min(300, Math.round(tp)));
                tempoSet = true;
              }
            }
          }
          const sound = kid(c, "sound");
          if (!tempoSet && pi === 0 && sound?.attrs.tempo) {
            const tp = parseFloat(sound.attrs.tempo);
            if (Number.isFinite(tp) && tp > 0) {
              score.tempo = Math.max(20, Math.min(300, Math.round(tp)));
              tempoSet = true;
            }
          }
        } else if (c.name === "harmony") {
          const r = kid(c, "root");
          if (r) {
            const alt = Math.round(num(r, "root-alter", 0));
            const kd = kid(c, "kind");
            const kt = kd?.attrs.text ?? KIND[kd?.text.trim() ?? ""] ?? "";
            const b = kid(c, "bass");
            const ba = b ? Math.round(num(b, "bass-alter", 0)) : 0;
            pendChord =
              txt(r, "root-step") + (alt > 0 ? "#" : alt < 0 ? "b" : "") + kt + (b ? "/" + txt(b, "bass-step") + (ba > 0 ? "#" : ba < 0 ? "b" : "") : "");
          }
        } else if (c.name === "barline" && pi === 0) {
          const rp = kid(c, "repeat");
          const en = kid(c, "ending");
          const left = c.attrs.location === "left";
          const mk = (marks[mi] ??= {});
          if (en && en.attrs.type === "start") {
            const n = parseInt(en.attrs.number ?? "", 10);
            voltaOpen = n === 1 ? 1 : n === 2 ? 2 : undefined;
          }
          if (rp?.attrs.direction === "forward") mk.repStart = true;
          if (rp?.attrs.direction === "backward") mk.repEnd = true;
          // la casilla se cierra al final de este compas
          if (!left && en && (en.attrs.type === "stop" || en.attrs.type === "discontinue")) closing = true;
        }
      }
      if (pi === 0) {
        if (voltaOpen) (marks[mi] ??= {}).volta = voltaOpen;
        if (closing) voltaOpen = undefined;
      }
      measureLen[mi] = maxCursor;
    });

    // --- compas anacrusa (solo en la primera parte): el primero es mas corto que el compas
    capNow = (beats * 1920) / beatType;
    if (pi === 0 && ms.length) {
      const first = ms[0];
      const len = measureLen[0];
      if ((first.attrs.implicit === "yes" || len < capNow) && len > 0 && len < capNow) {
        const pk = Math.round(len / 120) * 120;
        if (pk > 0 && pk < capNow) pickup = pk;
      }
    }

    // --- un pentagrama de Note Composer por cada pentagrama de la parte
    const total = Math.max(1, nStaves);
    for (let s = 0; s < total; s++) {
      const votes = voiceCount[s] ?? new Map<string, number>();
      let main = "1";
      let best = -1;
      for (const [v, n] of votes) if (n > best) ((main = v), (best = n));
      if (votes.size > 1) warn("Hay pentagramas con varias voces: se conserva solo la principal de cada uno");
      const row: Ev[][] = [];
      for (let mi = 0; mi < ms.length; mi++) {
        const cap = mi === 0 && pickup ? pickup : capNow;
        const notes = (bag[s]?.get(mi)?.get(main) ?? []).slice().sort((a, b) => a.start - b.start);
        // acordes: una sola nota por instante (la mas aguda)
        const flat: RawNote[] = [];
        for (const n of notes) {
          const prev = flat[flat.length - 1];
          if (prev && prev.start === n.start) {
            warn("Se simplifican los acordes a su nota más aguda");
            if (!n.rest && (prev.rest || n.midi > prev.midi)) flat[flat.length - 1] = { ...n, extra: { ...prev.extra, ...n.extra } };
          } else flat.push(n);
        }
        if (flat.length === 0 || (flat.length === 1 && flat[0].wholeRest)) {
          row.push([]);
          continue;
        }
        const evs: Ev[] = [];
        let t = 0;
        const addRest = (ticks: number) => {
          while (ticks >= 120) {
            const sz = SIZES.find((x) => x.t <= ticks) ?? SIZES[SIZES.length - 1];
            evs.push({ id: newId(), dur: sz.dur, dots: sz.dots, pitch: null });
            ticks -= sz.t;
          }
        };
        let i = 0;
        while (i < flat.length) {
          const n = flat[i];
          if (n.start > t) {
            addRest(n.start - t);
            t = n.start;
          }
          if (n.start < t) {
            warn("Se omiten notas solapadas");
            i++;
            continue;
          }
          // tresillo: tres notas seguidas con modificacion 3:2 y el mismo valor
          if (n.tupType && flat[i + 1]?.tupType === n.tupType && flat[i + 2]?.tupType === n.tupType) {
            const gid = newId();
            for (let k = 0; k < 3; k++) {
              const q = flat[i + k];
              evs.push({ id: newId(), dur: n.tupType, dots: 0, pitch: q.pitch, tup: gid, ...(q.tie && q.pitch ? { tie: true } : {}), ...(k === 0 ? q.extra : {}) });
            }
            t += evTicks({ dur: n.tupType, dots: 0, tup: 1 }) * 3;
            i += 3;
            continue;
          }
          // valor normal (si no es representable, se parte en varias notas ligadas)
          let ticks = Math.max(120, Math.round(n.ticks / 120) * 120);
          if (n.ticks % 120 !== 0 && n.ticks > 0) warn("Valores menores que la semicorchea redondeados");
          let first = true;
          while (ticks >= 120) {
            const sz = SIZES.find((x) => x.t <= ticks) ?? SIZES[SIZES.length - 1];
            const more = ticks - sz.t >= 120;
            evs.push({
              id: newId(),
              dur: sz.dur,
              dots: sz.dots,
              pitch: n.pitch,
              ...(n.pitch && (more || n.tie) ? { tie: true } : {}),
              ...(first ? n.extra : {}),
            });
            first = false;
            ticks -= sz.t;
            t += sz.t;
          }
          i++;
        }
        const used = evs.reduce((a, e) => a + evTicks(e), 0);
        if (used < cap && evs.length) addRest(cap - used);
        // si se pasa del compas se recortan las ultimas notas
        let over = evs.reduce((a, e) => a + evTicks(e), 0) - cap;
        if (over > 0) {
          warn("Algunos compases no caben en el compás indicado y se han recortado");
          while (over > 0 && evs.length) {
            over -= evTicks(evs[evs.length - 1]);
            evs.pop();
          }
        }
        row.push(evs);
      }
      rowsOut.push(row);
      const base = names.get(part.attrs.id) ?? "";
      rowNames.push(total > 1 ? `${base} ${s + 1}`.trim() : base);
    }
  });

  if (rowsOut.length > MAX_STAVES) {
    warn(`Solo se importan los ${MAX_STAVES} primeros pentagramas`);
    rowsOut.length = MAX_STAVES;
  }
  const len = Math.max(...rowsOut.map((r) => r.length), 1);
  rowsOut.forEach((r) => {
    while (r.length < len) r.push([]);
  });
  const clean: Record<number, Mark> = {};
  for (const [k, v] of Object.entries(marks)) {
    const mk: Mark = {};
    if (v.repStart) mk.repStart = true;
    if (v.repEnd) mk.repEnd = true;
    if (v.volta) mk.volta = v.volta;
    if (mk.repStart || mk.repEnd || mk.volta) clean[Number(k)] = mk;
  }
  const out: Score = {
    ...score,
    measures: rowsOut[0],
    marks: clean,
    ...(rowsOut.length > 1 ? { others: rowsOut.slice(1) } : {}),
    ...(rowNames.some((n) => n) ? { staffNames: rowNames.slice(0, rowsOut.length) } : {}),
    ...(pickup ? { pickup } : {}),
  };
  return { score: normalize(out), warnings };
}
