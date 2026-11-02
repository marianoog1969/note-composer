// Lector minimo de SoundFont 2 (.sf2): presets -> muestras PCM por nota. Sin dependencias.

export interface Sf2Preset {
  name: string;
  bank: number;
  preset: number;
  idx: number;
}
export interface Sf2 {
  presets: Sf2Preset[];
  /** Genera la muestra (mono, a `rate`) de una nota midi para un preset, o null si no hay zona. */
  render(presetIdx: number, midi: number, rate: number): Float32Array | null;
}

interface Gen {
  oper: number;
  lo: number;
  hi: number;
  amt: number; // int16
}

const str = (v: DataView, o: number, n: number) => {
  let s = "";
  for (let i = 0; i < n; i++) {
    const c = v.getUint8(o + i);
    if (!c) break;
    s += String.fromCharCode(c);
  }
  return s;
};

export function parseSf2(buf: ArrayBuffer): Sf2 {
  const v = new DataView(buf);
  if (buf.byteLength < 12 || str(v, 0, 4) !== "RIFF" || str(v, 8, 4) !== "sfbk") throw new Error("No es un archivo SoundFont 2 (.sf2)");
  const chunks: Record<string, { o: number; n: number }> = {};
  const walk = (start: number, end: number) => {
    let p = start;
    while (p + 8 <= end) {
      const id = str(v, p, 4);
      const n = v.getUint32(p + 4, true);
      if (id === "LIST") walk(p + 12, Math.min(end, p + 8 + n));
      else chunks[id] = { o: p + 8, n };
      p += 8 + n + (n & 1);
    }
  };
  walk(12, buf.byteLength);
  for (const k of ["smpl", "phdr", "pbag", "pgen", "inst", "ibag", "igen", "shdr"]) if (!chunks[k]) throw new Error("SoundFont incompleto (falta " + k + ")");
  if (chunks.smpl.n < 2) throw new Error("SoundFont sin muestras (¿formato .sf3 comprimido?)");

  const table = <T,>(k: string, size: number, f: (o: number) => T): T[] => {
    const c = chunks[k];
    const out: T[] = [];
    for (let i = 0; i + size <= c.n; i += size) out.push(f(c.o + i));
    return out;
  };
  const phdr = table("phdr", 38, (o) => ({ name: str(v, o, 20), preset: v.getUint16(o + 20, true), bank: v.getUint16(o + 22, true), bag: v.getUint16(o + 24, true) }));
  const pbag = table("pbag", 4, (o) => v.getUint16(o, true));
  const inst = table("inst", 22, (o) => ({ name: str(v, o, 20), bag: v.getUint16(o + 20, true) }));
  const ibag = table("ibag", 4, (o) => v.getUint16(o, true));
  const gen = (o: number): Gen => ({ oper: v.getUint16(o, true), lo: v.getUint8(o + 2), hi: v.getUint8(o + 3), amt: v.getInt16(o + 2, true) });
  const pgen = table("pgen", 4, gen);
  const igen = table("igen", 4, gen);
  const shdr = table("shdr", 46, (o) => ({
    start: v.getUint32(o + 20, true),
    end: v.getUint32(o + 24, true),
    ls: v.getUint32(o + 28, true),
    le: v.getUint32(o + 32, true),
    rate: v.getUint32(o + 36, true),
    pitch: v.getUint8(o + 40),
    corr: v.getInt8(o + 41),
    type: v.getUint16(o + 44, true),
  }));
  const nSamples = Math.floor(chunks.smpl.n / 2);

  const presets: Sf2Preset[] = phdr.slice(0, -1).map((p, idx) => ({ name: p.name || `Preset ${p.preset}`, bank: p.bank, preset: p.preset, idx }));

  /** Zonas (lista de generadores) de [bagStart, bagEnd) */
  const zones = (bags: number[], gens: Gen[], b0: number, b1: number): Gen[][] => {
    const out: Gen[][] = [];
    for (let b = b0; b < b1 && b + 1 < bags.length; b++) out.push(gens.slice(bags[b], bags[b + 1]));
    return out;
  };
  const get = (z: Gen[], oper: number) => z.find((g) => g.oper === oper);
  const inRange = (z: Gen[], oper: number, x: number) => {
    const g = get(z, oper);
    return !g || (x >= g.lo && x <= g.hi);
  };

  const render = (pi: number, midi: number, rate: number): Float32Array | null => {
    const ph = phdr[pi];
    if (!ph) return null;
    const pz = zones(pbag, pgen, ph.bag, phdr[pi + 1].bag);
    const pGlobal = pz.length && !get(pz[0], 41) ? pz[0] : [];
    for (const z of pz) {
      const ii = get(z, 41);
      if (!ii || !inRange(z, 43, midi) || !inRange(z, 44, 100)) continue;
      const ins = inst[ii.amt];
      if (!ins) continue;
      const iz = zones(ibag, igen, ins.bag, inst[ii.amt + 1]?.bag ?? ibag.length - 1);
      const iGlobal = iz.length && !get(iz[0], 53) ? iz[0] : [];
      for (const q of iz) {
        const sid = get(q, 53);
        if (!sid || !inRange(q, 43, midi) || !inRange(q, 44, 100)) continue;
        const sh = shdr[sid.amt];
        if (!sh || (sh.type & 0x8000) || sh.end <= sh.start || sh.end > nSamples) continue;
        const val = (oper: number, d: number) => (get(q, oper) ?? get(iGlobal, oper))?.amt ?? d;
        const root = (() => {
          const o = val(58, -1);
          return o >= 0 && o <= 127 ? o : sh.pitch === 255 ? 60 : sh.pitch;
        })();
        const cents = val(51, 0) * 100 + val(52, 0) + sh.corr + (get(z, 51)?.amt ?? get(pGlobal, 51)?.amt ?? 0) * 100 + (get(z, 52)?.amt ?? get(pGlobal, 52)?.amt ?? 0);
        const mode = val(54, 0) & 3;
        const looped = (mode === 1 || mode === 3) && sh.le > sh.ls + 8 && sh.le <= sh.end;
        const step = (sh.rate / rate) * Math.pow(2, (midi - root) / 12 + cents / 1200);
        const srcLen = sh.end - sh.start;
        const outLen = looped ? Math.round(4 * rate) : Math.min(Math.floor(srcLen / step), Math.round(6 * rate));
        if (outLen < 16) continue;
        const out = new Float32Array(outLen);
        const s = (i: number) => v.getInt16(chunks.smpl.o + i * 2, true) / 32768;
        const ls = sh.ls - sh.start;
        const le = sh.le - sh.start;
        for (let i = 0; i < outLen; i++) {
          let pos = i * step;
          if (looped && pos >= le) pos = ls + ((pos - ls) % (le - ls));
          const i0 = Math.floor(pos);
          if (i0 >= srcLen - 1) break;
          const f = pos - i0;
          out[i] = s(sh.start + i0) * (1 - f) + s(sh.start + i0 + 1) * f;
        }
        const fade = Math.min(outLen >> 2, Math.round(0.03 * rate));
        for (let i = 0; i < fade; i++) out[outLen - 1 - i] *= i / fade;
        return out;
      }
    }
    return null;
  };

  return { presets, render };
}
