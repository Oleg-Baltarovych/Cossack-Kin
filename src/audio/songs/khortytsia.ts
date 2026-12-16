// The Khortytsia theme (SPEC §7.1: D Dorian, calm, «space over the Dnipro»; bandura, sopilka, drone) — M7-05 sketch,
// grown into the full theme in M7-06. An original melody in the turns of Ukrainian folk song (owner Q2;
// docs/content-sources.md): stepwise lines, the Dorian raised sixth (B) on the way up, phrases falling to the tonic
// through the subtonic (C). The loop (42 bars ≈ 133 s by day, 148 s by night):
//   intro (bandura alone, Dm–C) · A (the sketch: question + answer) · A2 (the sketch's rise to the octave) ·
//   A′ (the question a third higher + the A answer) · B (new: C-major colour of the same notes; the bandura sings,
//   the sopilka answers; the drone moves to C, then A — a half cadence) · A″ (A varied: passing notes, the climax on
//   D6, the bandura rolling) → the intro again.
// The night (Q11): the same melody slower and quieter, more reverb, and the bandura's inner arpeggio tones (`fill`)
// silent — fewer voices. Its own lazy chunk (ADR 025): loaded through `songs/index.ts`.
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

/** The bandura's notes that sound day and night, and its inner arpeggio tones that the night leaves out. */
const BANDURA: Note[] = [];
const FILL: Note[] = [];

/** A bar of broken chord, as a bandurist's right hand: bass, tone, bass fifth, two tones (eighths). */
function arp(bar: number, ch: Chord, lift = 0): void {
  const s = bar * STEPS;
  const [a, b, c] = ch.tones;
  BANDURA.push([s, ch.root, 4, 0.55 + lift], [s + 2, a, 2, 0.32 + lift], [s + 4, ch.fifth, 4, 0.42 + lift]);
  FILL.push([s + 5, b, 1, 0.28 + lift], [s + 6, c, 2, 0.3 + lift]);
}

/** A bar of two chords, half a bar each. */
function arp2(bar: number, x: Chord, y: Chord): void {
  const s = bar * STEPS;
  BANDURA.push(
    [s, x.root, 4, 0.55],
    [s + 2, x.tones[1], 2, 0.32],
    [s + 4, y.root, 4, 0.5],
    [s + 6, y.tones[0], 2, 0.32],
  );
}

/** A rolling bar (the variation): bass, a run up the three tones, the fifth, back down — every eighth sounds. */
function roll(bar: number, ch: Chord, lift = 0): void {
  const s = bar * STEPS;
  const [a, b, c] = ch.tones;
  BANDURA.push([s, ch.root, 4, 0.55 + lift], [s + 1, a, 1, 0.26 + lift], [s + 4, ch.fifth, 4, 0.42 + lift]);
  BANDURA.push([s + 7, a, 1, 0.22 + lift]);
  FILL.push(
    [s + 2, b, 1, 0.26 + lift],
    [s + 3, c, 1, 0.28 + lift],
    [s + 5, c, 1, 0.24 + lift],
    [s + 6, b, 1, 0.24 + lift],
  );
}

/** The bass under a bar the bandura sings: root on the first beat, fifth on the third. */
function bass(bar: number, root: number, fifth: number): void {
  const s = bar * STEPS;
  BANDURA.push([s, root, 4, 0.5], [s + 4, fifth, 4, 0.38]);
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
  // Bars 20–21: the intro — no melody (the bandura alone).
  // B (bars 22–29): the sopilka answers the bandura's calls (bars 24–25), then both rise and fall to E, a half cadence.
  ...line(24, 0.58, [[81, 2], [79, 1], [77, 1], [76, 2], [74, 2]]),
  ...line(25, 0.55, [[76, 6], [0, 2]]),
  ...line(28, 0.62, [[84, 2], [83, 2], [81, 2], [79, 2]]),
  ...line(29, 0.58, [[76, 2], [79, 1], [77, 1], [76, 4]]),
  // A″ (bars 30–37): the A melody varied — passing notes, a run to B, the climax on D6, the turn around C, home.
  ...line(30, 0.6, [[69, 1], [72, 1], [74, 2], [76, 1], [77, 1], [79, 2]]),
  ...line(31, 0.62, [[81, 3], [79, 1], [77, 1], [76, 1], [77, 2]]),
  ...line(32, 0.6, [[74, 1], [76, 1], [77, 1], [79, 1], [81, 2], [83, 2]]),
  ...line(33, 0.68, [[86, 2], [84, 1], [83, 1], [81, 3], [0, 1]]),
  ...line(34, 0.64, [[84, 1], [86, 1], [84, 1], [83, 1], [81, 2], [79, 1], [81, 1]]),
  ...line(35, 0.6, [[77, 3], [76, 1], [74, 1], [76, 1], [77, 1], [76, 1]]),
  ...line(36, 0.58, [[74, 2], [72, 1], [74, 1], [76, 2], [72, 2]]),
  ...line(37, 0.55, [[74, 6], [0, 2]]),
];

