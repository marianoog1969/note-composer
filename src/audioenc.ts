// Codificacion de audio: WAV (PCM 16 bits) y MP3 (lamejs).

import { Mp3Encoder } from "@breezystack/lamejs";

/** Muestras en coordenadas enteras de 16 bits, normalizadas a un pico de ~0,9. */
function toInt16(buf: AudioBuffer): Int16Array {
  const ch = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  const k = peak > 0 ? 0.9 / peak : 1;
  const out = new Int16Array(ch.length);
  for (let i = 0; i < ch.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(ch[i] * k * 32767)));
  return out;
}

export function audioBufferToWav(buf: AudioBuffer): Uint8Array {
  const pcm = toInt16(buf);
  const bytes = pcm.length * 2;
  const out = new DataView(new ArrayBuffer(44 + bytes));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  out.setUint32(4, 36 + bytes, true);
  str(8, "WAVE");
  str(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); // PCM
  out.setUint16(22, 1, true); // mono
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  str(36, "data");
  out.setUint32(40, bytes, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, v, true));
  return new Uint8Array(out.buffer);
}

export function audioBufferToMp3(buf: AudioBuffer, kbps = 128): Uint8Array {
  const pcm = toInt16(buf);
  const enc = new Mp3Encoder(1, buf.sampleRate, kbps);
  const parts: Uint8Array[] = [];
  const block = 1152 * 10;
  for (let i = 0; i < pcm.length; i += block) {
    const chunk = enc.encodeBuffer(pcm.subarray(i, i + block));
    if (chunk.length) parts.push(new Uint8Array(chunk));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
