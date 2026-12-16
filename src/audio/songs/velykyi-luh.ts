// The Velykyi Luh theme (SPEC §7.1: «quiet, watery, shimmering»; tsymbaly, sopilka, reed flute) — M7-07. An original
// melody in the turns of Ukrainian folk song (owner Q2; docs/content-sources.md), and a character of its own against
// Khortytsia's D Dorian 4/4: E Aeolian (the minor sixth C) in a rocking 6/8, a boat on slow water. The tsymbaly ripple
// in broken chords (bass, fifth, octave, tenth and back), tremolo on their long sung notes, and run in sixteenths
// under the last verse; the reed flute (breathier) sings first, low, then holds long notes under the sopilka; at the
// end the two flutes sing in parallel thirds, the folk second voice (втора). The loop (38 bars ≈ 104 s by day, 115 s by
// night):
//   intro (tsymbaly; the reed flute joins) · A (the reed flute: a question to the fifth, the answer home to E) ·
//   A2 (the sopilka, an octave higher, ornamented; the reed flute holds) · B (G-major colour: the tsymbaly sing with
//   tremolo, the reed flute and then the sopilka answer; a half cadence on B) · A″ (both flutes in thirds, the climax
//   on G6, the tsymbaly shimmering) · outro (C, D — back to the intro's E minor).
// The night (Q11): the same melodies slower and quieter, more reverb; the tsymbaly's inner ripple, tremolo repeats and
// runs (`ripple`) silent — each chord and sung note struck once. Its own lazy chunk (ADR 025): `songs/index.ts`.
import type { Note, Song } from '../song.ts';

/** Sixteenths per 6/8 bar: two dotted-quarter pulses at steps 0 and 6. */
const STEPS = 12;

/** A tsymbaly voicing: bass, fifth (or the next tone up), octave, top. */
type Chord = readonly [bass: number, fifth: number, octave: number, top: number];

const EM: Chord = [52, 59, 64, 67];
const G: Chord = [55, 62, 67, 71];
const C: Chord = [60, 64, 67, 72];
const AM: Chord = [57, 64, 69, 72];
const D: Chord = [54, 62, 66, 69];
const BM: Chord = [59, 66, 71, 74];

/** The tsymbaly's notes that sound day and night, and the inner ripple the night leaves out. */
const TSYMBALY: Note[] = [];
const RIPPLE: Note[] = [];

/** The pulses of a bar: the bass on the first, the top on the second. */
function pulses(s: number, [b, , , t]: Chord, lift: number): void {
  TSYMBALY.push([s, b, 6, 0.46 + lift], [s + 6, t, 6, 0.32 + lift]);
}

/** A bar of ripple in eighths: bass, fifth, octave, top, octave, fifth. */
function ripple(bar: number, ch: Chord, lift = 0): void {
  const s = bar * STEPS;
  const [, f, o] = ch;
  pulses(s, ch, lift);
  RIPPLE.push([s + 2, f, 2, 0.26 + lift], [s + 4, o, 2, 0.28 + lift], [s + 8, o, 2, 0.24 + lift]);
  RIPPLE.push([s + 10, f, 2, 0.22 + lift]);
}

/** A shimmering bar (A″): runs in sixteenths up to the top and back on each pulse. */
function shimmer(bar: number, ch: Chord): void {
  const s = bar * STEPS;
  const [, f, o, t] = ch;
  pulses(s, ch, 0.02);
  // prettier-ignore
  RIPPLE.push(
    [s + 2, f, 1, 0.24], [s + 3, o, 1, 0.22], [s + 4, t, 1, 0.26], [s + 5, o, 1, 0.2],
    [s + 8, o, 1, 0.22], [s + 9, t, 1, 0.24], [s + 10, o, 1, 0.2], [s + 11, f, 1, 0.18],
  );
}

/** Only the bass under a bar the tsymbaly sing: bass, then the fifth. */
function bass(bar: number, [b, f]: Chord): void {
  const s = bar * STEPS;
  TSYMBALY.push([s, b, 6, 0.42], [s + 6, f, 6, 0.28]);
}

/**
 * The tsymbaly sing from the start of `bar`: [pitch, sixteenths]; a note of 4 or more is a tremolo — struck, then
 * re-struck softer every sixteenth (the repeats are `ripple`: the night strikes it once and lets it ring).
 */
