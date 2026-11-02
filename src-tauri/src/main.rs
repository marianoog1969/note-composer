// Evita la ventana de consola en Windows en la version de produccion.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod midi;

use std::fs;

const MAX_READ: u64 = 20 * 1024 * 1024;

/// Escribe bytes (por ejemplo un PDF) en la ruta elegida por el usuario.
#[tauri::command]
fn write_file(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(&path, data).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(|e| format!("{path}: {e}"))?;
    if meta.len() > MAX_READ {
        return Err("el archivo es demasiado grande".into());
    }
    fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn export_midi(path: String, score: midi::MidiScore) -> Result<(), String> {
    let bytes = midi::build_midi(&score)?;
    fs::write(&path, bytes).map_err(|e| format!("{path}: {e}"))
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            write_file,
            write_text_file,
            read_text_file,
            export_midi
        ])
        .run(tauri::generate_context!())
        .expect("error al ejecutar Note Composer");
}
