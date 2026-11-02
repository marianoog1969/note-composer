// Exportacion a MusicXML 3.1 (partwise): una parte, una voz. Lo abren Finale, MuseScore, Sibelius, Dorico...

import { Dur, Ev, PPQ, Score, capOf, evTicks, markOf } from "./model";

const STEPS = "CDEFGAB";
const TYPE: Record<Dur, string> = { w: "whole", h: "half", q: "quarter", e: "eighth", s: "16th" };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function scoreToMusicXml(score: Score): string {
  // se descartan los compases vacios del final (siempre sobra uno), pero se conserva al menos uno
  let last = score.measures.length - 1;
  while (last > 0 && score.measures[last].length === 0) last--;
  const measures = score.measures.slice(0, last + 1);

  const o: string[] = [];
  o.push('<?xml version="1.0" encoding="UTF-8"?>');
  o.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  o.push('<score-partwise version="3.1">');
  if (score.title.trim()) o.push(`  <work><work-title>${esc(score.title.trim())}</work-title></work>`);
  o.push('  <identification><encoding><software>Note Composer</software></encoding></identification>');
  o.push('  <part-list><score-part id="P1"><part-name>Melodía</part-name></score-part></part-list>');
  o.push('  <part id="P1">');

  let tieIn = false; // la nota anterior estaba ligada a esta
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
      o.push("        <clef><sign>G</sign><line>2</line></clef>");
      o.push("      </attributes>");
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
      if (nots.length) n.push(`        <notations>${nots.join("")}</notations>`);
      n.push("      </note>");
      o.push(n.join("\n"));
      tieIn = tieOut;
    });
    if (m.length === 0) tieIn = false;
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
  o.push("</score-partwise>");
  return o.join("\n") + "\n";
}