// The bandura, bar by bar.
arp(0, DM);
arp(1, C);
arp2(2, DM, G);
arp(3, AM);
arp(4, AM);
arp(5, F);
arp(6, C);
arp(7, DM);
arp(8, DM, 0.05);
arp(9, AM, 0.05);
arp(10, G, 0.05);
arp(11, DM, 0.05);
arp(12, F, 0.05);
arp(13, C, 0.05);
arp2(14, DM, C);
arp(15, DM);
arp(16, DM);
arp(17, DM);
arp2(18, DM, G);
arp(19, AM);
// Intro: quieter, Dm then the subtonic C leading home.
arp(20, DM, -0.08);
arp(21, C, -0.05);
// B: the bandura sings in the middle (its calls: bars 22–23, 26–27) over its own bass; then it accompanies.
// prettier-ignore
BANDURA.push(
  ...line(22, 0.62, [[64, 2], [67, 2], [72, 3], [71, 1]]),
  ...line(23, 0.6, [[69, 6], [0, 2]]),
  ...line(26, 0.62, [[65, 2], [69, 2], [72, 2], [76, 2]]),
  ...line(27, 0.6, [[74, 3], [72, 1], [71, 4]]),
);
bass(22, 48, 43);
bass(23, 45, 52);
arp2(24, F, G);
arp(25, C, -0.03);
bass(26, 41, 48);
bass(27, 40, 47);
arp(28, AM, 0.03);
arp(29, AM);
// A″: the bandura rolls.
roll(30, DM);
roll(31, C);
arp2(32, DM, G);
roll(33, AM, 0.03);
roll(34, AM);
roll(35, F);
roll(36, C);
arp(37, DM);

/**
 * One held drone (the voice extends a note of the same pitch): D2 under the A sections (louder under A2 and A″), C2
 * then A1 under B — the drone moves for the half cadence and comes home to D with A″.
 */
const DRONE: Note[] = [
  [0, 38, 32, 0.8],
  [32, 38, 32, 0.8],
  [64, 38, 32, 1],
  [96, 38, 32, 1],
  [128, 38, 32, 0.8],
  [160, 38, 16, 0.7],
  [176, 36, 32, 0.8],
  [208, 33, 32, 0.85],
  [240, 38, 32, 0.95],
  [272, 38, 32, 0.85],
];

export const KHORTYTSIA: Song = {
  bpm: 76,
  mode: { tonic: 62, scale: 'dorian' },
  meter: { beats: 4, steps: STEPS },
  bars: 38,
  sections: [
    { at: 20, bars: 2 }, // intro
    { at: 0, bars: 8 }, // A
    { at: 8, bars: 8 }, // A2
    { at: 16, bars: 4 }, // A′: the question…
    { at: 4, bars: 4 }, // …and the A answer
    { at: 22, bars: 8 }, // B
    { at: 30, bars: 8 }, // A″
  ],
  parts: [
    { id: 'sopilka', instrument: 'sopilka', notes: MELODY },
    { id: 'bandura', instrument: 'bandura', notes: BANDURA },
    { id: 'fill', instrument: 'bandura', notes: FILL },
    { id: 'drone', instrument: 'drone', notes: DRONE },
  ],
  // SPEC §7.1 Q11: × 0.9 tempo, quieter, wetter, the inner arpeggio tones silent.
  night: { tempo: 0.9, mute: ['fill'], gain: 0.7, reverb: 0.4 },
};
