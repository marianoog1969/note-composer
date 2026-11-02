//! Exportador MIDI (formato 0, una pista, 480 ticks por negra).

use midly::num::{u15, u24, u28, u4, u7};
use midly::{Format, Header, MetaMessage, MidiMessage, Smf, Timing, TrackEvent, TrackEventKind};
use serde::Deserialize;

pub const PPQ: u16 = 480;

#[derive(Debug, Deserialize)]
pub struct MidiEvent {
    /// Numero de nota MIDI; `None` = silencio.
    pub midi: Option<u8>,
    /// Duracion en ticks (480 = negra).
    pub ticks: u32,
}

#[derive(Debug, Deserialize)]
pub struct MidiScore {
    pub title: String,
    pub tempo: u32,
    pub beats: u8,
    pub beat_type: u8,
    pub events: Vec<MidiEvent>,
}

pub fn build_midi(score: &MidiScore) -> Result<Vec<u8>, String> {
    let bpm = score.tempo.clamp(20, 300);
    let usec_per_quarter = 60_000_000 / bpm;
    let den_pow: u8 = match score.beat_type {
        1 => 0,
        2 => 1,
        4 => 2,
        8 => 3,
        16 => 4,
        other => return Err(format!("denominador de compas no valido: {other}")),
    };

    let channel = u4::new(0);
    let mut track: Vec<TrackEvent> = Vec::new();

    if !score.title.trim().is_empty() {
        track.push(TrackEvent {
            delta: u28::new(0),
            kind: TrackEventKind::Meta(MetaMessage::TrackName(score.title.as_bytes())),
        });
    }
    track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::Tempo(u24::new(usec_per_quarter))),
    });
    track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::TimeSignature(score.beats.max(1), den_pow, 24, 8)),
    });
    track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Midi {
            channel,
            message: MidiMessage::ProgramChange { program: u7::new(0) },
        },
    });

    // Los silencios se acumulan como retraso del siguiente evento.
    let mut pending: u32 = 0;
    for ev in &score.events {
        match ev.midi {
            None => pending += ev.ticks,
            Some(n) => {
                let key = u7::new(n.min(127));
                track.push(TrackEvent {
                    delta: u28::new(pending),
                    kind: TrackEventKind::Midi {
                        channel,
                        message: MidiMessage::NoteOn { key, vel: u7::new(90) },
                    },
                });
                track.push(TrackEvent {
                    delta: u28::new(ev.ticks),
                    kind: TrackEventKind::Midi {
                        channel,
                        message: MidiMessage::NoteOff { key, vel: u7::new(0) },
                    },
                });
                pending = 0;
            }
        }
    }
    track.push(TrackEvent {
        delta: u28::new(pending),
        kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
    });

    let mut smf = Smf::new(Header::new(Format::SingleTrack, Timing::Metrical(u15::new(PPQ))));
    smf.tracks.push(track);
    let mut out = Vec::new();
    smf.write_std(&mut out).map_err(|e| e.to_string())?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn score(events: Vec<(Option<u8>, u32)>) -> MidiScore {
        MidiScore {
            title: "Prueba".into(),
            tempo: 120,
            beats: 3,
            beat_type: 4,
            events: events.into_iter().map(|(midi, ticks)| MidiEvent { midi, ticks }).collect(),
        }
    }

    #[test]
    fn roundtrip_notas_y_silencios() {
        // negra Mi4, silencio de negra, blanca Do5
        let s = score(vec![(Some(64), 480), (None, 480), (Some(72), 960)]);
        let bytes = build_midi(&s).unwrap();
        let smf = Smf::parse(&bytes).unwrap();

        assert_eq!(smf.header.format, Format::SingleTrack);
        assert_eq!(smf.header.timing, Timing::Metrical(u15::new(480)));
        assert_eq!(smf.tracks.len(), 1);

        let mut t = 0u32;
        let mut ons = vec![];
        let mut offs = vec![];
        let mut tempo = None;
        let mut sig = None;
        for e in &smf.tracks[0] {
            t += e.delta.as_int();
            match e.kind {
                TrackEventKind::Meta(MetaMessage::Tempo(us)) => tempo = Some(us.as_int()),
                TrackEventKind::Meta(MetaMessage::TimeSignature(n, d, _, _)) => sig = Some((n, d)),
                TrackEventKind::Midi { message: MidiMessage::NoteOn { key, .. }, .. } => {
                    ons.push((t, key.as_int()))
                }
                TrackEventKind::Midi { message: MidiMessage::NoteOff { key, .. }, .. } => {
                    offs.push((t, key.as_int()))
                }
                _ => {}
            }
        }
        assert_eq!(tempo, Some(500_000)); // 120 ppm
        assert_eq!(sig, Some((3, 2))); // 3/4
        assert_eq!(ons, vec![(0, 64), (960, 72)]);
        assert_eq!(offs, vec![(480, 64), (1920, 72)]);
    }

    #[test]
    fn silencio_final_alarga_la_pista() {
        let s = score(vec![(Some(60), 480), (None, 960)]);
        let bytes = build_midi(&s).unwrap();
        let smf = Smf::parse(&bytes).unwrap();
        let total: u32 = smf.tracks[0].iter().map(|e| e.delta.as_int()).sum();
        assert_eq!(total, 1440);
    }

    #[test]
    fn tempo_se_limita_y_denominador_invalido_falla() {
        let mut s = score(vec![(Some(60), 480)]);
        s.tempo = 5;
        assert!(build_midi(&s).is_ok());
        s.beat_type = 3;
        assert!(build_midi(&s).is_err());
    }

    #[test]
    fn partitura_vacia_es_valida() {
        let s = score(vec![]);
        let bytes = build_midi(&s).unwrap();
        assert!(Smf::parse(&bytes).is_ok());
    }
}
