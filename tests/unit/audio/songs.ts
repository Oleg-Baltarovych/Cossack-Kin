// Song fixtures for the scheduler and note cache tests (M7-04). The real themes come in M7-05…M7-07.
import { PLUCKED } from '../../../src/audio/config.ts';
import type { Note, Plucked, Song } from '../../../src/audio/song.ts';

/**
 * A small song: 8 steps per bar at 90 bpm (a step is 1/3 s), a 5-bar score played as the order list bars 0–1, 0–1,
 * 2–3 (a 6-bar loop of 48 steps = 16 s); bar 4 is in no section. The bubon is muted at night.
 */
export const TINY: Song = {
  bpm: 90,
  mode: { tonic: 62, scale: 'dorian' },
  meter: { beats: 4, steps: 8 },
  bars: 5,
  sections: [
    { at: 0, bars: 2 },
    { at: 0, bars: 2 },
    { at: 2, bars: 2 },
  ],
  parts: [
    {
      id: 'melody',
      instrument: 'bandura',
      notes: [
        [0, 62, 2, 0.8],
        [4, 65, 2, 0.6],
        [15, 69, 1, 0.7],
        [16, 67, 4, 0.8],
        [31, 62, 1, 0.5],
        [33, 60, 1, 1],
      ],
    },
    { id: 'drone', instrument: 'drone', notes: [[0, 50, 16, 0.4]] },
    {
      id: 'bubon',
      instrument: 'bubon',
      notes: [
        [8, 36, 1, 0.9],
        [24, 36, 1, 0.9],
      ],
    },
  ],
  night: { tempo: 0.9, mute: ['bubon'], gain: 0.7, reverb: 0.5 },
};

/** TINY's loop in play order: [play step, part, pitch]. */
export const TINY_LOOP: readonly (readonly [number, string, number])[] = [
  [0, 'melody', 62],
  [0, 'drone', 50],
  [4, 'melody', 65],
  [8, 'bubon', 36],
  [15, 'melody', 69],
  [16, 'melody', 62],
  [16, 'drone', 50],
  [20, 'melody', 65],
  [24, 'bubon', 36],
  [31, 'melody', 69],
  [32, 'melody', 67],
  [40, 'bubon', 36],
  [47, 'melody', 62],
];

/** Seconds per step of a song at a tempo factor. */
export const stepSec = (song: Song, tempo = 1): number =>
  ((60 / (song.bpm * tempo)) * song.meter.beats) / song.meter.steps;

/** A scale run over an instrument's whole range, one note per step: every pitch bucket it can ever need. */
function run(instrument: Plucked, from: number): Note[] {
  const { low, high } = PLUCKED[instrument];
  return Array.from({ length: high - low + 1 }, (_, i): Note => [from + i, low + i, 1, 0.7]);
}

/**
 * Stand-ins for the two M7 themes sized per the plan (the real ones come in M7-06 / M7-07): Khortytsia (bandura +
 * kobza) and Velykyi Luh (tsymbaly) each run over the full range of their plucked instruments, so their note caches
 * are the largest a theme of these instruments can make.
 */
export const KHORTYTSIA_SIZED: Song = {
  ...TINY,
  bars: 16,
  sections: [{ at: 0, bars: 16 }],
  parts: [
    { id: 'bandura', instrument: 'bandura', notes: run('bandura', 0) },
    { id: 'kobza', instrument: 'kobza', notes: run('kobza', 64) },
  ],
  night: { ...TINY.night, mute: [] },
};

export const LUH_SIZED: Song = {
  ...KHORTYTSIA_SIZED,
  parts: [{ id: 'tsymbaly', instrument: 'tsymbaly', notes: run('tsymbaly', 0) }],
};

/**
 * Sections of different lengths over a 4-bar score (4 steps a bar at 120 bpm: a step is 0.5 s): bar 0, bars 1–3, then
 * bar 2 again — bar 2 is played by two sections. A 5-bar loop of 20 steps.
 */
export const VARIED: Song = {
  ...TINY,
  bpm: 120,
  meter: { beats: 4, steps: 4 },
  bars: 4,
  sections: [
    { at: 0, bars: 1 },
    { at: 1, bars: 3 },
    { at: 2, bars: 1 },
  ],
  parts: [
    {
      id: 'lead',
      instrument: 'bandura',
      notes: [
        [0, 60, 1, 1],
        [4, 62, 1, 1],
        [6, 64, 1, 1],
        [8, 65, 1, 1],
        [12, 67, 1, 1],
        [15, 69, 1, 1],
      ],
    },
  ],
  night: { ...TINY.night, mute: [] },
};

export const VARIED_LOOP: readonly (readonly [number, string, number])[] = [
  [0, 'lead', 60],
  [4, 'lead', 62],
  [6, 'lead', 64],
  [8, 'lead', 65],
  [12, 'lead', 67],
  [15, 'lead', 69],
  [16, 'lead', 65],
];

/**
 * A song for the hand-over (M7-08): 8 steps a bar at 90 bpm (a step is 1/3 s), a 4-bar loop. The sopilka's second note
 * crosses the bar line at step 8 (a tie); bar lines 0, 16 and 24 are clean. The drone is one note per bar, all of one
 * pitch (the voice holds it unbroken). Nothing is muted at night.
 */
export const HELD: Song = {
  ...TINY,
  bars: 4,
  sections: [{ at: 0, bars: 4 }],
  parts: [
    {
      id: 'tune',
      instrument: 'sopilka',
      notes: [
        [0, 72, 4, 0.8],
        [4, 74, 6, 0.8],
        [10, 76, 6, 0.8],
        [16, 74, 8, 0.8],
        [24, 72, 8, 0.8],
      ],
    },
    {
      id: 'drone',
      instrument: 'drone',
      notes: [
        [0, 50, 8, 0.4],
        [8, 50, 8, 0.4],
        [16, 50, 8, 0.4],
        [24, 50, 8, 0.4],
      ],
    },
  ],
  night: { ...TINY.night, mute: [] },
};