function sing(bar: number, vel: number, notes: readonly (readonly [number, number])[]): void {
  let s = bar * STEPS;
  for (const [pitch, len] of notes) {
    TSYMBALY.push([s, pitch, len, vel]);
    if (len >= 4) for (let k = 1; k < len; k++) RIPPLE.push([s + k, pitch, 1, vel * (k % 2 === 1 ? 0.42 : 0.5)]);
    s += len;
  }
}

/** Notes laid one after another from the start of `bar`: [pitch, sixteenths]; pitch 0 is a breath (rest). */
function line(bar: number, vel: number, notes: readonly (readonly [number, number])[]): Note[] {
  let s = bar * STEPS;
  const out: Note[] = [];
  for (const [pitch, len] of notes) {
    if (pitch > 0) out.push([s, pitch, len, vel]);
    s += len;
  }
  return out;
}

/** E Aeolian from E2 up: a diatonic third below is two scale steps down. */
const SCALE = [0, 1, 2, 3, 4].flatMap((octave) => [0, 2, 3, 5, 7, 8, 10].map((d) => 40 + 12 * octave + d));
/** A pitch off the table (out of the mode or below G2) is a score error: thrown at load, never a silent unison. */
function thirdBelow(pitch: number): number {
  const below = SCALE[SCALE.indexOf(pitch) - 2];
  if (SCALE.indexOf(pitch) < 2 || below === undefined)
    throw new RangeError(`no third below ${String(pitch)} in E Aeolian`);
  return below;
}

// Pitches (MIDI): E4 64 · F#4 66 · G4 67 · A4 69 · B4 71 · C5 72 · D5 74 · E5 76 · F#5 78 · G5 79 · A5 81 · B5 83 ·
// C6 84 · D6 86 · E6 88 · G6 91. One bar per line, as a score reads.
/** The sopilka's verse opening (A2, A″): the reed flute's A an octave up. */
// prettier-ignore
const VERSE_1 = [[83, 6], [81, 2], [79, 2], [81, 2]] as const;
// prettier-ignore
const VERSE_2 = [[83, 4], [88, 2], [86, 4], [83, 2]] as const;

// prettier-ignore
const REED: Note[] = [
  // Intro: the reed flute comes in low, a breath before its verse.
  ...line(2, 0.3, [[64, 12]]),
  ...line(3, 0.32, [[66, 10], [0, 2]]),
  // A: a question rising to the fifth…
  ...line(4, 0.6, [[71, 6], [69, 2], [67, 2], [69, 2]]),
  ...line(5, 0.62, [[71, 4], [76, 2], [74, 4], [71, 2]]),
  ...line(6, 0.58, [[69, 4], [67, 2], [66, 2], [67, 2], [69, 2]]),
  ...line(7, 0.6, [[71, 10], [0, 2]]),
  // …and the answer falling home through D.
  ...line(8, 0.64, [[76, 6], [74, 2], [72, 2], [71, 2]]),
  ...line(9, 0.6, [[72, 4], [71, 2], [69, 4], [67, 2]]),
  ...line(10, 0.58, [[67, 4], [66, 2], [67, 2], [69, 2], [66, 2]]),
  ...line(11, 0.56, [[64, 10], [0, 2]]),
  // A2: long notes under the sopilka, a breath between them.
  ...[67, 71, 69, 66, 67, 69, 66].flatMap((p, i) => line(12 + i, 0.32, [[p, 11]])),
  ...line(19, 0.3, [[64, 10], [0, 2]]),
  // B: the answer to the tsymbaly's first call.
  ...line(22, 0.58, [[72, 4], [71, 2], [69, 4], [67, 2]]),
  ...line(23, 0.55, [[69, 10], [0, 2]]),
];

// prettier-ignore
const SOPILKA: Note[] = [
  // A2: the verse an octave higher, ornamented.
  ...line(12, 0.58, VERSE_1),
  ...line(13, 0.6, VERSE_2),
  ...line(14, 0.58, [[81, 2], [83, 1], [81, 1], [79, 2], [78, 2], [79, 2], [81, 2]]),
  ...line(15, 0.6, [[83, 10], [0, 2]]),
  ...line(16, 0.62, [[88, 6], [86, 2], [84, 2], [83, 2]]),
  ...line(17, 0.6, [[84, 4], [83, 2], [81, 4], [79, 2]]),
  ...line(18, 0.58, [[79, 4], [78, 2], [79, 2], [81, 2], [78, 2]]),
  ...line(19, 0.55, [[76, 10], [0, 2]]),
  // B: the answer to the second call, up to B — a half cadence.
  ...line(26, 0.58, [[81, 4], [79, 2], [78, 4], [76, 2]]),
  ...line(27, 0.6, [[79, 2], [81, 2], [83, 6], [0, 2]]),
];

