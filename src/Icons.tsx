import { GLYPHS } from "./glyphs";
import { Dur } from "./model";

/** Icono a partir de un glifo musical. */
export function GlyphIcon({ g, h = 22, box }: { g: string; h?: number; box?: number }) {
  const bb = GLYPHS[g].bb;
  if (box) {
    // cuadro fijo (en espacios de pauta) centrado en el glifo: conserva el tamano relativo entre signos
    const cx = (bb[0] + bb[2]) / 2;
    const cy = (bb[1] + bb[3]) / 2;
    return (
      <svg viewBox={`${cx - box / 2} ${cy - box / 2} ${box} ${box}`} height={h} width={h} fill="currentColor" aria-hidden="true">
        <path d={GLYPHS[g].d} />
      </svg>
    );
  }
  const pad = 0.15;
  const w = bb[2] - bb[0] + 2 * pad;
  const hh = bb[3] - bb[1] + 2 * pad;
  return (
    <svg viewBox={`${bb[0] - pad} ${bb[1] - pad} ${w} ${hh}`} height={h} width={(h * w) / hh} fill="currentColor" aria-hidden="true">
      <path d={GLYPHS[g].d} />
    </svg>
  );
}

/** Icono de figura (redonda, blanca, negra, corchea, semicorchea). */
export function DurIcon({ dur, h = 26 }: { dur: Dur; h?: number }) {
  const head = dur === "w" ? "noteheadWhole" : dur === "h" ? "noteheadHalf" : "noteheadBlack";
  const hw = GLYPHS[head].bb[2];
  const tip = dur === "s" ? -4.4 : -3.5;
  const stemX = hw - 0.06;
  const flag = dur === "e" ? "flag8thUp" : dur === "s" ? "flag16thUp" : null;
  const top = dur === "w" ? -0.7 : tip - 0.1;
  const vbw = hw + (flag ? 1.25 : 0.2) + 0.2;
  const vbh = 0.7 - top;
  return (
    <svg viewBox={`-0.1 ${top} ${vbw} ${vbh}`} height={h} width={(h * vbw) / vbh} fill="currentColor" aria-hidden="true">
      <path d={GLYPHS[head].d} />
      {dur !== "w" && <line x1={stemX} y1={-0.17} x2={stemX} y2={tip} stroke="currentColor" strokeWidth={0.12} />}
      {flag && <path d={GLYPHS[flag].d} transform={`translate(${stemX - 0.06} ${tip})`} />}
    </svg>
  );
}

export function DotIcon({ h = 26 }: { h?: number }) {
  return (
    <svg viewBox="0 0 4 4" height={h * 0.5} width={h * 0.5} fill="currentColor" aria-hidden="true">
      <circle cx="2" cy="2" r="1.4" />
    </svg>
  );
}

export function TieIcon({ h = 26 }: { h?: number }) {
  return (
    <svg viewBox="0 0 28 14" height={h * 0.55} width={h * 0.55 * 2} fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M3 4 C 8 13, 20 13, 25 4" strokeWidth="2" strokeLinecap="round" />
      <circle cx="3" cy="3" r="2" fill="currentColor" stroke="none" />
      <circle cx="25" cy="3" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Iconos de la barra superior (trazo, 24x24). */
type IP = { h?: number };
const Ico = ({ h = 22, children }: IP & { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" width={h} height={h} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const NewIcon = (p: IP) => (
  <Ico {...p}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M12 11v6M9 14h6" /></Ico>
);
export const OpenIcon = (p: IP) => (
  <Ico {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H7l-4 8z" /><path d="M3 17l4-7h15l-3.5 8a2 2 0 0 1-1.9 1.2H5a2 2 0 0 1-2-2z" /></Ico>
);
export const SaveIcon = (p: IP) => (
  <Ico {...p}><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v5h8V3" /><rect x="7" y="13" width="10" height="8" rx="1" /></Ico>
);
export const SaveAsIcon = (p: IP) => (
  <Ico {...p}><path d="M12 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l3 3v4" /><path d="M7 3v5h8V3" /><path d="M14 21l1-4 6-6 3 3-6 6z" transform="translate(-2 0) scale(.9)" /></Ico>
);
export const ExportIcon = (p: IP) => (
  <Ico {...p}><path d="M12 15V3" /><path d="M8 7l4-4 4 4" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></Ico>
);
export const UndoIcon = (p: IP) => (
  <Ico {...p}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Ico>
);
export const RedoIcon = (p: IP) => (
  <Ico {...p}><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></Ico>
);
export const KeysIcon = (p: IP) => (
  <Ico {...p}><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></Ico>
);
export const InfoIcon = (p: IP) => (
  <Ico {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v6" /><path d="M12 7.5h.01" /></Ico>
);
export const HelpIcon = (p: IP) => (
  <Ico {...p}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8" /><path d="M12 17h.01" /></Ico>
);
