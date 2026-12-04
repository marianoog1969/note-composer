import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import qrImg from "./assets/donate-qr.png";
import { Player, renderScore } from "./audio";
import { audioBufferToMp3, audioBufferToWav } from "./audioenc";
import { DEFAULT_INSTRUMENT, INSTRUMENT_IDS, Instrument, bankFromSf2, isInstrument, setCustomBank } from "./sampler";
import { Sf2, parseSf2 } from "./sf2";
import { DotIcon, DurIcon, ExportIcon, GlyphIcon, HelpIcon, InfoIcon, KeysIcon, NewIcon, OpenIcon, RedoIcon, SaveAsIcon, SaveIcon, TieIcon, UndoIcon } from "./Icons";
import { Lang, STR, detectLang } from "./i18n";
import { exportMidi, isTauri, nameOf, openTextFile, saveBytes, saveText, saveTextAs, writeTextTo } from "./io";
import { scoreToMusicXml } from "./musicxml";
import { importMusicXml } from "./musicxmlimport";
import { scoreToPng, scoreToSvg } from "./svg";
import { Loc, eventPos, layoutScore } from "./layout";
import {
  CLEFS,
  CLEF_IDS,
  MAX_STAVES,
  activeOf,
  addStaff,
  allStaves,
  removeStaff,
  setActiveStaff,
  staffCount,
  staffRows,
  DYNS,
  DURS,
  TRANSPOSITIONS,
  Art,
  Clef,
  Dyn,
  clefOf,
  transposeScore,
  Dur,
  Ev,
  FlatEv,
  NameStyle,
  POS_MAX,
  POS_MIN,
  Score,
  Clip,
  capOf,
  clearMeasures,
  copyMeasures,
  deleteMeasures,
  flattenPlay,
  insertEmptyMeasures,
  markOf,
  pasteMeasures,
  toggleMark,
  emptyScore,
  endCursor,
  evTicks,
  findEvent,
  flatten,
  insertEvents,
  keyAlters,
  measureTicks,
  midiOf,
  newId,
  noteNameOct,
  pitchFromPos,
  posOf,
  reflow,
  removeEvent,
  removeTuplet,
  sanitize,
  toMidiPayload,
  toggleTie,
  updateEvent,
} from "./model";
import { scoreToPdf } from "./pdf";
import { ScoreView } from "./ScoreView";

const SCORE_KEY = "note-composer:score:v1";
const PREFS_KEY = "note-composer:prefs:v1";
const PAYPAL = "https://www.paypal.me/marianoog";
const TIME_SIGS: Array<[number, 2 | 4 | 8]> = [
  [2, 4],
  [3, 4],
  [4, 4],
  [2, 2],
  [3, 8],
  [6, 8],
  [9, 8],
  [12, 8],
];
const LETTER_STEP: Record<string, number> = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };
const DUR_KEYS: Record<string, Dur> = { "1": "s", "2": "e", "3": "q", "4": "h", "5": "w" };

interface Prefs {
  lang: Lang;
  showNames: boolean;
  nameStyle: NameStyle;
  zoom: number;
  instrument: Instrument;
}

function loadPrefs(): Prefs {
  const lang = detectLang();
  const def: Prefs = { lang, showNames: true, nameStyle: lang === "es" ? "es" : "en", zoom: 1.1, instrument: DEFAULT_INSTRUMENT };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = { ...def, ...JSON.parse(raw) };
      if (!isInstrument(p.instrument)) p.instrument = DEFAULT_INSTRUMENT;
      return p;
    }
  } catch {
    /* ignorar */
  }
  return def;
}

function loadInitial(): Score {
  try {
    const raw = localStorage.getItem(SCORE_KEY);
    if (raw) return sanitize(JSON.parse(raw));
  } catch {
    /* ignorar */
  }
  return emptyScore();
}

const clampPos = (p: number) => Math.min(POS_MAX, Math.max(POS_MIN, p));

function nearestPos(step: number, ref: number) {
  let best: number | null = null;
  for (let oct = 2; oct <= 7; oct++) {
    const p = oct * 7 + step;
    if (p < POS_MIN || p > POS_MAX) continue;
    if (best === null || Math.abs(p - ref) < Math.abs(best - ref)) best = p;
  }
  return best ?? ref;
}

