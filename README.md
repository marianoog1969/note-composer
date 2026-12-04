# Note Composer

Editor de partituras con **varios pentagramas** (Tauri 2 + Rust + React/TypeScript). Escribes una melodía
sobre el pentagrama, la escuchas y la exportas a **MIDI** o a **PDF con el nombre de cada nota**
(pareja de Note Labeler).

## Compilar

```
npm install
npm run tauri build -- --no-bundle
```

El ejecutable queda en `src-tauri/target/release/note-composer.exe`.
Para desarrollar: `npm run tauri dev`.

## Uso

- **Clic en el pentagrama**: coloca una nota (a la izquierda o derecha de otra, según dónde pulses). Clic sobre una nota: la selecciona.
- **Teclas A–G**: escriben la nota (octava más cercana) tras la selección o al final. **R**: silencio.
- **1–5**: semicorchea, corchea, negra, blanca, redonda. **.**: puntillo.
- **↑ ↓**: cambian el tono (Mayús: octava). **← →**: seleccionan. **+ − =**: ♯ ♭ ♮.
- **Barras de corchea**: automáticas; las corcheas y semicorcheas se agrupan por pulso (en 6/8, 9/8 y 3/8, de tres en tres) y los silencios cortan el grupo.
- **Ligadura**: **L** (en inglés **T**) o botón. Une la nota seleccionada con la siguiente si tiene la misma altura; también cruza la barra de compás. Al reproducir y en el MIDI suena como una sola nota. Cambiar la altura de una de las dos la quita.
- **Tresillo (3:2)**: **T** (en inglés **P**) o botón, y después escribe la nota. Nace con tres huecos (la nota y dos silencios) y la selección pasa al siguiente hueco: escribe la nota en cada silencio. Sobre un tresillo ya hecho, la misma tecla lo deshace. Cambiar la duración de un miembro la cambia en los tres; no admite puntillo ni se puede insertar dentro.
- **Supr**: convierte la nota en silencio. **Retroceso**: elimina el evento.
- **Espacio**: reproduce (desde la nota seleccionada si la hay). **Ctrl+Z / Ctrl+Y**: deshacer / rehacer. **Ctrl+S / Ctrl+O**: guardar / abrir (`.ncomp`).
- **Paneles laterales** (plegables con ‹ ›): a la izquierda las herramientas (figuras, silencio, ligadura, tresillo, alteraciones); a la derecha los datos de la nota seleccionada y de la obra (título, tempo, compás, tonalidad, nombres, zoom). En ventanas estrechas el derecho arranca plegado.
- **Ayudas visuales**: línea azul parpadeante donde irá la siguiente nota, atajo de teclado en cada botón de herramientas, modos activos en la barra de estado, número de compás al inicio de cada sistema, texto de bienvenida con la partitura vacía y zoom con Ctrl + rueda.
- **Compases**: Mayús+clic (o Mayús+← →) selecciona compases; Ctrl+C / X / V / D copian, cortan, pegan (insertando) y duplican; con compases seleccionados, Supr los vacía y Retroceso los elimina.
- **Anacrusa**: en Obra → Anacrusa se elige la duración del primer compás incompleto.
- **Repeticiones**: botones `|:`, `:|` y casillas 1./2. sobre los compases seleccionados. Reproducción, MIDI, audio, PDF y MusicXML las respetan.
- **Expresión** (0.4.0): matices pp–ff, reguladores, staccato/acento/tenuto/fermata, acordes y letra por sílabas (Tab pasa a la nota siguiente). Afectan a la reproducción, al audio y al MIDI.
- **Claves y transposición** (0.4.0): Sol, Fa, Do 3.ª y Do 4.ª; instrumentos transpositores y «Transponer notas».
- **Varios pentagramas** (0.5.0): hasta 6 por obra (panel derecho → Pentagramas). Cada uno tiene su casilla ♪ y botón S para elegir cuáles suenan al reproducir y al exportar WAV/MP3/MIDI (simultáneos y sincronizados). El MIDI lleva una pista por pentagrama y el MusicXML una parte.
- **Importar MusicXML** (0.5.0): Abrir acepta `.musicxml`/`.xml` (`src/musicxmlimport.ts`); una voz por pentagrama, con avisos de lo que se simplifica.
- **Título**: «+ Añadir título» o doble clic en la cabecera de la partitura.
- **SoundFont propio**: Sonido → «Cargar SoundFont (.sf2)…» y elegir preset (`src/sf2.ts`).
- **Ayuda** (icono ? o **F1**): manual completo en HTML, integrado en la app (`public/help/es.html` y `en.html`, con capturas en `public/help/img/`).
- **?** o el botón **Atajos**: lista de teclas. Sin nota seleccionada, la primera nota se escribe cerca del Do central.
- Compás, tonalidad, tempo y nombres (Do Re Mi / C D E) se cambian en la barra superior.
- **Guardado**: la cabecera muestra el nombre del archivo y un punto (naranja = cambios sin guardar). Con **Guardar** / **Guardar como…** (Ctrl+S / Ctrl+Mayús+S) eliges un `.ncomp`; desde entonces **se autoguarda sobre ese archivo** unos segundos después de cada cambio. Si hay cambios sin guardar, **Nuevo**, **Abrir** y cerrar la ventana preguntan antes (Guardar / No guardar / Cancelar). Además hay una copia de recuperación interna de la última obra.
- **Exportar** (menú): PDF (A4 vectorial, con nombres de notas opcionales), MIDI, **MusicXML** (se abre en Finale, MuseScore, Sibelius, Dorico), imagen **PNG** y **SVG**, y audio **WAV** y **MP3** con el instrumento elegido.
- **Instrumento** (panel derecho, "Sonido"): piano, flauta, guitarra clásica, violín, órgano, xilófono, saxo alto, saxo tenor y sintético. Son muestras reales (FluidR3_GM, CC BY 3.0) en `public/sf/`; se cargan al elegirlas y suenan al reproducir, al colocar notas y en el audio exportado.