// A″ (bars 28–35): the sopilka's verse with its climax on G6; the reed flute a third below, home on the low E.
// prettier-ignore
const LAST: Note[] = [
  ...line(28, 0.6, VERSE_1),
  ...line(29, 0.62, VERSE_2),
  ...line(30, 0.6, [[81, 4], [79, 2], [78, 2], [79, 2], [81, 2]]),
  ...line(31, 0.62, [[83, 10], [0, 2]]),
  ...line(32, 0.66, [[88, 4], [91, 2], [88, 2], [86, 2], [84, 2]]),
  ...line(33, 0.62, [[84, 4], [83, 2], [81, 4], [79, 2]]),
  ...line(34, 0.6, [[79, 4], [78, 2], [79, 2], [81, 2], [78, 2]]),
  ...line(35, 0.58, [[76, 10], [0, 2]]),
];
SOPILKA.push(...LAST);
for (const [s, p, len, v] of LAST) REED.push([s, s === 35 * STEPS ? 64 : thirdBelow(p), len, v * 0.72]);
// Outro: the reed flute alone over the tsymbaly, C then D, leading back to the intro's E minor.
REED.push(
  ...line(36, 0.3, [[67, 11]]),
  ...line(37, 0.28, [
    [66, 10],
    [0, 2],
  ]),
);

// The tsymbaly, bar by bar.
[EM, C, AM, BM].forEach((ch, i) => {
  ripple(i, ch, -0.06 + i * 0.015);
});
const VERSE_CHORDS = [EM, G, D, BM, C, AM, D, EM];
VERSE_CHORDS.forEach((ch, i) => {
  ripple(4 + i, ch);
  ripple(12 + i, ch, 0.03);
  shimmer(28 + i, ch);
});
// B: the tsymbaly sing over their own bass (bars 20–21, 24–25), then ripple under the flutes' answers.
sing(20, 0.52, [
  [67, 2],
  [71, 2],
  [74, 6],
  [72, 2],
]);
sing(21, 0.5, [
  [72, 2],
  [71, 2],
  [69, 8],
]);
sing(24, 0.54, [
  [71, 2],
  [76, 2],
  [79, 6],
  [78, 2],
]);
sing(25, 0.5, [
  [76, 2],
  [74, 2],
  [72, 8],
]);
bass(20, G);
bass(21, AM);
ripple(22, C);
ripple(23, D);
bass(24, EM);
bass(25, C);
ripple(26, AM, 0.02);
ripple(27, BM, 0.02);
ripple(36, C, -0.04);
ripple(37, D, -0.06);

export const VELYKYI_LUH: Song = {
  // Quarters per minute: a dotted quarter (the 6/8 pulse) at 44.
  bpm: 66,
  mode: { tonic: 64, scale: 'aeolian' },
  meter: { beats: 3, steps: STEPS },
  bars: 38,
  sections: [
    { at: 0, bars: 4 }, // intro
    { at: 4, bars: 8 }, // A
    { at: 12, bars: 8 }, // A2
    { at: 20, bars: 8 }, // B
    { at: 28, bars: 8 }, // A″
    { at: 36, bars: 2 }, // outro
  ],
  parts: [
    { id: 'reed', instrument: 'reedFlute', notes: REED },
    { id: 'sopilka', instrument: 'sopilka', notes: SOPILKA },
    { id: 'tsymbaly', instrument: 'tsymbaly', notes: TSYMBALY },
    { id: 'ripple', instrument: 'tsymbaly', notes: RIPPLE },
  ],
  // SPEC §7.1 Q11: × 0.9 tempo, quieter, wetter (the water's night), the inner ripple and the tremolo repeats silent.
  night: { tempo: 0.9, mute: ['ripple'], gain: 0.7, reverb: 0.45 },
};