export default function App() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const { lang, showNames, nameStyle, zoom, instrument } = prefs;
  const t = STR[lang];

  const [hist, setHist] = useState(() => ({ stack: [loadInitial()], i: 0 }));
  const score = hist.stack[hist.i];

  const [sel, setSel] = useState<number | null>(null);
  const [dur, setDur] = useState<Dur>("q");
  const [dots, setDots] = useState<0 | 1>(0);
  const [restMode, setRestMode] = useState(false);
  const [tripletMode, setTripletMode] = useState(false);
  const [acc, setAcc] = useState<-1 | 0 | 1 | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hover, setHover] = useState<Loc | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [panels, setPanels] = useState<{ left: boolean; right: boolean }>(() => {
    try {
      const raw = localStorage.getItem("note-composer:panels:v1");
      if (raw) {
        const o = JSON.parse(raw);
        return { left: o.left !== false, right: o.right !== false };
      }
    } catch {
      /* sin almacenamiento */
    }
    const wide = window.innerWidth >= 1100; // en ventanas estrechas arrancan plegados
    return { left: true, right: wide };
  });
  const leftOpen = panels.left;
  const rightOpen = panels.right;
  const togglePanel = (side: "left" | "right") =>
    setPanels((p) => {
      const n = { ...p, [side]: !p[side] };
      try {
        localStorage.setItem("note-composer:panels:v1", JSON.stringify(n));
      } catch {
        /* sin almacenamiento */
      }
      return n;
    });
  const [boxW, setBoxW] = useState(960);

  const scrollRef = useRef<HTMLDivElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const playerRef = useRef<Player | null>(null);
  if (!playerRef.current) playerRef.current = new Player();
  const player = playerRef.current;

  // ---------------------------------------------------------------- persistencia
  useEffect(() => {
    try {
      localStorage.setItem(SCORE_KEY, JSON.stringify(score));
    } catch {
      /* sin almacenamiento */
    }
  }, [score]);
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* sin almacenamiento */
    }
  }, [prefs]);
  useEffect(() => () => player.stop(), [player]);
  // instrumento: se carga en segundo plano; mientras tanto suena el sintetizador
  const [loadingInst, setLoadingInst] = useState(false);
  useEffect(() => {
    let alive = true;
    player.instrument = instrument;
    if (instrument === "synth") {
      setLoadingInst(false);
      return;
    }
    setLoadingInst(true);
    player
      .setInstrument(instrument)
      .catch(() => {
        if (alive) {
          player.instrument = "synth";
          flash(t.instError, true);
        }
      })
      .finally(() => alive && setLoadingInst(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instrument]);

  // SoundFont propio (.sf2): se lee en el navegador/webview; no se guarda entre sesiones
  const [sf, setSf] = useState<{ name: string; data: Sf2; preset: number } | null>(null);
  const useSfPreset = (data: Sf2, preset: number) => {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    setCustomBank(bankFromSf2(data, preset, ctx));
  };
  const loadSf2 = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".sf2";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        setLoadingInst(true);
        const data = parseSf2(await f.arrayBuffer());
        const preset = Math.max(0, data.presets.findIndex((p) => p.bank === 0 && p.preset === 0));
        useSfPreset(data, preset);
        setSf({ name: f.name, data, preset });
        setPref("instrument", "custom");
        player.instrument = "custom";
      } catch (e) {
        flash(`${t.sfBad} ${(e as Error).message}`, true);
      } finally {
        setLoadingInst(false);
      }
    };
    input.click();
  };
  const changeSfPreset = (preset: number) => {
    if (!sf) return;
    try {
      useSfPreset(sf.data, preset);
      setSf({ ...sf, preset });
    } catch (e) {
      flash(`${t.sfBad} ${(e as Error).message}`, true);
    }
  };

  const setPref = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v }));

  // ---------------------------------------------------------------- tamaño disponible
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(Math.max(400, el.clientWidth - 48)));
    ro.observe(el);
    setBoxW(Math.max(400, el.clientWidth - 48));
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(
    () => layoutScore(score, { width: boxW / zoom, showNames, nameStyle }),
    [score, boxW, zoom, showNames, nameStyle],
  );

  // ---------------------------------------------------------------- historial
  const commit = useCallback((next: Score, replace = false) => {
    setHist((h) => {
      const base = replace ? h.stack.slice(0, h.i) : h.stack.slice(0, h.i + 1);
      const stack = [...base, next].slice(-100);
      return { stack, i: stack.length - 1 };
    });
  }, []);
  const undo = () => setHist((h) => (h.i > 0 ? { ...h, i: h.i - 1 } : h));
  const redo = () => setHist((h) => (h.i < h.stack.length - 1 ? { ...h, i: h.i + 1 } : h));

  const flash = (text: string, err = false) => {
    setMsg({ text, err });
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setMsg(null), 4200);
  };

  // ---------------------------------------------------------------- archivo, cambios y autoguardado
  const [file, setFile] = useState<{ path: string | null; name: string | null }>({ path: null, name: null });
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [markTick, setMarkTick] = useState(0);
  const markRef = useRef(false); // "lo que hay ahora es lo guardado" (tras abrir o crear)
  const [dlg, setDlg] = useState<{ run: () => void | Promise<void> } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [msel, setMsel] = useState<{ a: number; b: number } | null>(null);
  const clipRef = useRef<Clip | null>(null);
  const [hasClip, setHasClip] = useState(false);
  // pentagramas que NO suenan (los demas suenan); se reinicia al cambiar su numero
  const [muted, setMuted] = useState<number[]>([]);
  // el pentagrama activo no cuenta como cambio del documento
  const json = useMemo(() => JSON.stringify(setActiveStaff(score, 0)), [score]);
  const hasNotes = staffRows(score).some((r) => r.some((m) => m.length > 0));
  const needsSave = json !== savedJson && (hasNotes || savedJson !== null);
  const ser = (sc: Score) => JSON.stringify(sc, null, 1);
  const fileLabel = file.name ?? t.untitled;
  const filters = [{ name: "Note Composer", extensions: ["ncomp", "json"] }];

  useEffect(() => {
    if (markRef.current) {
      markRef.current = false;
      setSavedJson(json);
      return;
    }
    if (!file.path || json === savedJson || !isTauri()) return;
    const path = file.path;
    const id = window.setTimeout(() => {
      writeTextTo(path, ser(score))
        .then(() => setSavedJson(json))
        .catch((err) => flash(`${t.saveError} ${String(err)}`, true));
    }, 900);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [json, markTick, file.path]);

  useEffect(() => {
    document.title = `${needsSave ? "• " : ""}${fileLabel} — ${t.appName}`;
  }, [needsSave, fileLabel, t.appName]);

  // cierre de la ventana con cambios sin guardar
  const liveRef = useRef<{ needsSave: boolean; path: string | null; text: () => string }>({ needsSave, path: file.path, text: () => "" });
  liveRef.current = { needsSave, path: file.path, text: () => ser(score) };
  useEffect(() => {
    if (!isTauri()) {
      const h = (e: BeforeUnloadEvent) => {
        if (liveRef.current.needsSave) {
          e.preventDefault();
          e.returnValue = "";
        }
      };
      window.addEventListener("beforeunload", h);
      return () => window.removeEventListener("beforeunload", h);
    }
    let un: (() => void) | undefined;
    let dead = false;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      const u = await w.onCloseRequested(async (ev) => {
        const st = liveRef.current;
        if (!st.needsSave) return;
        if (st.path) {
          try {
            await writeTextTo(st.path, st.text()); // con archivo asignado se guarda solo
            return;
          } catch {
            /* si falla, se pregunta */
          }
        }
        ev.preventDefault();
        setDlg({ run: () => void w.destroy() });
      });
      if (dead) u();
      else un = u;
    })();
    return () => {
      dead = true;
      un?.();
    };
  }, []);
  const fmtBeats = (ticks: number) => (ticks / 480).toLocaleString(lang, { maximumFractionDigits: 2 });

  // ---------------------------------------------------------------- seleccion
  const selPos = findEvent(score, sel);
  const selEv: Ev | null = selPos ? score.measures[selPos.m][selPos.i] : null;
  const beatOfSel = selPos ? score.measures[selPos.m].slice(0, selPos.i).reduce((a, e) => a + evTicks(e), 0) : 0;
  useEffect(() => {
    if (sel !== null && !selPos) setSel(null);
  }, [sel, selPos]);

  // expresion: matices, reguladores, articulaciones, acorde y letra de la nota seleccionada
  const setField = (patch: Partial<Ev>) => {
    if (selEv) applyUpdate(selEv.id, (e) => ({ ...e, ...patch }));
  };
  const toggleDyn = (d: Dyn) => setField({ dyn: selEv?.dyn === d ? undefined : d });
  const toggleHp = (h: "cresc" | "dim" | "stop") => setField({ hp: selEv?.hp === h ? undefined : h });
  const toggleArt = (a: Art) => setField({ art: selEv?.art === a ? undefined : a });
  const lyricFocus = useRef(false);
  const nextNoteId = (id: number) => {
    const fl = flatten(score);
    const k = fl.findIndex((f) => f.ev.id === id);
    return fl.slice(k + 1).find((f) => f.ev.pitch)?.ev.id ?? null;
  };

  const select = (id: number | null) => {
    setSel(id);
    if (id === null) return;
    const f = findEvent(score, id);
    if (!f) return;
    const ev = score.measures[f.m][f.i];
    setDur(ev.dur);
    setDots(ev.dots);
    if (ev.pitch) player.beep(midiOf(ev.pitch), score.transpose ?? 0);
  };

  useEffect(() => {
    if (lyricFocus.current && sel !== null) {
      lyricFocus.current = false;
      window.setTimeout(() => document.getElementById("lyric-in")?.focus(), 0);
    }
  }, [sel]);

  // desplazar la vista hasta la nota seleccionada o en reproduccion
  useEffect(() => {
    const id = playing ?? sel;
    const el = scrollRef.current;
    if (id === null || !el) return;
    const p = eventPos(layout, id);
    if (!p) return;
    const y = p.y * zoom + 16;
    if (y < el.scrollTop + 60 || y > el.scrollTop + el.clientHeight - 90) {
      el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3), behavior: "smooth" });
    }
  }, [playing, sel, layout, zoom]);

  // ---------------------------------------------------------------- edicion
  const applyUpdate = (id: number, fn: (e: Ev) => Ev): boolean => {
    const r = updateEvent(score, id, fn);
    if (!r.ok) {
      flash(t.cantFit.replace("{n}", fmtBeats(r.left)), true);
      return false;
    }
    commit(r.score);
    return true;
  };

  const makeNote = (pos: number): Ev => {
    const step = ((pos % 7) + 7) % 7;
    const alter = acc !== null ? acc : keyAlters(score.fifths)[step];
    return { id: newId(), dur, dots, pitch: pitchFromPos(pos, alter) };
  };
  const makeRest = (): Ev => ({ id: newId(), dur, dots, pitch: null });

  const tryInsert = (m: number, slot: number, ev: Ev) => {
    let evs: Ev[] = [ev];
    if (tripletMode) {
      // un tresillo nace con tres huecos: la nota escrita y dos silencios que se rellenan despues
      const gid = newId();
      evs = [
        { ...ev, dots: 0, tup: gid },
        { id: newId(), dur: ev.dur, dots: 0, pitch: null, tup: gid },
        { id: newId(), dur: ev.dur, dots: 0, pitch: null, tup: gid },
      ];
    }
    const r = insertEvents(score, m, slot, evs);
    if (!r.ok) {
      flash(r.why === "tuplet" ? t.tupInside : t.cantFit.replace("{n}", fmtBeats(r.left)), true);
      return;
    }
    commit(r.score);
    setMsel(null);
    // en un tresillo nuevo, la seleccion pasa al primer hueco libre para seguir escribiendo
    setSel(evs.length > 1 && evs[0].pitch ? evs[1].id : evs[0].id);
    setAcc(null);
    setTripletMode(false);
    if (ev.pitch) player.beep(midiOf(ev.pitch), score.transpose ?? 0);
  };

  /** Donde se inserta lo que se escribe con el teclado: tras la seleccion o al final. */
  const cursorFor = () => {
    if (selPos) {
      const m = score.measures[selPos.m];
      let i = selPos.i;
      // dentro de un tresillo se escribe detras del grupo completo
      if (selEv?.tup) while (m[i + 1]?.tup === selEv.tup) i++;
      if (measureTicks(m) >= capOf(score, selPos.m) && i === m.length - 1) return { m: selPos.m + 1, slot: 0 };
      return { m: selPos.m, slot: i + 1 };
    }
    return endCursor(score);
  };

  const refPos = () => {
    if (selEv?.pitch) return posOf(selEv.pitch);
    const last = [...flatten(score)].reverse().find((f) => f.ev.pitch);
    return last?.ev.pitch ? posOf(last.ev.pitch) : CLEFS[clefOf(score)].base; // la primera nota cae en torno a la linea inferior
  };

  const typeNote = (step: number) => {
    const pos = nearestPos(step, refPos());
    if (selEv && !selEv.pitch) {
      // un silencio seleccionado se convierte en nota
      const alter = acc !== null ? acc : keyAlters(score.fifths)[step];
      if (applyUpdate(selEv.id, (e) => ({ ...e, pitch: pitchFromPos(pos, alter) }))) {
        setAcc(null);
        player.beep(midiOf(pitchFromPos(pos, alter)), score.transpose ?? 0);
        // en un tresillo, pasa al siguiente hueco para seguir escribiendo
        const nxt = selPos ? score.measures[selPos.m][selPos.i + 1] : undefined;
        if (selEv.tup && nxt?.tup === selEv.tup) setSel(nxt.id);
      }
      return;
    }
    const c = cursorFor();
    tryInsert(c.m, c.slot, makeNote(pos));
  };
  const typeRest = () => {
    const c = cursorFor();
    tryInsert(c.m, c.slot, makeRest());
  };

  const chooseDur = (d: Dur) => {
    if (selEv && !applyUpdate(selEv.id, (e) => ({ ...e, dur: d }))) return;
    setDur(d);
  };
  const toggleDots = () => {
    if (selEv?.tup || tripletMode) {
      flash(t.noDotTup, true);
      return;
    }
    const nd: 0 | 1 = (selEv ? selEv.dots : dots) ? 0 : 1;
    if (selEv && !applyUpdate(selEv.id, (e) => ({ ...e, dots: nd }))) return;
    setDots(nd);
  };
  const chooseAcc = (v: -1 | 0 | 1) => {
    if (selEv?.pitch) {
      const pitch = selEv.pitch;
      const def = keyAlters(score.fifths)[pitch.step];
      const next = pitch.alter === v ? def : v;
      if (applyUpdate(selEv.id, (e) => ({ ...e, pitch: { ...pitch, alter: next } }))) {
        player.beep(midiOf({ ...pitch, alter: next }), score.transpose ?? 0);
      }
      return;
    }
    setAcc(acc === v ? null : v);
  };

  const toggleTieSel = () => {
    if (!selEv?.pitch) {
      flash(t.tieNeedsNote, true);
      return;
    }
    const r = toggleTie(score, selEv.id);
    if (!r) {
      flash(t.tieNeedsSame, true);
      return;
    }
    commit(r);
  };

  const toggleTriplet = () => {
    if (selEv?.tup) {
      const r = removeTuplet(score, selEv.id);
      if (r.ok) commit(r.score);
      else flash(t.cantFit.replace("{n}", fmtBeats(r.left)), true);
      return;
    }
    if (!tripletMode) flash(t.tripletOn);
    setTripletMode(!tripletMode);
  };

  // ---------------------------------------------------------------- compases: copiar, pegar, repeticiones
  const tgt: { a: number; b: number } | null = msel
    ? { a: Math.min(msel.a, msel.b), b: Math.max(msel.a, msel.b) }
    : selPos
      ? { a: selPos.m, b: selPos.m }
      : null;
  const nBars = (r: { a: number; b: number }) => r.b - r.a + 1;
  const copyM = (quiet = false): boolean => {
    if (!tgt) {
      flash(t.pickMeasure);
      return false;
    }
    clipRef.current = copyMeasures(score, tgt.a, tgt.b);
    setHasClip(true);
    if (!quiet) flash(t.copied.replace("{n}", String(nBars(tgt))));
    return true;
  };
  const deleteM = () => {
    if (!tgt) return;
    commit(deleteMeasures(score, tgt.a, tgt.b));
    setMsel(null);
    setSel(null);
  };
  const cutM = () => {
    if (!copyM(true)) return;
    deleteM();
    flash(t.cutDone);
  };
  const pasteAt = (clip: Clip, at: number) => {
    const res = pasteMeasures(score, at, clip);
    if (!res.ok) {
      flash(res.why === "meter" ? t.pasteMeter : t.pasteFit, true);
      return;
    }
    commit(res.score);
    setSel(null);
    setMsel({ a: res.at, b: res.at + res.n - 1 });
    flash(t.pasted.replace("{n}", String(res.n)));
  };
  const pasteM = () => {
    const clip = clipRef.current;
    if (!clip) {
      flash(t.clipEmpty);
      return;
    }
    const c = endCursor(score);
    pasteAt(clip, tgt ? tgt.b + 1 : c.slot > 0 ? c.m + 1 : c.m);
  };
  const duplicateM = () => {
    if (!tgt) {
      flash(t.pickMeasure);
      return;
    }
    pasteAt(copyMeasures(score, tgt.a, tgt.b), tgt.b + 1);
  };
  const insertM = () => {
    const c = endCursor(score);
    const res = insertEmptyMeasures(score, tgt ? tgt.b + 1 : c.slot > 0 ? c.m + 1 : c.m);
    if (!res.ok) return;
    commit(res.score);
    setSel(null);
    setMsel({ a: res.at, b: res.at });
  };
  const clearM = () => {
    if (!tgt) return;
    commit(clearMeasures(score, tgt.a, tgt.b));
  };
  const markM = (kind: "repStart" | "repEnd" | "volta1" | "volta2") => {
    if (!tgt) {
      flash(t.pickMeasure);
      return;
    }
    commit(toggleMark(score, tgt.a, tgt.b, kind));
  };
  const extendMsel = (d: number) => {
    const base = msel ?? (selPos ? { a: selPos.m, b: selPos.m } : null);
    if (!base) return;
    if (!msel) {
      setMsel(base);
      setSel(null);
      return;
    }
    setMsel({ a: base.a, b: Math.max(0, Math.min(score.measures.length - 1, base.b + d)) });
  };

  const deleteSel = (hard: boolean) => {
    if (!selEv) return;
    const flat = flatten(score);
    const idx = flat.findIndex((f) => f.ev.id === selEv.id);
    if (!hard && selEv.pitch) {
      applyUpdate(selEv.id, (e) => ({ ...e, pitch: null, tie: false }));
      return;
    }
    commit(removeEvent(score, selEv.id));
    // al borrar un tresillo desaparecen sus tres eventos: la seleccion pasa a un vecino
    const inGroup = (f: FlatEv) => !!selEv.tup && f.ev.tup === selEv.tup;
    const nb =
      [...flat.slice(0, idx)].reverse().find((f) => !inGroup(f)) ?? flat.slice(idx + 1).find((f) => !inGroup(f));
    setSel(nb ? nb.ev.id : null);
  };

  const moveSel = (dir: -1 | 1) => {
    const flat = flatten(score);
    if (!flat.length) return;
    const idx = flat.findIndex((f) => f.ev.id === sel);
    const next = idx < 0 ? (dir === 1 ? 0 : flat.length - 1) : Math.min(flat.length - 1, Math.max(0, idx + dir));
    select(flat[next].ev.id);
  };

  const shiftPitch = (d: number) => {
    if (!selEv?.pitch) return;
    const np = clampPos(posOf(selEv.pitch) + d);
    const alter = keyAlters(score.fifths)[((np % 7) + 7) % 7];
    const pitch = pitchFromPos(np, alter);
    if (applyUpdate(selEv.id, (e) => ({ ...e, pitch }))) player.beep(midiOf(pitch), score.transpose ?? 0);
  };

  // pentagrama que se edita: al pulsar en otro, se activa y luego se atiende el clic
  const pendingClick = useRef<{ loc: Loc; shift: boolean } | null>(null);
  const switchStaff = (k: number) => {
    setMsel(null);
    setSel(null);
    setHist((h) => {
      const stack = h.stack.slice();
      stack[h.i] = setActiveStaff(stack[h.i], k);
      return { ...h, stack };
    });
  };
  useEffect(() => {
    const p = pendingClick.current;
    if (p && p.loc.staff === activeOf(score)) {
      pendingClick.current = null;
      onScoreClick(p.loc, p.shift);
    }
  });
  const onScoreClick = (loc: Loc | null, shift = false) => {
    if (loc && loc.staff !== activeOf(score)) {
      pendingClick.current = { loc, shift };
      switchStaff(loc.staff);
      return;
    }
    if (loc && shift) {
      // Mayus + clic: selecciona compases (hasta el compas pulsado)
      setMsel({ a: msel ? msel.a : selPos ? selPos.m : loc.measure, b: loc.measure });
      setSel(null);
      return;
    }
    if (msel) setMsel(null);
    if (!loc) {
      setSel(null);
      return;
    }
    if (loc.hitId !== null) {
      select(loc.hitId);
      return;
    }
    tryInsert(loc.measure, loc.slot, restMode ? makeRest() : makeNote(loc.pos));
  };

  // ---------------------------------------------------------------- reproduccion
  const nStaves = staffCount(score);
  const playStaves = allStaves(score).filter((k) => !muted.includes(k));
  const toggleStaffPlay = (k: number) => setMuted((m) => (m.includes(k) ? m.filter((x) => x !== k) : [...m, k]));
  const soloStaff = (k: number) => setMuted(allStaves(score).filter((x) => x !== k));
  const togglePlay = () => {
    if (player.playing) {
      player.stop();
      setIsPlaying(false);
      setPlaying(null);
      return;
    }
    const flat = flattenPlay(score, playStaves);
    if (!flat.some((f) => f.ev.pitch)) {
      flash(playStaves.length ? t.nothingToPlay : t.noStaffPlay);
      return;
    }
    const m0 = msel ? Math.min(msel.a, msel.b) : null;
    const startTick = flattenPlay(score, [activeOf(score)]).find((f) => f.ev.id === sel)?.start;
    const from = Math.max(0, m0 !== null ? flat.findIndex((f) => f.m >= m0) : startTick === undefined ? 0 : flat.findIndex((f) => f.start >= startTick));
    if (loadingInst) flash(t.instLoading);
    try {
      player.play(score, from, (id) => setPlaying(id), () => setIsPlaying(false), playStaves);
      setIsPlaying(true);
    } catch {
      player.stop();
      flash(t.noAudio, true);
    }
  };

  // ---------------------------------------------------------------- archivos
  const baseName = () => (score.title.trim() || "composicion").replace(/[\\/:*?"<>|]+/g, "-");
  const resetTo = (sc: Score, f: { path: string | null; name: string | null }) => {
    player.stop();
    setIsPlaying(false);
    setPlaying(null);
    markRef.current = true;
    setFile(f);
    commit(sc);
    setSel(null);
    setMarkTick((n) => n + 1);
  };
  /** Ejecuta `run` si no hay cambios sin guardar; si los hay, guarda (con archivo) o pregunta. */
  const guard = async (run: () => void | Promise<void>) => {
    if (!needsSave) return void (await run());
    if (file.path && isTauri()) {
      if (await saveFile()) await run();
      return;
    }
    setDlg({ run });
  };
  const newScore = () => void guard(() => resetTo(emptyScore(), { path: null, name: null }));
  const saveFile = async (saveAs = false): Promise<boolean> => {
    try {
      if (file.path && !saveAs && isTauri()) {
        await writeTextTo(file.path, ser(score));
        setSavedJson(json);
        flash(t.saved);
        return true;
      }
      const dflt = saveAs && file.name ? file.name : `${baseName()}.ncomp`;
      const r = await saveTextAs(dflt, ser(score), filters);
      if (!r) return false;
      setFile({ path: r.path, name: r.path ? nameOf(r.path) : dflt });
      setSavedJson(json);
      flash(t.saved);
      return true;
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
      return false;
    }
  };
  const openFile = () =>
    void guard(async () => {
      try {
        const f = await openTextFile([...filters, { name: "MusicXML", extensions: ["musicxml", "xml"] }]);
        if (!f) return;
        if (f.text.trimStart().startsWith("<")) {
          // MusicXML: se importa como obra nueva (sin ruta, para no sobrescribir el original)
          const r = importMusicXml(f.text);
          resetTo(r.score, { path: null, name: null });
          setMuted([]);
          flash(r.warnings.length ? `${t.imported} ${r.warnings.join(" · ")}` : t.imported, r.warnings.length > 0);
          return;
        }
        resetTo(sanitize(JSON.parse(f.text)), { path: f.path, name: f.name });
        setMuted([]);
      } catch {
        flash(t.openError, true);
      }
    });
  const doXml = async () => {
    try {
      const ok = await saveText(`${baseName()}.musicxml`, scoreToMusicXml(score), [
        { name: "MusicXML", extensions: ["musicxml", "xml"] },
      ]);
      if (ok) flash(t.xmlSaved);
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
    }
  };
  const doAudio = async (kind: "wav" | "mp3") => {
    if (!flattenPlay(score, playStaves).some((f) => f.ev.pitch)) {
      flash(playStaves.length ? t.nothingToPlay : t.noStaffPlay);
      return;
    }
    try {
      flash(t.rendering);
      const buf = await renderScore(score, player.instrument, playStaves);
      const bytes = kind === "wav" ? audioBufferToWav(buf) : audioBufferToMp3(buf);
      const ok = await saveBytes(`${baseName()}.${kind}`, bytes, [{ name: kind.toUpperCase(), extensions: [kind] }]);
      flash(ok ? (kind === "wav" ? t.wavSaved : t.mp3Saved) : "");
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
    }
  };
  const doPng = async () => {
    try {
      const bytes = await scoreToPng(score, { showNames, nameStyle });
      if (await saveBytes(`${baseName()}.png`, bytes, [{ name: "PNG", extensions: ["png"] }])) flash(t.pngSaved);
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
    }
  };
  const doSvg = async () => {
    try {
      const ok = await saveText(`${baseName()}.svg`, scoreToSvg(score, { showNames, nameStyle }), [
        { name: "SVG", extensions: ["svg"] },
      ]);
      if (ok) flash(t.svgSaved);
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
    }
  };
  const doPdf = async () => {
    try {
      const bytes = await scoreToPdf(score, { showNames, nameStyle });
      if (await saveBytes(`${baseName()}.pdf`, bytes, [{ name: "PDF", extensions: ["pdf"] }])) flash(t.pdfSaved);
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
    }
  };
  const doMidi = async () => {
    if (!flattenPlay(score, playStaves).some((f) => f.ev.pitch)) {
      flash(playStaves.length ? t.nothingToPlay : t.noStaffPlay);
      return;
    }
    try {
      const r = await exportMidi(`${baseName()}.mid`, toMidiPayload(score, playStaves));
      if (r === "ok") flash(t.midiSaved);
      if (r === "unavailable") flash(t.midiDesktopOnly, true);
    } catch (err) {
      flash(`${t.saveError} ${String(err)}`, true);
    }
  };

  // ---------------------------------------------------------------- teclado
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    const typing = !!el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA");
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (typing && (key === "z" || key === "y")) return;
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === "y") {
        e.preventDefault();
        redo();
      } else if (key === "s") {
        e.preventDefault();
        void saveFile(e.shiftKey);
      } else if (key === "o") {
        e.preventDefault();
        void openFile();
      } else if (key === "c" && !typing) {
        e.preventDefault();
        copyM();
      } else if (key === "x" && !typing) {
        e.preventDefault();
        cutM();
      } else if (key === "v" && !typing) {
        e.preventDefault();
        pasteM();
      } else if (key === "d" && !typing) {
        e.preventDefault();
        duplicateM();
      }
      return;
    }
    if (e.key === "F1") {
      e.preventDefault();
      setManualOpen((o) => !o);
      return;
    }
    if (manualOpen) {
      if (e.key === "Escape") setManualOpen(false);
      return;
    }
    if (helpOpen) {
      if (e.key === "Escape" || e.key === "?") setHelpOpen(false);
      return;
    }
    if (aboutOpen) {
      if (e.key === "Escape") setAboutOpen(false);
      return;
    }
    if (typing) {
      if (e.key === "Escape" || (e.key === "Enter" && el?.tagName === "INPUT")) el?.blur();
      return;
    }
    if (e.altKey) return;
    if (e.key === "?") {
      e.preventDefault();
      setHelpOpen(true);
      return;
    }

    if (key.length === 1 && key in LETTER_STEP) {
      e.preventDefault();
      typeNote(LETTER_STEP[key]);
    } else if (key in DUR_KEYS) {
      e.preventDefault();
      chooseDur(DUR_KEYS[key]);
    } else if (key === "r" || key === "0") {
      e.preventDefault();
      typeRest();
    } else if (key === t.keyTie) {
      e.preventDefault();
      toggleTieSel();
    } else if (key === t.keyTriplet) {
      e.preventDefault();
      toggleTriplet();
    } else if (key === ".") {
      e.preventDefault();
      toggleDots();
    } else if (key === "+" || key === "'") {
      e.preventDefault();
      chooseAcc(1);
    } else if (key === "-") {
      e.preventDefault();
      chooseAcc(-1);
    } else if (key === "=") {
      e.preventDefault();
      chooseAcc(0);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      shiftPitch((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 7 : 1));
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (e.shiftKey || msel)) {
      e.preventDefault();
      extendMsel(e.key === "ArrowRight" ? 1 : -1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      moveSel(e.key === "ArrowRight" ? 1 : -1);
    } else if (e.key === "Delete" && msel) {
      e.preventDefault();
      clearM();
    } else if (e.key === "Backspace" && msel) {
      e.preventDefault();
      deleteM();
    } else if (e.key === "Delete") {
      e.preventDefault();
      deleteSel(false);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      deleteSel(true);
    } else if (e.key === " ") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "Escape") {
      setMsel(null);
      setSel(null);
      setAcc(null);
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Ctrl + rueda = zoom
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const z = Math.min(1.8, Math.max(0.6, Math.round((zoomRef.current - Math.sign(e.deltaY) * 0.1) * 10) / 10));
      setPrefs((p) => ({ ...p, zoom: z }));
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, []);

  // ---------------------------------------------------------------- cabecera de la partitura
  const setTitle = (title: string) => commit({ ...score, title }, true);
  // edicion del titulo directamente sobre la partitura (doble clic en la cabecera)
  const [editTitle, setEditTitle] = useState(false);
  const setTempo = (v: number) => {
    if (Number.isFinite(v)) commit({ ...score, tempo: Math.min(300, Math.max(20, Math.round(v))) }, true);
  };

  // ---------------------------------------------------------------- vista
  const info = (() => {
    if (selEv) {
      const label = selEv.pitch ? noteNameOct(selEv.pitch, nameStyle) : t.rest;
      return `${label} · ${t.dur[selEv.dur]}${selEv.dots ? " ·" : ""}`;
    }
    if (hover && hover.hitId === null && !restMode) {
      const step = ((hover.pos % 7) + 7) % 7;
      const alter = acc !== null ? acc : keyAlters(score.fifths)[step];
      return noteNameOct(pitchFromPos(hover.pos, alter), nameStyle);
    }
    return "";
  })();

  // cursor de insercion: donde irá la siguiente nota si no hay nada seleccionado
  const caret = (() => {
    if (selEv || isPlaying) return null;
    const c = endCursor(score);
    for (const sys of layout.systems)
      for (const m of sys.measures)
        if (m.staff === activeOf(score) && m.index === c.m && m.slots[c.slot] !== undefined) return { x: m.slots[c.slot] - 6, y: sys.y + m.dy };
    return null;
  })();
  const modeBits = [
    t.dur[dur] + (dots ? " ·" : ""),
    restMode ? t.rest : null,
    acc !== null ? (acc === 1 ? "♯" : acc === -1 ? "♭" : "♮") : null,
    tripletMode ? t.triplet : null,
  ].filter(Boolean) as string[];

  const ghost =
    hover && hover.hitId === null && !restMode && !isPlaying ? { x: hover.ghostX, y: hover.ghostY } : null;

  const noMouseFocus = (e: React.MouseEvent) => e.preventDefault();
  const timeValue = `${score.beats}/${score.beatType}`;
  const canUndo = hist.i > 0;
  const canRedo = hist.i < hist.stack.length - 1;

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">{t.appName}</div>
        <div className="group">
          <button className="icon" onMouseDown={noMouseFocus} onClick={newScore} title={t.newScore} aria-label={t.newScore}><NewIcon /></button>
          <button className="icon" onMouseDown={noMouseFocus} onClick={openFile} title={`${t.open} (Ctrl+O)`} aria-label={t.open}><OpenIcon /></button>
          <button className="icon" onMouseDown={noMouseFocus} onClick={() => void saveFile()} title={`${t.save} (Ctrl+S)`} aria-label={t.save}><SaveIcon /></button>
          <button className="icon" onMouseDown={noMouseFocus} onClick={() => void saveFile(true)} title={`${t.saveAs} (Ctrl+Shift+S)`} aria-label={t.saveAs}><SaveAsIcon /></button>
        </div>
        <div className="menu">
          <button className="icon wide" onMouseDown={noMouseFocus} onClick={() => setExportOpen((o) => !o)} aria-haspopup="menu" aria-expanded={exportOpen} title={t.exportMenu} aria-label={t.exportMenu}>
            <ExportIcon /><span className="caret">▾</span>
          </button>
          {exportOpen && (
            <>
              <div className="menu-back" onClick={() => setExportOpen(false)} />
              <div className="menu-list" role="menu">
                {([
                  [t.fmtPdf, doPdf],
                  [t.fmtMidi, doMidi],
                  [t.fmtWav, () => doAudio("wav")],
                  [t.fmtMp3, () => doAudio("mp3")],
                  [t.fmtXml, doXml],
                  [t.fmtPng, doPng],
                  [t.fmtSvg, doSvg],
                ] as Array<[string, () => Promise<void>]>).map(([label, fn]) => (
                  <button
                    key={label}
                    role="menuitem"
                    onMouseDown={noMouseFocus}
                    onClick={() => {
                      setExportOpen(false);
                      void fn();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="group">
          <button className="icon" onMouseDown={noMouseFocus} onClick={undo} disabled={!canUndo} title={`${t.undo} (Ctrl+Z)`} aria-label={t.undo}><UndoIcon /></button>
          <button className="icon" onMouseDown={noMouseFocus} onClick={redo} disabled={!canRedo} title={`${t.redo} (Ctrl+Y)`} aria-label={t.redo}><RedoIcon /></button>
        </div>
        <div className="spacer" />
        <div className={"docname" + (needsSave ? " dirty" : "")} title={file.path ?? ""}>
          <span className="dot" />
          {fileLabel}
          <span className="state">{needsSave ? (file.path ? t.saving : t.unsaved) : file.path ? t.savedAuto : ""}</span>
        </div>
        <select aria-label={t.language} value={lang} onChange={(e) => setPref("lang", e.target.value as Lang)}>
          <option value="es">ES</option>
          <option value="en">EN</option>
        </select>
        <button className="icon" onMouseDown={noMouseFocus} onClick={() => setManualOpen(true)} title={`${t.manual} (F1)`} aria-label={t.manual}><HelpIcon /></button>
        <button className="icon" onMouseDown={noMouseFocus} onClick={() => setHelpOpen(true)} title={`${t.shortcutsBtn} (?)`} aria-label={t.shortcutsBtn}><KeysIcon /></button>
        <button className="icon" onMouseDown={noMouseFocus} onClick={() => setAboutOpen(true)} title={t.about} aria-label={t.about}><InfoIcon /></button>
      </header>

      <div className="body">
      <aside className={"side left" + (leftOpen ? "" : " closed")}>
        <button className="fold" onMouseDown={noMouseFocus} onClick={() => togglePanel("left")} title={leftOpen ? t.hidePanel : t.showPanel} aria-label={t.pTools}>
          {leftOpen ? "‹" : "›"}
        </button>
        {leftOpen && (
          <div className="side-in">
            <h3>{t.pTools}</h3>
        <button
          className={"play" + (isPlaying ? " on" : "")}
          onMouseDown={noMouseFocus}
          onClick={togglePlay}
          title="Espacio"
        >
          {isPlaying ? `■ ${t.stop}` : `▶ ${t.play}`}
        </button>

        <h4>{t.pFigures}</h4>
        <div className="group">
          {DURS.map((d, i) => (
            <button
              key={d}
              className={"icon" + (dur === d ? " on" : "")}
              onMouseDown={noMouseFocus}
              onClick={() => chooseDur(d)}
              title={`${t.dur[d]} (${"54321"[i]})`}
              aria-pressed={dur === d}
            >
              <DurIcon dur={d} />
              <span className="kb">{"54321"[i]}</span>
            </button>
          ))}
          <button
            className={"icon" + ((selEv ? selEv.dots : dots) ? " on" : "")}
            onMouseDown={noMouseFocus}
            onClick={toggleDots}
            title={`${t.dotted} (.)`}
            aria-pressed={!!(selEv ? selEv.dots : dots)}
          >
            <DotIcon />
            <span className="kb">.</span>
          </button>
        </div>
        <h4>{t.pMarks}</h4>
        <div className="group">
          <button
            className={"icon" + (restMode ? " on" : "")}
            onMouseDown={noMouseFocus}
            onClick={() => setRestMode(!restMode)}
            title={`${t.rest} (R)`}
            aria-pressed={restMode}
          >
            <GlyphIcon g="restQuarter" h={26} />
            <span className="kb">R</span>
          </button>
          <button
            className={"icon" + (selEv?.tie ? " on" : "")}
            onMouseDown={noMouseFocus}
            onClick={toggleTieSel}
            title={`${t.tie} (${t.keyTie.toUpperCase()})`}
            aria-pressed={!!selEv?.tie}
          >
            <TieIcon />
            <span className="kb">{t.keyTie.toUpperCase()}</span>
          </button>
          <button
            className={"icon" + (tripletMode || selEv?.tup ? " on" : "")}
            onMouseDown={noMouseFocus}
            onClick={toggleTriplet}
            title={`${t.triplet} (${t.keyTriplet.toUpperCase()})`}
            aria-pressed={tripletMode || !!selEv?.tup}
          >
            <GlyphIcon g="tuplet3" h={22} />
            <span className="kb">{t.keyTriplet.toUpperCase()}</span>
          </button>
        </div>

        <h4>{t.pAcc}</h4>
        <div className="group">
          {([
            [1, "accidentalSharp", t.sharp, "+"],
            [-1, "accidentalFlat", t.flat, "-"],
            [0, "accidentalNatural", t.natural, "="],
          ] as const).map(([v, g, label, k]) => {
            const active = selEv?.pitch ? selEv.pitch.alter === v && keyAlters(score.fifths)[selEv.pitch.step] !== v : acc === v;
            return (
              <button
                key={g}
                className={"icon" + (active ? " on" : "")}
                onMouseDown={noMouseFocus}
                onClick={() => chooseAcc(v)}
                title={`${label} (${k})`}
              >
                <GlyphIcon g={g} h={24} />
                <span className="kb">{k}</span>
              </button>
            );
          })}
        </div>

        <h4>{t.pExpr}</h4>
        <div className="group dyns">
          {DYNS.map((d) => (
            <button key={d} className={"sm dyn" + (selEv?.dyn === d ? " on" : "")} onMouseDown={noMouseFocus} onClick={() => toggleDyn(d)} disabled={!selEv} title={`${t.dynTitle} ${d}`}>
              {d}
            </button>
          ))}
        </div>
        <div className="group">
          {([["cresc", t.hpCresc, "<"], ["dim", t.hpDim, ">"], ["stop", t.hpStop, "×"]] as const).map(([h, label, sym]) => (
            <button key={h} className={"sm" + (selEv?.hp === h ? " on" : "")} onMouseDown={noMouseFocus} onClick={() => toggleHp(h)} disabled={!selEv} title={label}>
              {sym}
            </button>
          ))}
        </div>
        <div className="group">
          {([["stac", "articStaccatoAbove", t.artStac], ["acc", "articAccentAbove", t.artAcc], ["ten", "articTenutoAbove", t.artTen]] as const).map(([a, g, label]) => (
            <button key={a} className={"icon" + (selEv?.art === a ? " on" : "")} onMouseDown={noMouseFocus} onClick={() => toggleArt(a)} disabled={!selEv?.pitch} title={label}>
              <GlyphIcon g={g} h={26} box={2.6} />
            </button>
          ))}
          <button className={"icon" + (selEv?.ferm ? " on" : "")} onMouseDown={noMouseFocus} onClick={() => setField({ ferm: selEv?.ferm ? undefined : true })} disabled={!selEv} title={t.artFerm}>
            <GlyphIcon g="fermataAbove" h={26} box={2.6} />
          </button>
        </div>
        <p className="muted small">{t.exprHint}</p>

        <button onMouseDown={noMouseFocus} onClick={() => deleteSel(false)} disabled={!selEv} title="Supr">
          {t.deleteNote}
        </button>
            <h4>{t.pMeasures}</h4>
            <div className="group">
              <button className="sm" onMouseDown={noMouseFocus} onClick={() => copyM()} disabled={!tgt} title="Ctrl+C">{t.copy}</button>
              <button className="sm" onMouseDown={noMouseFocus} onClick={cutM} disabled={!tgt} title="Ctrl+X">{t.cut}</button>
              <button className="sm" onMouseDown={noMouseFocus} onClick={pasteM} disabled={!hasClip} title="Ctrl+V">{t.paste}</button>
              <button className="sm" onMouseDown={noMouseFocus} onClick={duplicateM} disabled={!tgt} title="Ctrl+D">{t.duplicate}</button>
              <button className="sm" onMouseDown={noMouseFocus} onClick={insertM}>{t.insertBar}</button>
              <button className="sm" onMouseDown={noMouseFocus} onClick={deleteM} disabled={!tgt} title="Retroceso">{t.deleteBar}</button>
            </div>
            <p className="muted tiny">{t.selectHint}</p>
            <h4>{t.pRepeats}</h4>
            <div className="group">
              {([
                ["repStart", "|:", t.repStart, tgt ? markOf(score, tgt.a).repStart : false],
                ["repEnd", ":|", t.repEnd, tgt ? markOf(score, tgt.b).repEnd : false],
                ["volta1", "1.", t.volta1, tgt ? markOf(score, tgt.a).volta === 1 : false],
                ["volta2", "2.", t.volta2, tgt ? markOf(score, tgt.a).volta === 2 : false],
              ] as const).map(([k, label, tip, on]) => (
                <button
                  key={k}
                  className={"sm mono" + (on ? " on" : "")}
                  onMouseDown={noMouseFocus}
                  onClick={() => markM(k)}
                  disabled={!tgt}
                  title={tip}
                  aria-pressed={!!on}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>

      <main className="scroller" ref={scrollRef}>
        <div
          className="paper"
          style={{ width: layout.width * zoom }}
          onDoubleClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if ((e.clientY - r.top) / zoom < 70) setEditTitle(true);
          }}
        >
          {editTitle && (
            <input
              className="title-over"
              autoFocus
              type="text"
              placeholder={t.titlePh}
              value={score.title}
              maxLength={120}
              style={{ top: 10 * zoom, fontSize: 26 * zoom, width: Math.min(layout.width * zoom * 0.8, 640) }}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setEditTitle(false)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter" || e.key === "Escape") setEditTitle(false);
              }}
            />
          )}
          {!score.title.trim() && !editTitle && (
            <button className="title-add" style={{ top: 12 * zoom }} onClick={() => setEditTitle(true)}>{t.titleAdd}</button>
          )}
          {!hasNotes && layout.systems[0] && (
            <div className="empty-hint" style={{ top: (layout.systems[0].y + 140) * zoom }}>{t.emptyHint}</div>
          )}
          <ScoreView
            layout={layout}
            zoom={zoom}
            sel={selEv ? selEv.id : null}
            playing={playing}
            ghost={ghost}
            caret={caret}
            msel={msel}
            staff={activeOf(score)}
            onClick={onScoreClick}
            onHover={setHover}
          />
        </div>
      </main>

      <aside className={"side right" + (rightOpen ? "" : " closed")}>
        <button className="fold" onMouseDown={noMouseFocus} onClick={() => togglePanel("right")} title={rightOpen ? t.hidePanel : t.showPanel} aria-label={t.pScore}>
          {rightOpen ? "›" : "‹"}
        </button>
        {rightOpen && (
          <div className="side-in">
            <h4>{t.pSel}</h4>
            {selEv ? (
              <dl className="props">
                <dt>{t.pType}</dt>
                <dd>{selEv.pitch ? noteNameOct(selEv.pitch, nameStyle) : t.rest}</dd>
                <dt>{t.pDur}</dt>
                <dd>{t.dur[selEv.dur]}{selEv.dots ? " ·" : ""}{selEv.tup ? " (3:2)" : ""}</dd>
                <dt>{t.pPos}</dt>
                <dd>{selPos ? `${t.pBar} ${selPos.m + 1} · ${t.pBeat} ${fmtBeats(beatOfSel + 480)}` : ""}</dd>
                {selEv.tie && (<><dt>{t.tie}</dt><dd>✓</dd></>)}
                <dt>{t.pChord}</dt>
                <dd>
                  <input
                    key={`c${selEv.id}`}
                    className="txt"
                    defaultValue={selEv.chord ?? ""}
                    placeholder={t.chordPh}
                    maxLength={24}
                    onBlur={(e) => e.target.value.trim() !== (selEv.chord ?? "") && setField({ chord: e.target.value.trim() || undefined })}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                </dd>
                <dt>{t.pLyric}</dt>
                <dd>
                  <input
                    id="lyric-in"
                    key={`l${selEv.id}`}
                    className="txt"
                    defaultValue={selEv.lyric ?? ""}
                    placeholder={t.lyricPh}
                    maxLength={32}
                    title={t.lyricHint}
                    onBlur={(e) => e.target.value.trim() !== (selEv.lyric ?? "") && setField({ lyric: e.target.value.trim() || undefined })}
                    onKeyDown={(e) => {
                      if (e.key === "Tab" && !e.shiftKey) {
                        const v = (e.target as HTMLInputElement).value.trim();
                        const nid = nextNoteId(selEv.id);
                        if (nid !== null) {
                          e.preventDefault();
                          // se guarda la silaba y se pasa a la nota siguiente sin perder el foco
                          const r = updateEvent(score, selEv.id, (x) => ({ ...x, lyric: v || undefined }));
                          if (r.ok) commit(r.score);
                          lyricFocus.current = true;
                          setSel(nid);
                        }
                      } else if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                  />
                </dd>
              </dl>
            ) : (
              <p className="muted">{msel ? t.measuresSelected.replace("{n}", String(Math.abs(msel.b - msel.a) + 1)) : t.pNoSel}</p>
            )}
            <h4>{t.pStaves}</h4>
            <div className="staves">
              {staffRows(score).map((_, k) => (
                <div key={k} className={"staff-row" + (k === activeOf(score) ? " active" : "")}>
                  <button className="staff-pick" onMouseDown={noMouseFocus} onClick={() => switchStaff(k)} title={t.staffEdit} aria-pressed={k === activeOf(score)}>
                    {k + 1}
                  </button>
                  <input
                    type="text"
                    className="staff-name"
                    placeholder={`${t.staffWord} ${k + 1}`}
                    value={score.staffNames?.[k] ?? ""}
                    maxLength={24}
                    onFocus={() => switchStaff(k)}
                    onChange={(e) => {
                      const names = staffRows(score).map((_, i) => score.staffNames?.[i] ?? "");
                      names[k] = e.target.value;
                      commit({ ...score, staffNames: names.some((n) => n) ? names : undefined }, true);
                    }}
                  />
                  <label className="staff-play" title={t.staffPlay}>
                    <input type="checkbox" checked={!muted.includes(k)} onChange={(e) => { toggleStaffPlay(k); e.currentTarget.blur(); }} />
                    <span aria-hidden>♪</span>
                  </label>
                  {nStaves > 1 && (
                    <button className="sm" onMouseDown={noMouseFocus} onClick={() => soloStaff(k)} title={t.staffSolo}>S</button>
                  )}
                  {nStaves > 1 && (
                    <button
                      className="sm"
                      onMouseDown={noMouseFocus}
                      title={t.staffRemove}
                      onClick={() => {
                        setMuted([]);
                        setMsel(null);
                        setSel(null);
                        commit(removeStaff(score, k));
                        flash(t.staffRemoved);
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {nStaves < MAX_STAVES && (
                <button
                  className="sm"
                  onMouseDown={noMouseFocus}
                  onClick={() => {
                    setMuted([]);
                    setMsel(null);
                    setSel(null);
                    commit(addStaff(score));
                  }}
                >
                  {t.staffAdd}
                </button>
              )}
              {nStaves > 1 && <p className="muted">{t.staffHint}</p>}
            </div>
            <h4>{t.pScore}</h4>
            <div className="fields">
        <input
          className="title-in"
          type="text"
          placeholder={t.titlePh}
          value={score.title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
        <label>
          {t.tempo}
          <input
            type="number"
            min={20}
            max={300}
            value={score.tempo}
            onChange={(e) => setTempo(e.target.valueAsNumber)}
            style={{ width: 64 }}
          />
        </label>
        <label>
          {t.timeSig}
          <select
            value={timeValue}
            onChange={(e) => {
              const [b, bt] = e.target.value.split("/").map(Number);
              commit(reflow(score, b, bt as 2 | 4 | 8));
            }}
          >
            {TIME_SIGS.map(([b, bt]) => (
              <option key={`${b}/${bt}`} value={`${b}/${bt}`}>{`${b}/${bt}`}</option>
            ))}
          </select>
        </label>
        <label>
          {t.pickup}
          <select
            value={score.pickup ?? 0}
            onChange={(e) => commit(reflow(score, score.beats, score.beatType, Number(e.target.value)))}
          >
            <option value={0}>{t.pickupNone}</option>
            {Array.from({ length: Math.max(0, Math.ceil(((score.beats * 1920) / score.beatType - 1) / 240) - 1) }, (_, k) => (k + 1) * 240).map((v) => (
              <option key={v} value={v}>{`${fmtBeats(v)} ${v === 480 ? t.beatOne : t.beatsWord}`}</option>
            ))}
          </select>
        </label>
        <label>
          {t.clef}
          <select value={clefOf(score)} onChange={(e) => commit({ ...score, clef: e.target.value === "g" ? undefined : (e.target.value as Clef) })}>
            {CLEF_IDS.map((c) => (
              <option key={c} value={c}>{t.clefNames[c]}</option>
            ))}
          </select>
        </label>
        <label>
          {t.transposing}
          <select value={score.transpose ?? 0} onChange={(e) => commit({ ...score, transpose: Number(e.target.value) || undefined })}>
            {TRANSPOSITIONS.map((n) => (
              <option key={n} value={n}>{t.transNames[String(n)]}</option>
            ))}
          </select>
        </label>
        <label>
          {t.transposeNotes}
          <select
            value=""
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n) {
                commit(transposeScore(score, n));
                flash(t.transposed);
              }
            }}
          >
            <option value="">{t.transposeNone}</option>
            {[1, 2, 3, 4, 5, 7, 12].flatMap((n) => [
              <option key={n} value={n}>{`↑ ${t.transUp} ${t.intervalNames[String(n)]}`}</option>,
              <option key={-n} value={-n}>{`↓ ${t.transDown} ${t.intervalNames[String(n)]}`}</option>,
            ])}
          </select>
        </label>
        <label>
          {t.key}
          <select value={score.fifths} onChange={(e) => commit({ ...score, fifths: Number(e.target.value) })}>
            {t.keyNames.map((n, i) => (
              <option key={i} value={i - 7}>{n}</option>
            ))}
          </select>
        </label>
            </div>
            <h4>{t.pSound}</h4>
            <div className="fields">
              <label>
                {t.instrument}
                <select value={instrument} onChange={(e) => setPref("instrument", e.target.value as Instrument)}>
                  {INSTRUMENT_IDS.map((id) => (
                    <option key={id} value={id}>{t.instNames[id]}</option>
                  ))}
                  {sf && <option value="custom">{t.sfCustom}: {sf.name}</option>}
                </select>
              </label>
              <button className="sm" onClick={loadSf2}>{t.sfLoad}</button>
              {sf && instrument === "custom" && (
                <label>
                  {t.sfPreset}
                  <select value={sf.preset} onChange={(e) => changeSfPreset(Number(e.target.value))}>
                    {sf.data.presets.map((p) => (
                      <option key={p.idx} value={p.idx}>{p.bank}:{p.preset} {p.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {loadingInst && <p className="muted">{t.instLoading}</p>}
            </div>
            <h4>{t.pNames}</h4>
            <div className="fields">
        <label className="check">
          <input type="checkbox" checked={showNames} onChange={(e) => setPref("showNames", e.target.checked)} />
          {t.showNames}
        </label>
        <select
          aria-label={t.nameStyle}
          value={nameStyle}
          disabled={!showNames}
          onChange={(e) => setPref("nameStyle", e.target.value as NameStyle)}
        >
          <option value="es">{t.nameStyleEs}</option>
          <option value="en">{t.nameStyleEn}</option>
        </select>
            </div>
            <h4>{t.pView}</h4>
            <div className="fields">
        <label>
          {t.zoom} {Math.round(zoom * 100)}%
          <input
            type="range"
            min={0.6}
            max={1.8}
            step={0.1}
            value={zoom}
            onChange={(e) => setPref("zoom", Number(e.target.value))}
          />
        </label>
            </div>
          </div>
        )}
      </aside>
      </div>


      <footer className={"status" + (msg?.err ? " err" : "")}>
        <span className="msg">{msg ? msg.text : t.hint}</span>
        <span className="mode" title={t.modeTitle}>{modeBits.join(" · ")}</span>
        <span className="info">{info}</span>
      </footer>

      {dlg && (
        <div className="modal-back" onClick={() => setDlg(null)}>
          <div className="modal small-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>{t.unsavedTitle}</h2>
            <p>{t.unsavedText.replace("{n}", fileLabel)}</p>
            <div className="row end">
              <button onClick={() => setDlg(null)}>{t.cancel}</button>
              <button
                onClick={() => {
                  const r = dlg.run;
                  setDlg(null);
                  void r();
                }}
              >
                {t.dontSave}
              </button>
              <button
                className="on"
                onClick={async () => {
                  if (await saveFile()) {
                    const r = dlg.run;
                    setDlg(null);
                    void r();
                  }
                }}
              >
                {t.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {manualOpen && (
        <div className="modal-back manual-back" onClick={() => setManualOpen(false)}>
          <div className="manual" role="dialog" aria-modal="true" aria-label={t.manual} onClick={(e) => e.stopPropagation()}>
            <div className="manual-bar">
              <b>{t.manual}</b>
              <button onClick={() => setManualOpen(false)}>{t.close}</button>
            </div>
            <iframe title={t.manual} src={`${import.meta.env.BASE_URL}help/${lang}.html`} />
          </div>
        </div>
      )}

      {helpOpen && (
        <div className="modal-back" onClick={() => setHelpOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>{t.shortcuts}</h2>
            <table className="keys">
              <tbody>
                {t.shortcutRows.map(([k, d]) => (
                  <tr key={k}>
                    <td><kbd>{k}</kbd></td>
                    <td>{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row end">
              <button onClick={() => setHelpOpen(false)}>{t.close}</button>
            </div>
          </div>
        </div>
      )}

      {aboutOpen && (
        <div className="modal-back" onClick={() => setAboutOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>{t.appName}</h2>
            <p>{t.aboutText}</p>
            <p className="small">{t.aboutFont}</p>
            <div className="donate">
              <p>{t.aboutDonate}</p>
              <img src={qrImg} alt="PayPal QR" width={150} height={150} />
              <div className="row">
                <code>{PAYPAL}</code>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(PAYPAL).then(() => flash(t.linkCopied));
                  }}
                >
                  {t.copyLink}
                </button>
              </div>
            </div>
            <div className="row end">
              <button onClick={() => setAboutOpen(false)}>{t.close}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
