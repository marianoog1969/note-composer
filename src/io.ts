// Entrada/salida de archivos: Tauri (escritorio) o descarga/seleccion del navegador (desarrollo).

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface FileFilter {
  name: string;
  extensions: string[];
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Devuelve true si se guardo, false si el usuario cancelo. */
export async function saveBytes(defaultName: string, bytes: Uint8Array, filters: FileFilter[]): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await save({ defaultPath: defaultName, filters });
    if (!path) return false;
    await invoke("write_file", { path, data: Array.from(bytes) });
    return true;
  }
  download(defaultName, new Blob([bytes as BlobPart]));
  return true;
}

/** Guarda texto pidiendo ruta. null = el usuario cancelo; {path:null} = descarga del navegador (sin ruta). */
export async function saveTextAs(
  defaultName: string,
  text: string,
  filters: FileFilter[],
): Promise<{ path: string | null } | null> {
  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await save({ defaultPath: defaultName, filters });
    if (!path) return null;
    await invoke("write_text_file", { path, content: text });
    return { path };
  }
  download(defaultName, new Blob([text], { type: "text/plain;charset=utf-8" }));
  return { path: null };
}

/** Exporta texto (MusicXML, SVG...) sin recordar la ruta. */
export async function saveText(defaultName: string, text: string, filters: FileFilter[]): Promise<boolean> {
  return (await saveTextAs(defaultName, text, filters)) !== null;
}

/** Sobrescribe un archivo conocido sin preguntar (autoguardado). Solo escritorio. */
export async function writeTextTo(path: string, text: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("write_text_file", { path, content: text });
}

export async function openTextFile(filters: FileFilter[]): Promise<{ path: string | null; name: string; text: string } | null> {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await open({ multiple: false, directory: false, filters });
    if (!path || Array.isArray(path)) return null;
    const text = await invoke<string>("read_text_file", { path });
    return { path, name: path.split(/[\\/]/).pop() ?? path, text };
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = filters.flatMap((f) => f.extensions.map((e) => "." + e)).join(",");
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { path: null, name: f.name, text: await f.text() } : null);
    };
    input.click();
  });
}

/** Nombre de archivo de una ruta (Windows o Unix). */
export const nameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Exporta MIDI con el comando de Rust. Devuelve "ok" | "cancel" | "unavailable". */
export async function exportMidi(defaultName: string, payload: unknown): Promise<"ok" | "cancel" | "unavailable"> {
  if (!isTauri()) return "unavailable";
  const { save } = await import("@tauri-apps/plugin-dialog");
  const { invoke } = await import("@tauri-apps/api/core");
  const path = await save({ defaultPath: defaultName, filters: [{ name: "MIDI", extensions: ["mid", "midi"] }] });
  if (!path) return "cancel";
  await invoke("export_midi", { path, score: payload });
  return "ok";
}
