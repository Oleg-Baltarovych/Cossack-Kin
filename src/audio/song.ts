// The song format (ADR 005 «tracker data», ADR 025, SPEC §7.1, plan M7-04): a land's theme is data — a score of `bars`
// bars, its parts' notes on a step grid, and an order list of sections that plays bar ranges of the score one after
// another (A A B A …) and loops with no gap. The night is the same song (`NightVariant`: slower, fewer parts, quieter,
// more reverb — Q11). Pitches are MIDI note numbers. Data only: `scheduler.ts` turns it into timed notes.

/** Plucked strings: Karplus–Strong note buffers from the note cache (ADR 025). */
export type Plucked = 'bandura' | 'tsymbaly' | 'kobza';
/** Live-node voices (sopilka, reed flute, drone, bubon — M7-05+). */
export type Live = 'sopilka' | 'reedFlute' | 'drone' | 'bubon';
export type Instrument = Plucked | Live;

export type Scale = 'dorian' | 'aeolian' | 'mixolydian' | 'ionian' | 'phrygian';

/** One note: start step in the score, MIDI pitch, length in steps, velocity 0…1. */
export type Note = readonly [step: number, pitch: number, len: number, vel: number];

export interface Part {
  /** Unique in the song: the night mutes parts by id. */
  readonly id: string;
  readonly instrument: Instrument;
  readonly notes: readonly Note[];
}

/** One entry of the order list: `bars` bars of the score from bar `at`. */
export interface Section {
  readonly at: number;
  readonly bars: number;
}

export interface NightVariant {
  /** Tempo factor (SPEC §7.1: × 0.9). */
  readonly tempo: number;
  /** Part ids silent at night («fewer voices, no bubon»). */
  readonly mute: readonly string[];
  /** Music level at night against the day (linear). */
  readonly gain: number;
  /** Reverb send at night (0…1). */
  readonly reverb: number;
}

export interface Song {
  /** Quarter notes per minute (day). */
  readonly bpm: number;
  readonly mode: { readonly tonic: number; readonly scale: Scale };
  /** Beats (quarters) per bar and grid steps per bar. */
  readonly meter: { readonly beats: number; readonly steps: number };
  /** Length of the score in bars (notes have step < bars × meter.steps). */
  readonly bars: number;
  /** The order list: what plays, in order; the loop is their sum. */
  readonly sections: readonly Section[];
  readonly parts: readonly Part[];
  readonly night: NightVariant;
}

export type Variant = 'day' | 'night';

/** A note placed on the song's clock (s from the first loop's start). */
export interface TimedNote {
  /** Start (s). */
  readonly t: number;
  /** Length (s). */
  readonly dur: number;
  readonly part: string;
  readonly instrument: Instrument;
  readonly pitch: number;
  readonly vel: number;
}
