// The Khortytsia theme — M7-05 sketch (SPEC §7.1: D Dorian, calm, «space over the Dnipro»; bandura, sopilka, drone).
// An original melody in the turns of Ukrainian folk song (owner Q2; docs/content-sources.md): stepwise lines, the
// Dorian raised sixth (B) on the way up, phrases falling to the tonic through the subtonic (C). A 20-bar score played
// A B A′ + the A cadence (24 bars ≈ 76 s at 76 bpm); the full 90–180 s theme and its night are M7-06.
// Its own lazy chunk (ADR 025): loaded through `songs/index.ts`.
import type { Note, Song } from '../song.ts';

const STEPS = 8;

/** A chord voicing for the bandura: bass root, bass fifth, three tones above. */
interface Chord {
  readonly root: number;
  readonly fifth: number;
  readonly tones: readonly [number, number, number];
}

const DM: Chord = { root: 50, fifth: 45, tones: [57, 62, 65] };
const C: Chord = { root: 48, fifth: 43, tones: [55, 60, 64] };
const G: Chord = { root: 43, fifth: 50, tones: [59, 62, 67] };
const AM: Chord = { root: 45, fifth: 52, tones: [57, 60, 64] };
const F: Chord = { root: 41, fifth: 48, tones: [57, 60, 65] };

/** A bar of broken chord, as a bandurist's right hand: bass, tone, bass fifth, two tones (eighths). */
function arp(bar: number, ch: Chord, lift = 0): Note[] {
  const s = bar * STEPS;
  const [a, b, c] = ch.tones;
  return [
    [s, ch.root, 4, 0.55 + lift],
    [s + 2, a, 2, 0.32 + lift],
    [s + 4, ch.fifth, 4, 0.42 + lift],
    [s + 5, b, 1, 0.28 + lift],
    [s + 6, c, 2, 0.3 + lift],
  ];
}

/** A bar of two chords, half a bar each. */
function arp2(bar: number, x: Chord, y: Chord): Note[] {
  const s = bar * STEPS;
  return [
    [s, x.root, 4, 0.55],
    [s + 2, x.tones[1], 2, 0.32],
    [s + 4, y.root, 4, 0.5],
    [s + 6, y.tones[0], 2, 0.32],
  ];
}

/** Notes laid one after another from the start of `bar`: [pitch, eighths]; pitch 0 is a breath (rest). */
function line(bar: number, vel: number, notes: readonly (readonly [number, number])[]): Note[] {
  let s = bar * STEPS;
  const out: Note[] = [];
  for (const [pitch, len] of notes) {
    if (pitch > 0) out.push([s, pitch, len, vel]);
    s += len;
  }
  return out;
}

// Pitches (MIDI): A4 69 · C5 72 · D5 74 · E5 76 · F5 77 · G5 79 · A5 81 · B5 83 · C6 84 · D6 86.
// One bar per line, as a score reads (prettier would put each note on its own line).
// prettier-ignore
const MELODY: Note[] = [
  // A: a question rising to the fifth…
  ...line(0, 0.6, [[69, 2], [74, 2], [76, 2], [77, 2]]),
  ...line(1, 0.62, [[79, 3], [77, 1], [76, 4]]),
  ...line(2, 0.6, [[74, 2], [76, 1], [77, 1], [79, 2], [83, 2]]),
  ...line(3, 0.66, [[81, 6], [0, 2]]),
  // …and the answer falling home through C.
  ...line(4, 0.64, [[84, 2], [83, 1], [81, 1], [79, 2], [81, 2]]),
  ...line(5, 0.6, [[77, 3], [76, 1], [74, 2], [76, 2]]),
  ...line(6, 0.58, [[77, 2], [76, 1], [74, 1], [72, 2], [76, 2]]),
  ...line(7, 0.55, [[74, 6], [0, 2]]),
  // B: up to the octave, broad.
  ...line(8, 0.64, [[81, 4], [86, 4]]),
  ...line(9, 0.68, [[84, 3], [83, 1], [81, 4]]),
  ...line(10, 0.62, [[79, 2], [81, 2], [83, 2], [84, 2]]),
  ...line(11, 0.7, [[86, 4], [81, 3], [0, 1]]),
  ...line(12, 0.64, [[84, 2], [81, 2], [79, 2], [77, 2]]),
  ...line(13, 0.62, [[79, 3], [77, 1], [76, 4]]),
  ...line(14, 0.58, [[74, 2], [77, 2], [76, 2], [72, 2]]),
  ...line(15, 0.55, [[74, 6], [0, 2]]),
  // A′: the question again, a third higher at its start; the order list then plays the A answer (bars 4–7).
  ...line(16, 0.6, [[69, 2], [74, 2], [77, 2], [79, 2]]),
  ...line(17, 0.62, [[81, 3], [79, 1], [77, 4]]),
  ...line(18, 0.6, [[74, 2], [76, 1], [77, 1], [79, 2], [83, 2]]),
  ...line(19, 0.66, [[81, 6], [0, 2]]),
];

const BANDURA: Note[] = [
  ...arp(0, DM),
  ...arp(1, C),
  ...arp2(2, DM, G),
  ...arp(3, AM),
  ...arp(4, AM),
  ...arp(5, F),
  ...arp(6, C),
  ...arp(7, DM),
  ...arp(8, DM, 0.05),
  ...arp(9, AM, 0.05),
  ...arp(10, G, 0.05),
  ...arp(11, DM, 0.05),
  ...arp(12, F, 0.05),
  ...arp(13, C, 0.05),
  ...arp2(14, DM, C),
  ...arp(15, DM),
  ...arp(16, DM),
  ...arp(17, DM),
  ...arp2(18, DM, G),
  ...arp(19, AM),
];

/** D2 every 4 bars: one held drone (the voice extends a note of the same pitch), louder under B. */
const DRONE: Note[] = [
  [0, 38, 32, 0.8],
  [32, 38, 32, 0.8],
  [64, 38, 32, 1],
  [96, 38, 32, 1],
  [128, 38, 32, 0.8],
];

export const KHORTYTSIA: Song = {
  bpm: 76,
  mode: { tonic: 62, scale: 'dorian' },
  meter: { beats: 4, steps: STEPS },
  bars: 20,
  sections: [
    { at: 0, bars: 8 },
    { at: 8, bars: 8 },
    { at: 16, bars: 4 },
    { at: 4, bars: 4 },
  ],
  parts: [
    { id: 'sopilka', instrument: 'sopilka', notes: MELODY },
    { id: 'bandura', instrument: 'bandura', notes: BANDURA },
    { id: 'drone', instrument: 'drone', notes: DRONE },
  ],
  // A placeholder until M7-06 writes the night (SPEC §7.1 Q11): slower, quieter, more reverb.
  night: { tempo: 0.9, mute: [], gain: 0.7, reverb: 0.4 },
};