## Estructura

| Ruta | Contenido |
|---|---|
| `src/model.ts` | Modelo (compases, notas, alteraciones) y reglas de edición |
| `src/layout.ts` | Motor de grabado: partitura → primitivas de dibujo (lo usan pantalla y PDF) |
| `src/pdf.ts` | PDF vectorial A4 con `pdf-lib` |
| `src/musicxml.ts` | Exportador MusicXML 3.1 |
| `src/svg.ts` | Exportador de imagen (SVG y PNG) |
| `src/audio.ts` | Reproducción y render de audio (muestras o sintetizador) |
| `src/sampler.ts` | Carga de instrumentos (muestras en `public/sf/`) |
| `src/audioenc.ts` | Codificación WAV y MP3 |
| `scripts/gen-samples.py` | Genera `public/sf/` desde midi-js-soundfonts |
| `src-tauri/src/midi.rs` | Exportador MIDI (`midly`) con tests: `cargo test` |
| `src-tauri/src/main.rs` | Comandos Tauri (guardar/leer archivos, exportar MIDI) |
| `scripts/gen-glyphs.py` | Regenera `src/glyphs.ts` desde la fuente Bravura |
| `scripts/selftest.ts` | `npm run selftest -- <carpeta>`: genera SVG y PDF de prueba |

## Limitaciones actuales

Una voz por pentagrama; sin cambios de compás a mitad de obra. Tresillos solo de 3:2 (sin puntillo); las ligaduras unen notas iguales consecutivas.

## Licencias

Los símbolos musicales proceden de la fuente Bravura (SIL Open Font License 1.1). Las muestras de instrumentos, de FluidR3_GM (CC BY 3.0), y el codificador MP3 `lamejs` (LGPL-3.0). Ver `licenses/`.
