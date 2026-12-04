import { memo, useMemo } from "react";
import { GLYPHS } from "./glyphs";
import { Layout, Loc, Prim, STAFF_TOP, SP, SYS_H, SystemLayout, locate } from "./layout";

const INK = "#1b1b1f";
const NAME_INK = "#3a3a42";
const SEL = "#1a6dff";
const PLAY = "#e8590c";

function colorOf(p: Prim, sel: number | null, playing: number | null) {
  if (p.ev === undefined) return INK;
  if (p.ev === playing) return PLAY;
  if (p.ev === sel) return SEL;
  return p.t === "text" ? NAME_INK : INK;
}

function El({ p, sel, playing }: { p: Prim; sel: number | null; playing: number | null }) {
  const c = colorOf(p, sel, playing);
  switch (p.t) {
    case "line":
      return <line x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={c} strokeWidth={p.w} />;
    case "glyph":
      return <path d={GLYPHS[p.g].d} fill={c} transform={`translate(${p.x} ${p.y}) scale(${SP * (p.k ?? 1)})`} />;
    case "circle":
      return <circle cx={p.cx} cy={p.cy} r={p.r} fill={c} />;
    case "path":
      return <path d={p.d} fill={c} />;
    case "text":
      return (
        <text
          x={p.x}
          y={p.y}
          fontSize={p.size}
          fontWeight={p.bold ? 700 : 400}
          textAnchor={p.anchor}
          fill={c}
          fontFamily="Helvetica, Arial, sans-serif"
        >
          {p.s}
        </text>
      );
  }
}

const SystemView = memo(function SystemView({
  s,
  sel,
  playing,
}: {
  s: SystemLayout;
  sel: number | null;
  playing: number | null;
}) {
  return (
    <g transform={`translate(0 ${s.y})`}>
      {s.prims.map((p, i) => (
        <El key={i} p={p} sel={sel} playing={playing} />
      ))}
    </g>
  );
});

interface Props {
  layout: Layout;
  zoom: number;
  sel: number | null;
  playing: number | null;
  ghost: { x: number; y: number } | null;
  caret?: { x: number; y: number } | null;
  msel?: { a: number; b: number } | null;
  /** Pentagrama que se edita (el que lleva la seleccion de compases). */
  staff?: number;
  onClick: (loc: Loc | null, shift: boolean) => void;
  onHover: (loc: Loc | null) => void;
}

export function ScoreView({ layout, zoom, sel, playing, ghost, caret, msel, staff = 0, onClick, onHover }: Props) {
  const toLoc = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return locate(layout, (e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom);
  };

  // sistema que contiene cada id resaltado: solo ese sistema se vuelve a pintar
  const owner = useMemo(() => {
    const map = new Map<number, number>();
    layout.systems.forEach((s, si) => s.measures.forEach((m) => m.events.forEach((e) => map.set(e.id, si))));
    return map;
  }, [layout]);

  const headW = GLYPHS.noteheadBlack.bb[2] * SP;

  return (
    <svg
      width={layout.width * zoom}
      height={layout.height * zoom}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      onClick={(e) => onClick(toLoc(e), e.shiftKey)}
      onMouseMove={(e) => onHover(toLoc(e))}
      onMouseLeave={() => onHover(null)}
      style={{ display: "block", cursor: "crosshair" }}
      role="img"
      aria-label="Partitura"
    >
      {layout.header.map((p, i) => (
        <El key={"h" + i} p={p} sel={null} playing={null} />
      ))}
      {layout.systems.map((s, si) => (
        <SystemView
          key={si}
          s={s}
          sel={sel !== null && owner.get(sel) === si ? sel : null}
          playing={playing !== null && owner.get(playing) === si ? playing : null}
        />
      ))}
      {[sel, playing].map((id, k) => {
        if (id === null) return null;
        const si = owner.get(id);
        if (si === undefined) return null;
        const s = layout.systems[si];
        const mm = s.measures.find((m) => m.events.some((x) => x.id === id));
        const e = mm?.events.find((x) => x.id === id);
        if (!mm || !e) return null;
        return (
          <rect
            key={k}
            x={e.x - 16}
            y={s.y + mm.dy + STAFF_TOP - 24}
            width={32}
            height={SYS_H - STAFF_TOP - 20}
            rx={6}
            fill={k === 1 ? PLAY : SEL}
            opacity={0.07}
            pointerEvents="none"
          />
        );
      })}
      {msel &&
        layout.systems.flatMap((sys, si) =>
          sys.measures
            .filter((m) => m.staff === staff && m.index >= Math.min(msel.a, msel.b) && m.index <= Math.max(msel.a, msel.b))
            .map((m) => (
              <rect
                key={`ms${si}-${m.index}`}
                x={m.x0}
                y={sys.y + m.dy + STAFF_TOP - 30}
                width={m.x1 - m.x0}
                height={130}
                rx={4}
                fill={SEL}
                opacity={0.13}
                pointerEvents="none"
              />
            )),
        )}
      {caret && (
        <line
          className="caret"
          x1={caret.x}
          x2={caret.x}
          y1={caret.y + STAFF_TOP - 14}
          y2={caret.y + STAFF_TOP + 54}
          stroke={SEL}
          strokeWidth={2}
          strokeLinecap="round"
          pointerEvents="none"
        />
      )}
      {ghost && (
        <path
          d={GLYPHS.noteheadBlack.d}
          transform={`translate(${ghost.x - headW / 2} ${ghost.y}) scale(${SP})`}
          fill={SEL}
          opacity={0.35}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}
