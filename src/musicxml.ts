// Exportacion a MusicXML 3.1 (partwise): una parte, una voz. Lo abren Finale, MuseScore, Sibelius, Dorico...

import { CLEFS, Dur, Ev, PPQ, Score, capOf, clefOf, evTicks, markOf, staffRows } from "./model";

const STEPS = "CDEFGAB";
const TYPE: Record<Dur, string> = { w: "whole", h: "half", q: "quarter", e: "eighth", s: "16th" };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Descompone un cifrado ("Bbm7/F") en raiz, calidad y bajo; null si no se reconoce. */
function parseChord(c: string) {
  const m = /^([A-G])([#b\u266f\u266d]?)([^/]*)(?:\/([A-G])([#b\u266f\u266d]?))?$/.exec(c.trim());
  if (!m) return null;
  const alt = (a: string) => (a === "#" || a === "\u266f" ? 1 : a === "b" || a === "\u266d" ? -1 : 0);
  return { root: m[1], ralter: alt(m[2]), kind: m[3], bass: m[4], balter: alt(m[5] ?? "") };
}

export function scoreToMusicXml(score: Score): string {
  // se descartan los compases vacios del final (siempre sobra uno), pero se conserva al menos uno
  const rows = staffRows(score);
  let last = score.measures.length - 1;
  while (last > 0 && rows.every((r) => r[last].length === 0)) last--;
  const partName = (k: number) => score.staffNames?.[k]?.trim() || (rows.length > 1 ? `Pentagrama ${k + 1}` : "Melodía");

  const o: string[] = [];
  o.push('<?xml version="1.0" encoding="UTF-8"?>');
  o.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  o.push('<score-partwise version="3.1">');
  if (score.title.trim()) o.push(`  <work><work-title>${esc(score.title.trim())}</work-title></work>`);
  o.push('  <identification><encoding><software>Note Composer</software></encoding></identification>');
  o.push(`  <part-list>${rows.map((_, k) => `<score-part id="P${k + 1}"><part-name>${esc(partName(k))}</part-name></score-part>`).join("")}</part-list>`);
  rows.forEach((row, pk) => {
  const measures = row.slice(0, last + 1);
  o.push(`  <part id="P${pk + 1}">`);

  let tieIn = false; // la nota anterior estaba ligada a esta
  let wedge = false; // hay un regulador abierto
  let lyricOpen = false; // la silaba anterior terminaba en guion
  const dir = (inner: string, place = "below") => `      <direction placement="${place}"><direction-type>${inner}</direction-type></direction>`;
  measures.forEach((m, mi) => {
    const mk = markOf(score, mi);
    const prevV = mi > 0 ? markOf(score, mi - 1).volta : undefined;
    const nextV = mi + 1 < measures.length ? markOf(score, mi + 1).volta : undefined;
    o.push(`    <measure number="${score.pickup ? mi : mi + 1}"${mi === 0 && score.pickup ? ' implicit="yes"' : ""}>`);
    if (mi === 0) {
      o.push("      <attributes>");
      o.push(`        <divisions>${PPQ}</divisions>`);
      o.push(`        <key><fifths>${score.fifths}</fifths></key>`);
      o.push(`        <time><beats>${score.beats}</beats><beat-type>${score.beatType}</beat-type></time>`);
      const cf = CLEFS[clefOf(score)];
      o.push(`        <clef><sign>${cf.sign}</sign><line>${cf.line}</line></clef>`);
      if (score.transpose) {
        const oc = Math.trunc(score.transpose / 12);
        o.push(`        <transpose><chromatic>${score.transpose - oc * 12}</chromatic>${oc ? `<octave-change>${oc}</octave-change>` : ""}</transpose>`);
      }
      o.push("      </attributes>");
      if (pk === 0)
      o.push(
        `      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(score.tempo)}</per-minute></metronome></direction-type><sound tempo="${Math.round(score.tempo)}"/></direction>`,
      );
    }
    {
      const parts: string[] = [];
      if (mk.repStart) parts.push("<bar-style>heavy-light</bar-style>");
      if (mk.volta && mk.volta !== prevV) parts.push(`<ending number="${mk.volta}" type="start"/>`);
      if (mk.repStart) parts.push('<repeat direction="forward"/>');
      if (parts.length) o.push(`      <barline location="left">${parts.join("")}</barline>`);
    }
    if (m.length === 0) {
      o.push(`      <note><rest measure="yes"/><duration>${capOf(score, mi)}</duration><voice>1</voice></note>`);
    }
    m.forEach((e: Ev, i) => {
      const tupFirst = !!e.tup && m[i - 1]?.tup !== e.tup;
      const tupLast = !!e.tup && m[i + 1]?.tup !== e.tup;
      const tieOut = !!e.tie && !!e.pitch;
      // cifrado, matiz y reguladores van antes de la nota
      if (e.chord) {
        const ch = parseChord(e.chord);
        if (ch) {
          o.push(
            `      <harmony><root><root-step>${ch.root}</root-step>${ch.ralter ? `<root-alter>${ch.ralter}</root-alter>` : ""}</root><kind text="${esc(ch.kind)}">other</kind>` +
              (ch.bass ? `<bass><bass-step>${ch.bass}</bass-step>${ch.balter ? `<bass-alter>${ch.balter}</bass-alter>` : ""}</bass>` : "") +
              "</harmony>",
          );
        } else o.push(dir(`<words>${esc(e.chord)}</words>`, "above"));
      }
      if (wedge && (e.dyn || e.hp)) {
        o.push(dir('<wedge type="stop"/>'));
        wedge = false;
      }
      if (e.dyn) o.push(dir(`<dynamics><${e.dyn}/></dynamics>`));
      if (e.hp === "cresc" || e.hp === "dim") {
        o.push(dir(`<wedge type="${e.hp === "cresc" ? "crescendo" : "diminuendo"}"/>`));
        wedge = true;
      }
      const n: string[] = ["      <note>"];
      if (e.pitch) {
        const p = e.pitch;
        n.push(
          `        <pitch><step>${STEPS[p.step]}</step>${p.alter ? `<alter>${p.alter}</alter>` : ""}<octave>${p.octave}</octave></pitch>`,
        );
      } else n.push("        <rest/>");
      n.push(`        <duration>${evTicks(e)}</duration>`);
      if (e.pitch) {
        if (tieIn) n.push('        <tie type="stop"/>');
        if (tieOut) n.push('        <tie type="start"/>');
      }
      n.push("        <voice>1</voice>");
      n.push(`        <type>${TYPE[e.dur]}</type>`);
      if (e.dots) n.push("        <dot/>");
      if (e.tup) n.push("        <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>");
      const nots: string[] = [];
      if (e.pitch && tieIn) nots.push('<tied type="stop"/>');
      if (e.pitch && tieOut) nots.push('<tied type="start"/>');
      if (tupFirst) nots.push('<tuplet type="start" bracket="yes"/>');
      if (tupLast) nots.push('<tuplet type="stop"/>');
      if (e.art) nots.push(`<articulations><${{ stac: "staccato", acc: "accent", ten: "tenuto" }[e.art]}/></articulations>`);
      if (e.ferm) nots.push("<fermata/>");
      if (nots.length) n.push(`        <notations>${nots.join("")}</notations>`);
      if (e.lyric && e.pitch) {
        const hy = /-$/.test(e.lyric.trim());
        const txt = e.lyric.trim().replace(/-$/, "");
        const syl = hy ? (lyricOpen ? "middle" : "begin") : lyricOpen ? "end" : "single";
        n.push(`        <lyric number="1"><syllabic>${syl}</syllabic><text>${esc(txt)}</text></lyric>`);
        lyricOpen = hy;
      } else if (e.pitch) lyricOpen = false;
      n.push("      </note>");
      o.push(n.join("\n"));
      tieIn = tieOut;
    });
    if (m.length === 0) tieIn = false;
    if (wedge && mi === measures.length - 1) {
      o.push(dir('<wedge type="stop"/>'));
      wedge = false;
    }
    {
      const parts: string[] = [];
      if (mk.repEnd) parts.push("<bar-style>light-heavy</bar-style>");
      if (mk.volta && mk.volta !== nextV) parts.push(`<ending number="${mk.volta}" type="${mk.volta === 1 ? "stop" : "discontinue"}"/>`);
      if (mk.repEnd) parts.push('<repeat direction="backward"/>');
      if (parts.length) o.push(`      <barline location="right">${parts.join("")}</barline>`);
    }
    o.push("    </measure>");
  });
  o.push("  </part>");
  });
  o.push("</score-partwise>");
  return o.join("\n") + "\n";
}
