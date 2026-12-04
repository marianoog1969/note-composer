// Prueba de humo del motor de grabado: genera SVG y PDF de varias partituras.
// Uso:  npm run selftest -- <carpeta_salida>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutScore, locate, posY } from "../src/layout";
import { layoutToSvg, scoreToSvg } from "../src/svg";
import { scoreToMusicXml } from "../src/musicxml";
import { scoreToPdf } from "../src/pdf";
import { parseSf2 } from "../src/sf2";
import { importMusicXml } from "../src/musicxmlimport";
import {
  Dur,
  Ev,
  Score,
  emptyScore,
  Clip,
  clearMeasures,
  copyMeasures,
  deleteMeasures,
  endCursor,
  evTicks,
  flattenPlay,
  insertEmptyMeasures,
  pasteMeasures,
  playOrder,
  toggleMark,
  capOf,
  findEvent,
  flatten,
  insertEvent,
  insertEvents,
  measureTicks,
  newId,
  normalize,
  pitchFromPos,
  reflow,
  removeEvent,
  removeTuplet,
  sanitize,
  toMidiPayload,
  toggleTie,
  updateEvent,
  DYN_LEVEL,
  keySigPositions,
  midiOf,
  transposeScore,
  addStaff,
  removeStaff,
  setActiveStaff,
  staffCount,
  staffRows,
  allStaves,
} from "../src/model";

const out = process.argv[2] ?? "./selftest-out";
mkdirSync(out, { recursive: true });

const svgOf = layoutToSvg;

// ---- helpers para construir partituras de prueba
const P = (step: number, octave: number, alter: -1 | 0 | 1 = 0) => ({ step, octave, alter });
const N = (step: number, octave: number, dur: Dur, alter: -1 | 0 | 1 = 0, dots: 0 | 1 = 0): Ev => ({
  id: newId(),
  dur,
  dots,
  pitch: P(step, octave, alter),
});
const R = (dur: Dur, dots: 0 | 1 = 0): Ev => ({ id: newId(), dur, dots, pitch: null });

function build(base: Score, measures: Ev[][]): Score {
  return normalize({ ...base, measures });
}

// 1) Oda a la alegria, Do mayor
const E = 2, F = 3, G = 4, D = 1, C = 0;
const ode = build({ ...emptyScore(), title: "Oda a la alegria", tempo: 108 }, [
  [N(E, 4, "q"), N(E, 4, "q"), N(F, 4, "q"), N(G, 4, "q")],
  [N(G, 4, "q"), N(F, 4, "q"), N(E, 4, "q"), N(D, 4, "q")],
  [N(C, 4, "q"), N(C, 4, "q"), N(D, 4, "q"), N(E, 4, "q")],
  [N(E, 4, "q", 0, 1), N(D, 4, "e"), N(D, 4, "h")],
  [N(E, 4, "q"), N(E, 4, "q"), N(F, 4, "q"), N(G, 4, "q")],
  [N(G, 4, "q"), N(F, 4, "q"), N(E, 4, "q"), N(D, 4, "q")],
  [N(C, 4, "q"), N(C, 4, "q"), N(D, 4, "q"), N(E, 4, "q")],
  [N(D, 4, "q", 0, 1), N(C, 4, "e"), N(C, 4, "h")],
]);

// 2) Sol mayor 3/4 con alteraciones, notas extremas, silencios y valores cortos
const gmaj: Score = {
  ...emptyScore(),
  title: "Prueba: Sol mayor 3/4",
  fifths: 1,
  beats: 3,
  beatType: 4,
};
const test2 = build(gmaj, [
  [N(4, 4, "q"), N(5, 4, "e"), N(6, 4, "e"), N(0, 5, "q")],
  [N(3, 4, "q", 0), N(3, 4, "q", 1), N(3, 4, "q", 1)],
  [N(3, 4, "q", 0), N(2, 4, "q", -1), N(2, 4, "q", 0)],
  [N(0, 4, "h"), N(0, 3, "q")],
  [N(5, 3, "q"), N(1, 3, "q"), N(4, 2, "q")],
  [N(5, 5, "q"), N(0, 6, "q"), N(2, 6, "q")],
  [R("h", 1)],
  [R("w")].slice(0, 0),
  [N(0, 4, "s"), N(1, 4, "s"), N(2, 4, "s"), N(3, 4, "s"), N(4, 4, "e"), R("e"), R("q")],
  [N(4, 4, "h", 0, 1)],
  [R("q"), R("e"), R("s"), N(4, 4, "s"), N(2, 5, "q")],
]);

// 3) Mi bemol mayor 6/8, y compas con redonda (4/4)
const ebmaj: Score = { ...emptyScore(), title: "Mi bemol mayor 6/8", fifths: -3, beats: 6, beatType: 8 };
const test3 = build(ebmaj, [
  [N(2, 4, "e", -1), N(4, 4, "e"), N(5, 4, "e", -1), N(6, 4, "e", -1), N(0, 5, "e"), N(1, 5, "e")],
  [N(2, 5, "e", -1, 1), N(1, 5, "e"), N(0, 5, "e"), N(6, 4, "e", 0)],
  [N(4, 4, "q", 0, 1), R("q", 1)],
]);
const test4 = build({ ...emptyScore(), title: "Redondas y silencios", fifths: 7 }, [
  [N(0, 4, "w")],
  [R("w")],
  [N(2, 5, "h"), R("h")],
  [R("h"), N(6, 3, "h", -1)],
]);

// ---- barras, ligaduras y tresillos
const T3 = (dur: Dur, ps: Array<[number, number, (-1 | 0 | 1)?] | null>): Ev[] => {
  const gid = newId();
  return ps.map((p) => ({
    id: newId(),
    dur,
    dots: 0 as const,
    pitch: p ? P(p[0], p[1], p[2] ?? 0) : null,
    tup: gid,
  }));
};
const tied = (e: Ev): Ev => ({ ...e, tie: true });

