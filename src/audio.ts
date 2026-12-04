// Reproduccion y render de audio: sintetizador interno (Web Audio) o instrumentos con muestras.

import { DEFAULT_LEVEL, PPQ, Score, evTicks, flattenPlay, midiOf } from "./model";
import { Bank, DEFAULT_INSTRUMENT, Instrument, getBank, loadInstrument, pickSample } from "./sampler";

const SYNTH_IMAG = new Float32Array([0, 1, 0.55, 0.3, 0.16, 0.09, 0.05, 0.03]);
const makeWave = (ctx: BaseAudioContext) => ctx.createPeriodicWave(new Float32Array(SYNTH_IMAG.length), SYNTH_IMAG);

/** Una nota: con muestras si hay banco; si no, con el sintetizador. */
function voice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  wave: PeriodicWave | null,
  bank: Bank | null,
  midi: number,
  t: number,
  dur: number,
  vel = DEFAULT_LEVEL,
) {
  const m = 0.35 + 0.65 * (vel / DEFAULT_LEVEL); // 1 = mezzoforte
  const g = ctx.createGain();
  g.connect(dest);
  const end = t + dur;
  const sample = bank ? pickSample(bank, midi) : null;
  if (sample) {
    const src = ctx.createBufferSource();
    src.buffer = sample.buf;
    src.playbackRate.value = sample.rate;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.75 * m, t + 0.004);
    g.gain.setValueAtTime(0.75 * m, Math.max(t + 0.01, end - 0.01));
    g.gain.linearRampToValueAtTime(0.0001, end + 0.14); // el final de la nota no se corta de golpe
    src.connect(g);
    src.start(t);
    src.stop(end + 0.16);
    return;
  }
  const o = ctx.createOscillator();
  if (wave) o.setPeriodicWave(wave);
  o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
  const e = t + dur * 0.96;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.27 * m, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.1 * m, t + Math.max(0.05, Math.min(0.6, dur * 0.8)));
  g.gain.exponentialRampToValueAtTime(0.0001, e + 0.07);
  o.connect(g);
  o.start(t);
  o.stop(e + 0.1);
}

export class Player {
  private ctx: AudioContext | null = null;
  private wave: PeriodicWave | null = null;
  private timers: number[] = [];
  playing = false;
  instrument: Instrument = DEFAULT_INSTRUMENT;

  private ensure(): AudioContext {
    if (!this.ctx || this.ctx.state === "closed") {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      this.wave = makeWave(this.ctx);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private bank(): Bank | null {
    return this.instrument === "synth" ? null : getBank(this.instrument);
  }

  /** Cambia de instrumento y lo carga (si hace falta). */
  async setInstrument(id: Instrument): Promise<void> {
    this.instrument = id;
    if (id !== "synth") await loadInstrument(id);
  }

  /** Suena una nota suelta (al colocarla o seleccionarla). */
  beep(midi: number, transpose = 0) {
    if (this.playing) return;
    try {
      const ctx = this.ensure();
      voice(ctx, ctx.destination, this.wave, this.bank(), midi + transpose, ctx.currentTime + 0.01, 0.6);
    } catch {
      /* sin audio disponible */
    }
  }

  play(score: Score, fromIndex: number, onNote: (id: number | null) => void, onEnd: () => void, staves?: number[]): boolean {
    const flat = flattenPlay(score, staves);
    if (!flat.length) return false;
    this.stop();
    const ctx = this.ensure();
    const bank = this.bank();
    const spt = 60 / (score.tempo * PPQ);
    const from = Math.min(Math.max(0, fromIndex), flat.length - 1);
    const base = flat[from].start;
    const t0 = ctx.currentTime + 0.08;
    this.playing = true;

    for (let i = from; i < flat.length; i++) {
      const f = flat[i];
      const t = t0 + (f.start - base) * spt;
      // las notas ligadas suenan como una sola (salvo si se empieza a mitad de la cadena)
      if (f.ev.pitch && (!f.tiedFromPrev || i === from)) voice(ctx, ctx.destination, this.wave, bank, midiOf(f.ev.pitch) + (score.transpose ?? 0), t, f.chain * spt * f.gate, f.vel);
      this.timers.push(window.setTimeout(() => onNote(f.ev.id), Math.max(0, (t - ctx.currentTime) * 1000)));
    }
    const total = (Math.max(...flat.map((f) => f.start + evTicks(f.ev))) - base) * spt;
    this.timers.push(
      window.setTimeout(() => {
        this.playing = false;
        this.timers = [];
        onNote(null);
        onEnd();
      }, (t0 - ctx.currentTime + total) * 1000 + 120),
    );
    return true;
  }

  stop() {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers = [];
    this.playing = false;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.wave = null;
    }
  }
}

export const SAMPLE_RATE = 44100;

/** Renderiza la partitura a audio (mono) sin reproducirla. */
export async function renderScore(score: Score, instrument: Instrument, staves?: number[]): Promise<AudioBuffer> {
  const flat = flattenPlay(score, staves);
  const spt = 60 / (score.tempo * PPQ);
  const total = flat.length ? Math.max(...flat.map((f) => f.start + evTicks(f.ev))) * spt : 1;
  const bank = instrument === "synth" ? null : await loadInstrument(instrument);
  const ctx = new OfflineAudioContext(1, Math.ceil((total + 1.6) * SAMPLE_RATE), SAMPLE_RATE);
  const wave = makeWave(ctx);
  for (const f of flat) {
    if (f.ev.pitch && !f.tiedFromPrev) voice(ctx, ctx.destination, wave, bank, midiOf(f.ev.pitch) + (score.transpose ?? 0), 0.05 + f.start * spt, f.chain * spt * f.gate, f.vel);
  }
  return ctx.startRendering();
}