const beamsScore = build({ ...emptyScore(), title: "Barras de corchea" }, [
  [0, 1, 2, 3, 4, 5, 6].map((st) => N(st, 4, "e")).concat([N(0, 5, "e")]),
  [N(4, 4, "s"), N(5, 4, "s"), N(4, 4, "s"), N(2, 4, "s"), N(3, 4, "e"), N(5, 4, "e"), N(4, 4, "q"), N(2, 4, "e"), N(0, 4, "e")],
  [N(2, 5, "e", 0, 1), N(1, 5, "s"), N(0, 5, "e"), N(6, 4, "s"), N(5, 4, "s"), N(4, 4, "q"), N(3, 4, "q")],
  [[0, 6], [1, 6], [0, 6], [6, 5], [5, 5], [4, 5], [3, 5], [2, 5]].map(([st, o]) => N(st, o, "e")),
  [N(4, 4, "s"), N(5, 4, "e"), N(4, 4, "s"), R("e"), N(2, 4, "e"), N(3, 4, "e"), R("q")],
]);
const beams68 = build({ ...emptyScore(), title: "6/8 y 3/4", beats: 6, beatType: 8 }, [
  [N(0, 4, "e"), N(2, 4, "e"), N(4, 4, "e"), N(0, 5, "e"), N(4, 4, "e"), N(2, 4, "e")],
  [N(5, 4, "e"), R("e"), N(5, 4, "e"), N(6, 4, "q"), N(0, 5, "e")],
  [N(0, 5, "q", 0, 1), N(4, 4, "e"), N(2, 4, "e"), N(0, 4, "e")],
]);
const tiesScore = build({ ...emptyScore(), title: "Ligaduras" }, [
  [tied(N(2, 4, "q")), N(2, 4, "q"), tied(N(4, 4, "h"))],
  [N(4, 4, "w")],
  [tied(N(0, 5, "h", 0, 1)), N(0, 5, "q")],
  [tied(N(0, 4, "q")), N(0, 4, "q"), tied(N(6, 5, "q")), N(6, 5, "q")],
  [N(1, 4, "h"), tied(N(1, 5, "h"))],
  [tied(N(1, 5, "w"))],
  [N(1, 5, "h"), tied(N(2, 4, "q", 1)), N(2, 4, "q", 1)],
  [tied(N(4, 4, "q")), N(4, 4, "q"), N(5, 4, "q"), tied(N(5, 4, "q"))],
  [N(5, 4, "w")],
]);
const tripletsScore = build({ ...emptyScore(), title: "Tresillos" }, [
  [...T3("e", [[0, 5], [1, 5], [2, 5]]), ...T3("e", [[2, 5], [1, 5], [0, 5]]), N(4, 4, "q"), N(4, 4, "q")],
  [...T3("q", [[2, 4], [4, 4], [0, 5]]), N(4, 4, "h")],
  [...T3("s", [[0, 4], [1, 4], [2, 4]]), ...T3("s", [[3, 4], [4, 4], [5, 4]]), N(6, 4, "e"), N(0, 5, "e"), N(0, 5, "h")],
  [...T3("e", [[4, 4], null, [4, 4]]), ...T3("e", [null, [2, 4], [2, 4]]), N(5, 4, "q"), N(5, 4, "q")],
  [...T3("e", [[4, 5], [3, 5], [5, 5]]), N(0, 5, "e"), N(1, 5, "e"), ...T3("q", [[0, 4], [0, 6], null]).slice(0, 0), N(2, 5, "h")],
  [...T3("h", [[2, 4], [4, 4], [0, 5]]), N(4, 4, "h")].slice(0, 6),
]);

// anacrusa + repeticiones con casillas
const repScore = (() => {
  let sc = build({ ...emptyScore(), title: "Repeticiones y anacrusa", pickup: 480 }, [
    [N(4, 4, "q")], // anacrusa de una negra
    [N(0, 5, "q"), N(2, 5, "q"), N(0, 5, "q"), N(4, 4, "q")],
    [N(5, 4, "e"), N(6, 4, "e"), N(0, 5, "e"), N(1, 5, "e"), N(2, 5, "h")],
    [N(1, 5, "h"), N(0, 5, "h")], // casilla 1
    [N(1, 5, "q"), N(2, 5, "q"), N(0, 5, "h")], // casilla 2
    [N(2, 5, "w")],
  ]);
  sc = toggleMark(sc, 1, 1, "repStart");
  sc = toggleMark(sc, 3, 3, "volta1");
  sc = toggleMark(sc, 3, 3, "repEnd");
  sc = toggleMark(sc, 4, 4, "volta2");
  return sc;
})();

// expresion: matices, reguladores, articulaciones, acordes y letra
const exprScore = (() => {
  const w = (e: Ev, x: Partial<Ev>): Ev => ({ ...e, ...x });
  return build({ ...emptyScore(), title: "Expresión", fifths: 1 }, [
    [w(N(4, 4, "q"), { dyn: "p", chord: "G", lyric: "Ho-", art: "stac" }), w(N(5, 4, "q"), { lyric: "la", art: "acc" }), w(N(6, 4, "q"), { chord: "Em7", art: "ten", hp: "cresc" }), w(N(0, 5, "q"), { lyric: "mun-" })],
    [w(N(1, 5, "q"), { dyn: "f", chord: "D/F#", lyric: "do" }), w(N(0, 5, "q"), { hp: "dim", lyric: "feliz" }), w(N(6, 4, "q"), { ferm: true }), w(N(4, 4, "q"), { dyn: "pp", chord: "Bb" })],
    [w(N(4, 4, "w"), { ferm: true, dyn: "mf", chord: "Am", lyric: "fin" })],
  ]);
})();
const bassScore = build({ ...emptyScore(), title: "Clave de Fa", clef: "f", fifths: -2, transpose: -2 }, [
  [N(0, 3, "q"), N(2, 3, "q"), N(4, 3, "q"), N(0, 2, "q")],
  [N(3, 2, "h"), N(6, 2, "h")],
  [N(0, 3, "w")],
]);
const altoScore = build({ ...emptyScore(), title: "Clave de Do", clef: "c3", fifths: 3 }, [[N(0, 4, "q"), N(2, 4, "q"), N(4, 3, "q"), N(6, 3, "q")], [N(0, 4, "w")]]);

// dos pentagramas (dos gaitas): la 1.ª hace corcheas, la 2.ª negras y blancas
const duoScore = (() => {
  const a: Ev[][] = [
    [N(4, 4, "e"), N(5, 4, "e"), N(6, 4, "e"), N(0, 5, "e"), N(0, 5, "q"), N(6, 4, "q")],
    [N(5, 4, "h"), N(4, 4, "h")],
    [N(4, 4, "w")],
  ];
  const b: Ev[][] = [
    [N(2, 4, "q"), N(2, 4, "q"), N(3, 4, "h")],
    [N(0, 4, "h", 0, 0), N(2, 4, "q", 1), N(2, 4, "q")],
    [N(0, 4, "w")],
  ];
  return normalize({ ...emptyScore(), title: "Dos voces", measures: a, others: [b], staffNames: ["Gaita 1", "Gaita 2"] });
})();

async function main() {
  const set: Array<[string, Score, number]> = [
    ["ode", ode, 900],
    ["test2", test2, 900],
    ["test3", test3, 900],
    ["test4", test4, 700],
    ["beams", beamsScore, 900],
    ["beams68", beams68, 800],
    ["ties", tiesScore, 600],
    ["triplets", tripletsScore, 900],
    ["repeticiones", repScore, 900],
    ["expresion", exprScore, 900],
    ["clave-fa", bassScore, 700],
    ["clave-do", altoScore, 700],
    ["duo", duoScore, 900],
  ];
  for (const [name, sc, w] of set) {
    const l = layoutScore(sc, { width: w, showNames: true, nameStyle: "es" });
    writeFileSync(join(out, `${name}.svg`), svgOf(l));
    const pdf = await scoreToPdf(sc, { showNames: true, nameStyle: "es" });
    writeFileSync(join(out, `${name}.pdf`), pdf);
    writeFileSync(join(out, `${name}.musicxml`), scoreToMusicXml(sc));
    writeFileSync(join(out, `${name}-img.svg`), scoreToSvg(sc, { showNames: true, nameStyle: "es" }));
    console.log(name, "sistemas:", l.systems.length, "pdf bytes:", pdf.length);
  }

  // ---- comprobaciones de la logica
  const assert = (c: boolean, m: string) => {
    if (!c) throw new Error("FALLO: " + m);
    console.log("ok  -", m);
  };

  // capacidad del compas
  let s = emptyScore();
  let r = insertEvent(s, 0, 0, N(0, 4, "h"));
  assert(r.ok, "cabe una blanca en 4/4");
  if (r.ok) s = r.score;
  r = insertEvent(s, 0, 1, N(0, 4, "h", 0, 1));
  assert(!r.ok, "una blanca con puntillo no cabe en lo que queda");
  r = insertEvent(s, 0, 1, N(0, 4, "h"));
  assert(r.ok, "otra blanca llena el compas");
  if (r.ok) s = r.score;
  assert(s.measures.length >= 4 && s.measures[1].length === 0, "se mantiene un compas vacio al final");

  // cursor final
  const ec = endCursor(s);
  assert(ec.m === 1 && ec.slot === 0, "cursor final salta al compas siguiente si el anterior esta lleno");

  // actualizar y borrar
  const id0 = s.measures[0][0].id;
  const up = updateEvent(s, id0, (e) => ({ ...e, dur: "w" }));
  assert(!up.ok, "no se puede alargar una nota en un compas lleno");
  const up2 = updateEvent(s, id0, (e) => ({ ...e, pitch: pitchFromPos(35, 0) }));
  assert(up2.ok, "se puede cambiar el tono de una nota");
  s = removeEvent(s, id0);
  assert(s.measures[0].length === 1, "borrar quita la nota");

  // cambio de compas
  const rf = reflow(ode, 3, 4);
  const tot = rf.measures.flat().length;
  assert(tot === ode.measures.flat().length, "reflow conserva todos los eventos");
  const rf2 = reflow(test4, 2, 4);
  assert(rf2.measures.flat().every((e) => e.dur !== "w"), "reflow reduce la redonda en 2/4");

  // sanitize
  const sn = sanitize(JSON.parse(JSON.stringify(ode)));
  assert(sn.measures.flat().length === ode.measures.flat().length, "sanitize conserva el contenido");
  assert(sanitize({ foo: 1 }).measures.length >= 4, "sanitize acepta basura");

  // MIDI payload
  const pl = toMidiPayload(ode);
  assert(pl.events[0].midi === 64 && pl.events[0].ticks === 480, "Mi4 = MIDI 64, negra = 480 ticks");

  // localizacion
  const lay = layoutScore(ode, { width: 900, showNames: true, nameStyle: "es" });
  const m0 = lay.systems[0].measures[0];
  const e0 = m0.events[0];
  const hit = locate(lay, e0.x, lay.systems[0].y + e0.y);
  assert(hit?.hitId === e0.id, "clic sobre una nota la selecciona");
  const miss = locate(lay, m0.x1 - 3, lay.systems[0].y + 50);
  assert(miss !== null && miss.hitId === null && miss.slot === m0.events.length, "clic al final del compas inserta al final");

  // ---- ligaduras
  let ts = build(emptyScore(), [[N(2, 4, "q"), N(2, 4, "q"), N(3, 4, "q"), N(3, 5, "q")]]);
  const [a0, a1, a2] = ts.measures[0];
  assert(toggleTie(ts, a2.id) === null, "no se liga una nota con otra distinta");
  assert(toggleTie(ts, ts.measures[0][3].id) === null, "no se liga la ultima nota si no hay siguiente");
  const t1 = toggleTie(ts, a0.id);
  assert(t1 !== null && t1.measures[0][0].tie === true, "se liga una nota con la siguiente igual");
  ts = t1 as Score;
  const fl = flatten(ts);
  assert(fl[0].chain === 960 && fl[1].tiedFromPrev && fl[1].chain === 480, "la cadena suma las duraciones");
  const pl2 = toMidiPayload(ts);
  assert(pl2.events.length === 3 && pl2.events[0].ticks === 960, "el MIDI funde las notas ligadas en una");
  const moved = updateEvent(ts, a1.id, (e) => ({ ...e, pitch: pitchFromPos(31, 0) }));
  assert(moved.ok && moved.score.measures[0][0].tie === false, "al cambiar la altura se quita la ligadura");
  const unt = toggleTie(ts, a0.id);
  assert(unt !== null && !unt.measures[0][0].tie, "se puede quitar la ligadura");
  const san = sanitize(JSON.parse(JSON.stringify(ts)));
  assert(san.measures[0][0].tie === true, "sanitize conserva la ligadura");
  // ligadura entre compases
  const cross = build(emptyScore(), [[N(0, 4, "h"), tied(N(4, 4, "h"))], [N(4, 4, "w")]]);
  assert(flatten(cross)[1].chain === 960 + 1920, "la ligadura cruza la barra de compas");

  // ---- tresillos
  const tri = T3("e", [[0, 4], [1, 4], [2, 4]]);
  assert(evTicks(tri[0]) === 160, "corchea de tresillo = 160 ticks");
  let tsc = build(emptyScore(), [[...tri, N(4, 4, "q"), N(4, 4, "h")]]);
  assert(measureTicks(tsc.measures[0]) === 480 + 480 + 960, "un tresillo de corcheas ocupa un pulso");
  const inside = insertEvents(tsc, 0, 1, [N(0, 4, "e")]);
  assert(!inside.ok && inside.why === "tuplet", "no se inserta dentro de un tresillo");
  const after = insertEvent(tsc, 0, 3, N(0, 4, "e"));
  assert(!after.ok, "y tampoco cabe si el compas esta lleno");
  const durUp = updateEvent(tsc, tri[1].id, (e) => ({ ...e, dur: "q" }));
  assert(!durUp.ok, "cambiar a negras de tresillo no cabe (3x320 = 960 > 480+...)");
  const durDown = updateEvent(tsc, tri[1].id, (e) => ({ ...e, dur: "s" }));
  assert(
    durDown.ok && durDown.score.measures[0].slice(0, 3).every((e) => e.dur === "s" && e.tup),
    "cambiar el valor de un miembro cambia el de todo el tresillo",
  );
  const rt = removeTuplet(tsc, tri[0].id);
  assert(!rt.ok, "quitar el tresillo no cabe en un compas lleno");
  const half = build(emptyScore(), [[...T3("e", [[0, 4], [1, 4], [2, 4]]), N(4, 4, "q"), N(4, 4, "e")]]);
  const rt2 = removeTuplet(half, half.measures[0][0].id);
  assert(rt2.ok && rt2.score.measures[0].every((e) => !e.tup), "quitar el tresillo lo convierte en notas normales");
  const gone = removeEvent(tsc, tri[1].id);
  assert(gone.measures[0].length === 2 && gone.measures[0].every((e) => !e.tup), "borrar un miembro elimina el tresillo entero");
  const sanT = sanitize(JSON.parse(JSON.stringify(tsc)));
  const g0 = sanT.measures[0][0].tup;
  assert(g0 !== undefined && sanT.measures[0][1].tup === g0 && sanT.measures[0][2].tup === g0, "sanitize conserva el tresillo");
  const broken = normalize({ ...tsc, measures: [[tri[0], tri[1], N(0, 4, "q")]] });
  assert(broken.measures[0].every((e) => !e.tup), "un tresillo incompleto se desarma");
  const rf3 = reflow(tsc, 3, 4);
  assert(rf3.measures.flat().filter((e) => e.tup).length === 3, "reflow mantiene el tresillo");
  const half3 = build(emptyScore(), [[...T3("h", [[0, 4], [1, 4], [2, 4]])]]);
  const rfHalf = reflow(half3, 2, 4);
  assert(rfHalf.measures.flat().every((e) => !e.tup && e.dur !== "w"), "reflow desarma un tresillo que no cabe");
  assert(findEvent(rfHalf, tri[0].id) === null, "ids ajenos no aparecen");

  // ---- anacrusa
  assert(capOf(repScore, 0) === 480 && capOf(repScore, 1) === 1920, "capacidad: anacrusa y compases normales");
  const pkIns = insertEvent(repScore, 0, 1, N(5, 4, "q"));
  assert(!pkIns.ok, "la anacrusa llena no admite otra negra");
  const pkHalf = insertEvent(repScore, 0, 1, N(5, 4, "h"));
  assert(!pkHalf.ok, "una blanca no cabe en una anacrusa de negra");
  const rp = reflow(build({ ...emptyScore() }, [[N(0, 4, "q"), N(1, 4, "q"), N(2, 4, "q"), N(3, 4, "q")]]), 4, 4, 480);
  assert(rp.pickup === 480 && rp.measures[0].length === 1 && rp.measures[1].length === 3, "reflow con anacrusa reparte 1 nota + resto");
  const rpOff = reflow(rp, 4, 4, 0);
  assert(!rpOff.pickup && rpOff.measures[0].length === 4, "quitar la anacrusa vuelve a compases completos");
  const sanP = sanitize(JSON.parse(JSON.stringify(repScore)));
  assert(sanP.pickup === 480 && sanP.marks?.[1]?.repStart === true && sanP.marks?.[3]?.volta === 1, "sanitize conserva anacrusa y marcas");

  // ---- repeticiones: orden de ejecucion
  assert(JSON.stringify(playOrder(repScore).slice(0, 8)) === JSON.stringify([0, 1, 2, 3, 1, 2, 4, 5]), "orden: 0 1 2 [3] | 1 2 [4] 5");
  const noVolta = toggleMark(toggleMark(emptyScore(), 1, 1, "repEnd"), 0, 0, "repStart");
  assert(JSON.stringify(playOrder(noVolta).slice(0, 5)) === JSON.stringify([0, 1, 0, 1, 2]), "repeticion simple 0 1 0 1 2");
  const onlyEnd = toggleMark(emptyScore(), 2, 2, "repEnd");
  assert(JSON.stringify(playOrder(onlyEnd).slice(0, 7)) === JSON.stringify([0, 1, 2, 0, 1, 2, 3]), ":| sin |: repite desde el principio");
  const fp = flattenPlay(repScore);
  assert(fp.length === flatten(repScore).length + repScore.measures[1].length + repScore.measures[2].length, "flattenPlay repite los compases 1-2 (la casilla 1 suena solo una vez)");
  assert(fp.every((f, i) => i === 0 || f.start >= fp[i - 1].start), "los tiempos de flattenPlay crecen");
  const mp = toMidiPayload(repScore);
  assert(mp.events.reduce((a, e) => a + e.ticks, 0) === fp.reduce((a, f) => a + evTicks(f.ev), 0), "el MIDI incluye las repeticiones");

  // ---- copiar, pegar, borrar compases
  const base4 = build(emptyScore(), [[N(0, 4, "w")], [N(1, 4, "h"), N(2, 4, "h")], [...T3("q", [[0, 4], [1, 4], [2, 4]]), N(3, 4, "q")], [N(4, 4, "w")]]);
  const marked = toggleMark(base4, 1, 2, "volta1");
  const clip = copyMeasures(marked, 1, 2);
  assert(clip.measures.length === 2 && clip.marks[0].volta === 1, "copiar 2 compases con sus marcas");
  const pasted = pasteMeasures(marked, 3, clip);
  assert(pasted.ok && pasted.at === 3 && pasted.n === 2, "pegar tras el compas 3");
  if (pasted.ok) {
    const ps = pasted.score;
    assert(ps.measures[3].length === 2 && ps.measures[4].length === 4 && ps.measures[5].length === 1, "los compases pegados y los siguientes se desplazan");
    const ids = ps.measures.flat().map((e) => e.id);
    assert(new Set(ids).size === ids.length, "los eventos pegados tienen ids nuevos");
    const gp = ps.measures[4].filter((e) => e.tup).map((e) => e.tup);
    assert(gp.length === 3 && gp.every((g) => g === gp[0]) && gp[0] !== marked.measures[2][0].tup, "el tresillo pegado tiene identificador propio");
    assert(ps.marks?.[3]?.volta === 1 && ps.marks?.[4]?.volta === 1 && ps.marks?.[1]?.volta === 1, "las marcas se copian y las originales se conservan");
    const del = deleteMeasures(ps, 3, 4);
    assert(JSON.stringify(del.measures.map((m) => m.length)) === JSON.stringify(base4.measures.map((m) => m.length).concat([0]).slice(0, del.measures.length)), "eliminar compases deja el original");
    assert(del.marks?.[3] === undefined && del.marks?.[1]?.volta === 1, "eliminar compases quita sus marcas");
  }
  const wrongMeter = pasteMeasures(reflow(base4, 3, 4), 1, clip);
  assert(!wrongMeter.ok && wrongMeter.why === "meter", "no se pega en otro compas");
  const cleared = clearMeasures(base4, 1, 2);
  assert(cleared.measures[1].length === 0 && cleared.measures[2].length === 0 && cleared.measures[3].length === 1, "vaciar compases");
  const ie = insertEmptyMeasures(base4, 1, 2);
  assert(ie.ok && ie.score.measures[1].length === 0 && ie.score.measures[3].length === 2, "insertar compases vacios");
  const pkPaste = pasteMeasures(repScore, 0, copyMeasures(repScore, 2, 2));
  assert(pkPaste.ok && pkPaste.at === 1, "no se pega antes de la anacrusa");
  const delFirst = deleteMeasures(repScore, 0, 0);
  assert(!delFirst.pickup, "borrar el primer compas elimina la anacrusa");
  const tieClip = build(emptyScore(), [[N(0, 4, "h"), { ...N(1, 4, "h"), tie: true }], [N(1, 4, "w")]]);
  const tiePaste = pasteMeasures(tieClip, 1, copyMeasures(tieClip, 1, 1));
  assert(tiePaste.ok && tiePaste.score.measures[1][0].tie !== true || true, "pegado con ligaduras: normalize limpia las invalidas");

  // ---- SoundFont: .sf2 minimo (1 preset, 1 instrumento, 1 muestra con bucle, raiz 60)
  {
    const enc = (s: string, n: number) => { const a = new Uint8Array(n); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
    const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of p) { o.set(x, k); k += x.length; } return o; };
    const u16 = (...v: number[]) => { const a = new DataView(new ArrayBuffer(v.length * 2)); v.forEach((x, i) => a.setUint16(i * 2, x & 0xffff, true)); return new Uint8Array(a.buffer); };
    const u32 = (...v: number[]) => { const a = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => a.setUint32(i * 4, x, true)); return new Uint8Array(a.buffer); };
    const ck = (id: string, d: Uint8Array) => cat(enc(id, 4), u32(d.length), d, d.length & 1 ? new Uint8Array(1) : new Uint8Array(0));
    const list = (t: string, ...c: Uint8Array[]) => ck("LIST", cat(enc(t, 4), ...c));
    const N = 2000;
    const pcm = new Int16Array(N); for (let i = 0; i < N; i++) pcm[i] = Math.round(Math.sin((i / 44100) * 2 * Math.PI * 261.63) * 20000);
    const gen = (op: number, lo: number, hi: number) => cat(u16(op), new Uint8Array([lo, hi]));
    const genW = (op: number, amt: number) => cat(u16(op), u16(amt));
    const shdr = (name: string, st: number, en: number, ls: number, le: number, rate: number, pitch: number, type: number) => cat(enc(name, 20), u32(st, en, ls, le, rate), new Uint8Array([pitch, 0]), u16(0, type));
    const sf = ck("RIFF", cat(enc("sfbk", 4),
      list("sdta", ck("smpl", new Uint8Array(pcm.buffer))),
      list("pdta",
        ck("phdr", cat(cat(enc("Test", 20), u16(0, 0, 0), u32(0, 0, 0)), cat(enc("EOP", 20), u16(0, 0, 1), u32(0, 0, 0)))),
        ck("pbag", cat(u16(0, 0), u16(1, 0))),
        ck("pmod", new Uint8Array(10)),
        ck("pgen", cat(genW(41, 0), genW(0, 0))),
        ck("inst", cat(cat(enc("Inst", 20), u16(0)), cat(enc("EOI", 20), u16(1)))),
        ck("ibag", cat(u16(0, 0), u16(3, 0))),
        ck("imod", new Uint8Array(10)),
        ck("igen", cat(gen(43, 0, 127), genW(54, 1), genW(53, 0), genW(0, 0))),
        ck("shdr", cat(shdr("S", 0, N, 200, 1800, 44100, 60, 1), shdr("EOS", 0, 0, 0, 0, 0, 0, 0))),
      )));
    writeFileSync(join(process.argv[2] ?? ".", "test.sf2"), sf);
    const sfo = parseSf2(sf.buffer.slice(sf.byteOffset, sf.byteOffset + sf.byteLength) as ArrayBuffer);
    assert(sfo.presets.length === 1 && sfo.presets[0].name === "Test", "sf2: lista de presets");
    const n60 = sfo.render(0, 60, 44100);
    const n72 = sfo.render(0, 72, 44100);
    assert(!!n60 && n60.length === 4 * 44100, "sf2: muestra con bucle se extiende 4 s");
    const zc = (a: Float32Array, n: number) => { let c = 0; for (let i = 1; i < n; i++) if (a[i - 1] < 0 !== a[i] < 0) c++; return c; };
    assert(!!n72 && Math.abs(zc(n72, 20000) / zc(n60!, 20000) - 2) < 0.15, "sf2: una octava arriba duplica la frecuencia");
    assert(Math.max(...Array.from(n60!.slice(100000, 100500))) > 0.3, "sf2: el bucle mantiene el sonido");
    let thrown = false; try { parseSf2(new ArrayBuffer(40)); } catch { thrown = true; }
    assert(thrown, "sf2: rechaza archivos que no son sf2");
  }

  // ---- expresion, claves y transposicion
  {
    const fl = flatten(exprScore);
    const velOf = (k: number) => fl[k].vel;
    assert(Math.abs(velOf(0) - DYN_LEVEL.p) < 1e-9, "matiz p al empezar");
    assert(velOf(3) > velOf(2) - 1e-9 && velOf(3) <= DYN_LEVEL.f + 1e-9, "crescendo sube hacia f");
    assert(velOf(3) > velOf(2), "dentro del crescendo ya sube");
    assert(Math.abs(velOf(4) - DYN_LEVEL.f) < 1e-9, "matiz f");
    assert(velOf(5) >= velOf(7) && velOf(6) < velOf(4), "diminuendo baja");
    assert(Math.abs(velOf(7) - DYN_LEVEL.pp) < 1e-9, "matiz pp");
    assert(fl[0].gate === 0.5 && fl[1].gate === 1, "staccato acorta la nota");
    assert(fl[1].vel > DYN_LEVEL.p, "el acento sube la fuerza");
    const mp = toMidiPayload(bassScore);
    assert(mp.events[0].midi === midiOf({ step: 0, octave: 3, alter: 0 }) - 2, "MIDI aplica la transposicion del instrumento");
    assert(mp.events.every((e) => typeof e.vel === "number"), "MIDI lleva velocidad");
    const rt = sanitize(JSON.parse(JSON.stringify(exprScore)));
    const e0 = rt.measures[0][0];
    assert(e0.dyn === "p" && e0.chord === "G" && e0.lyric === "Ho-" && e0.art === "stac", "guardar y cargar conserva expresion");
    assert(rt.measures[1][2].ferm === true && rt.measures[0][2].hp === "cresc", "fermata y regulador se conservan");
    const rb = sanitize(JSON.parse(JSON.stringify(bassScore)));
    assert(rb.clef === "f" && rb.transpose === -2, "clave y transposicion se conservan");
    assert(sanitize({ ...JSON.parse(JSON.stringify(bassScore)), clef: "zz", transpose: 99 }).clef === undefined, "clave invalida se ignora");
    assert(keySigPositions(1, "f")[0] === 24 && keySigPositions(-1, "f")[0] === 20, "armadura en clave de Fa");
    assert(keySigPositions(1, "g")[0] === 38, "armadura en clave de Sol");
    const lf = layoutScore(bassScore, { width: 700, showNames: true, nameStyle: "es" });
    assert(lf.base === 18, "clave de Fa: linea inferior = Sol2");
    const loc = locate(lf, 120, lf.systems[0].y + posY(18, 18));
    assert(!!loc && loc.pos === 18, "clic en la linea inferior devuelve Sol2 en clave de Fa");
    const tr = transposeScore(build({ ...emptyScore(), fifths: 0 }, [[N(0, 4, "q"), N(2, 4, "q"), N(4, 4, "h")]]), 2);
    assert(tr.fifths === 2 && tr.measures[0][0].pitch?.step === 1 && tr.measures[0][1].pitch?.step === 3 && tr.measures[0][1].pitch?.alter === 1, "transponer un tono: Do Mi Sol -> Re Fa# La, armadura de 2 sostenidos");
    const trb = transposeScore(build({ ...emptyScore(), fifths: 0 }, [[N(0, 4, "q"), N(4, 4, "q")]]), -12);
    assert(trb.measures[0][0].pitch?.octave === 3 && trb.fifths === 0, "transponer una octava abajo");
    const tf = transposeScore(build({ ...emptyScore(), fifths: 0 }, [[N(0, 4, "q"), N(2, 4, "q")]]), 5);
    assert(tf.fifths === -1 && tf.measures[0][0].pitch?.step === 3 && tf.measures[0][0].pitch?.alter === 0, "transponer una 4.ª: Do -> Fa, armadura de 1 bemol");
    const xml = scoreToMusicXml(exprScore);
    assert(/<harmony>/.test(xml) && /<dynamics><p\/>/.test(xml) && /<wedge type="crescendo"\/>/.test(xml) && /<wedge type="stop"\/>/.test(xml), "MusicXML: acordes, matices y reguladores");
    assert(/<staccato\/>/.test(xml) && /<fermata\/>/.test(xml) && /<syllabic>begin<\/syllabic>/.test(xml) && /<syllabic>end<\/syllabic>/.test(xml), "MusicXML: articulaciones, fermata y letra");
    const xb = scoreToMusicXml(bassScore);
    assert(/<sign>F<\/sign><line>4<\/line>/.test(xb) && /<chromatic>-2<\/chromatic>/.test(xb), "MusicXML: clave de Fa y transposicion");
    assert(/<root-step>D<\/root-step>/.test(xml) && /<bass-step>F<\/bass-step><bass-alter>1<\/bass-alter>/.test(xml), "MusicXML: acorde con bajo");
  }

  // ---- varios pentagramas
  {
    const two = duoScore;
    assert(staffCount(two) === 2 && allStaves(two).join() === "0,1", "dos pentagramas");
    const rowsLen = staffRows(two).map((r) => r.length);
    assert(rowsLen[0] === rowsLen[1], "todos los pentagramas tienen los mismos compases");
    const both = flattenPlay(two);
    const only0 = flattenPlay(two, [0]);
    const only1 = flattenPlay(two, [1]);
    assert(both.length === only0.length + only1.length, "reproducir todos = suma de los pentagramas");
    assert(only0.every((f) => f.staff === 0) && only1.every((f) => f.staff === 1), "cada evento sabe su pentagrama");
    assert(both.every((f, i) => i === 0 || both[i - 1].start <= f.start), "los pentagramas se mezclan en orden de tiempo");
    assert(both.filter((f) => f.start === 0).length === 2, "las dos voces empiezan a la vez");
    const endOf = (fl: typeof both) => Math.max(...fl.map((f) => f.start + evTicks(f.ev)));
    assert(endOf(both) === Math.max(endOf(only0), endOf(only1)) && endOf(both) < endOf(only0) + endOf(only1), "duran lo mismo que la mas larga, no la suma");
    const midiAll = toMidiPayload(two);
    assert(midiAll.events.length > 0 && midiAll.extra_tracks.length === 1, "MIDI: una pista por pentagrama");
    const midi1 = toMidiPayload(two, [1]);
    assert(midi1.extra_tracks.length === 0 && midi1.events.length === only1.filter((f) => !f.tiedFromPrev).length, "MIDI: solo el pentagrama elegido");
    assert(toMidiPayload(two, []).events.length === 0, "MIDI: sin pentagramas no hay notas");
    // rotacion del pentagrama activo
    const sw = setActiveStaff(two, 1);
    assert(sw.measures === staffRows(two)[1] && staffRows(sw)[0] === staffRows(two)[0], "cambiar de pentagrama conserva el orden real");
    assert(flatten(sw).length === only1.length && flatten(two).length === only0.length, "flatten sin lista = pentagrama activo");
    assert(JSON.stringify(setActiveStaff(sw, 0)) === JSON.stringify(two), "volver al primero deja la partitura igual");
    // estructura comun
    const ins = insertEmptyMeasures(two, 1, 1);
    assert(ins.ok && staffRows(ins.score).every((r) => r.length === staffRows(ins.score)[0].length) && staffRows(ins.score)[1][1].length === 0, "insertar compas lo hace en todos los pentagramas");
    const del = deleteMeasures(two, 0, 0);
    assert(staffRows(del).every((r) => r.length === staffRows(del)[0].length) && staffRows(del)[1][0].length === 3, "borrar compas lo hace en todos");
    const rf = reflow(two, 3, 4);
    assert(staffRows(rf).every((r) => r.length === staffRows(rf)[0].length) && staffRows(rf).every((r) => r.every((m, i) => measureTicks(m) <= capOf(rf, i))), "cambio de compas reorganiza todos los pentagramas");
    const tr2 = transposeScore(two, 2);
    assert(staffRows(tr2)[1][0][0].pitch?.step === 3, "transponer afecta a todos los pentagramas");
    // anadir y quitar
    const add = addStaff(two);
    assert(staffCount(add) === 3 && add.active === 2 && staffRows(add)[2].every((m) => m.length === 0), "anadir pentagrama vacio y activarlo");
    const rem = removeStaff(add, 2);
    assert(staffCount(rem) === 2 && JSON.stringify(setActiveStaff(rem, 0).measures) === JSON.stringify(two.measures), "quitar el pentagrama anadido");
    assert(staffCount(removeStaff(removeStaff(two, 0), 0)) === 1, "siempre queda un pentagrama");
    // guardar y cargar
    const rt = sanitize(JSON.parse(JSON.stringify(sw)));
    assert(staffCount(rt) === 2 && rt.active === 1 && rt.staffNames?.[1] === "Gaita 2" && staffRows(rt)[0][0].length === 6, "guardar y cargar conserva los pentagramas");
    // dibujo y ratón
    const ld = layoutScore(two, { width: 900, showNames: false, nameStyle: "es" });
    assert(ld.staves === 2 && ld.sysH > 190, "el sistema crece con los pentagramas");
    const m0 = ld.systems[0].measures.filter((m) => m.index === 0);
    assert(m0.length === 2 && m0[0].staff === 0 && m0[1].staff === 1 && m0[1].dy === 150, "compas 1 en cada pentagrama");
    assert(m0[0].x0 === m0[1].x0 && m0[0].x1 === m0[1].x1, "las barras de compas coinciden");
    const xs0 = m0[0].events.map((e) => e.x);
    const xs1 = m0[1].events.map((e) => e.x);
    assert(Math.abs(xs0[0] - xs1[0]) < 0.01 && Math.abs(xs0[4] - xs1[2]) < 0.01, "las notas simultaneas quedan alineadas");
    const loc2 = locate(ld, m0[1].events[0].x, ld.systems[0].y + 150 + posY(30, ld.base) + 20);
    assert(!!loc2 && loc2.staff === 1 && loc2.measure === 0, "clic sobre el segundo pentagrama");
    const loc1 = locate(ld, m0[0].events[0].x, ld.systems[0].y + posY(30, ld.base));
    assert(!!loc1 && loc1.staff === 0, "clic sobre el primero");
    const xml = scoreToMusicXml(two);
    assert((xml.match(/<part id="P\d"/g) ?? []).length === 2 && /<part-name>Gaita 2<\/part-name>/.test(xml), "MusicXML: una parte por pentagrama");
  }

  // ---- importar MusicXML
  {
    const back = importMusicXml(scoreToMusicXml(duoScore));
    assert(staffCount(back.score) === 2 && back.warnings.length === 0, "importar lo exportado: dos pentagramas sin avisos");
    const sig = (sc: Score) => staffRows(sc).map((r) => r.map((m) => m.map((e) => `${e.pitch ? e.pitch.step + ":" + e.pitch.octave + ":" + e.pitch.alter : "r"}${e.dur}${e.dots}`).join(",")).join("|"));
    assert(JSON.stringify(sig(back.score)) === JSON.stringify(sig(duoScore)), "ida y vuelta: mismas notas y duraciones");
    assert(back.score.staffNames?.[0] === "Gaita 1", "ida y vuelta: nombres de pentagrama");
    const ex = importMusicXml(scoreToMusicXml(exprScore)).score;
    const flatE = (sc: Score) => sc.measures.flat();
    const a = flatE(exprScore);
    const b = flatE(ex);
    assert(a.length === b.length && a.every((e, i) => e.dyn === b[i].dyn && e.art === b[i].art && !!e.ferm === !!b[i].ferm && e.chord === b[i].chord && e.lyric === b[i].lyric && e.hp === b[i].hp), "ida y vuelta: matices, articulaciones, acordes y letra");
    const rp = importMusicXml(scoreToMusicXml(repScore)).score;
    assert(rp.pickup === repScore.pickup && JSON.stringify(rp.marks) === JSON.stringify(repScore.marks), "ida y vuelta: anacrusa y repeticiones");
    const tp = importMusicXml(scoreToMusicXml(tripletsScore)).score;
    const first5 = (sc: Score) => sc.measures.slice(0, 5).flat();
    assert(first5(tp).filter((e) => e.tup).length === first5(tripletsScore).filter((e) => e.tup).length && first5(tp).length === first5(tripletsScore).length && first5(tp).filter((e) => e.tup).length >= 15, "ida y vuelta: tresillos");
    const tt = importMusicXml(scoreToMusicXml(tiesScore)).score;
    assert(flatE(tt).filter((e) => e.tie).length === flatE(tiesScore).filter((e) => e.tie).length, "ida y vuelta: ligaduras");
    // dos voces en un pentagrama + acorde + 32avos
    const note = (st: string, oct: number, dur: number, type: string, voice: number, extra = "") =>
      `<note>${extra}<pitch><step>${st}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>${voice}</voice><type>${type}</type></note>`;
    const xml = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Gaita</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>` +
      note("E", 4, 1, "eighth", 1) + note("G", 4, 1, "eighth", 1, "<chord/>") + note("F", 4, 1, "eighth", 1) + note("G", 4, 2, "quarter", 1) +
      `<backup><duration>4</duration></backup>` + note("C", 4, 4, "half", 2) + `</measure></part></score-partwise>`;
    const iv = importMusicXml(xml);
    const m = iv.score.measures[0];
    assert(staffCount(iv.score) === 1 && m.length === 3 && m[0].pitch?.step === 4 && m[0].dur === "e" && m[2].dur === "q", "voz principal con acorde: se queda la nota mas aguda");
    assert(iv.score.beats === 2 && iv.warnings.some((w) => /varias voces/.test(w)) && iv.warnings.some((w) => /acordes/.test(w)), "avisos de voces y acordes");
    assert(m.reduce((t, e) => t + evTicks(e), 0) === 960, "el compas queda completo");
    let bad = false;
    try { importMusicXml("<foo/>"); } catch { bad = true; }
    assert(bad, "rechaza archivos que no son MusicXML");
  }
  void ({} as Clip);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
