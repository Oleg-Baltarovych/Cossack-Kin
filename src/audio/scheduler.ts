// The song clock (ADR 025, SPEC §7.1, plan M7-04). `notesIn` is pure: a song and a window of song time → the notes that
// start in it. A note's time is an integer global step × the step length, the same expression for every window, and
// windows are half-open [t0, t1): consecutive windows meet with no gap and no note twice — at the loop's seam too.
// `createScheduler` is one playback's look-ahead player: each tick (the director's timer, `director.ts`; it ticks only
// while the music bus sounds and the context runs) places the notes of the next `SCHEDULER.lookaheadMs` on the audio
// clock. What fell behind (a silent stretch, a throttled timer) is dropped, never played late as a burst: the song keeps
// its time under the silence and goes on at the elapsed time (a suspended context stands its clock, so after a suspend
// it goes on where it was). One variant per scheduler (M7-08): day ↔ night is a hand-over to a new scheduler on a bar
// line (`handover`, `from`), the old one ending (`end`) — never a tempo change under notes already placed.
// A tick scans the loop's notes (O(notes per loop)): fine for themes of a few thousand notes; a binary search if not.
import { SCHEDULER, THEME } from './config.ts';
import type { Instrument, Note, Part, Song, TimedNote, Variant } from './song.ts';

interface Played {
  /** Step in the loop (the order list unrolled). */
  readonly step: number;
  readonly part: Part;
  readonly note: Note;
}

interface Loop {
  readonly steps: number;
  /** Sorted by step; ties keep the parts' order, then the notes'. */
  readonly notes: readonly Played[];
}

const loops = new WeakMap<Song, Loop>();

/** The order list unrolled once per song: each section plays its bar range of the score at its place in the loop. */
function loopOf(song: Song): Loop {
  const known = loops.get(song);
  if (known) return known;
  const per = song.meter.steps;
  const notes: Played[] = [];
  let offset = 0;
  for (const section of song.sections) {
    const from = section.at * per;
    const to = from + section.bars * per;
    for (const part of song.parts)
      for (const note of part.notes)
        if (note[0] >= from && note[0] < to) notes.push({ step: offset + note[0] - from, part, note });
    offset += section.bars * per;
  }
  // Array.prototype.sort is stable: equal steps keep the push order (part, then note).
  notes.sort((a, b) => a.step - b.step);
  const loop = { steps: offset, notes };
  loops.set(song, loop);
  return loop;
}

/** Seconds per grid step in a variant. */
export function stepSecOf(song: Song, variant: Variant): number {
  const tempo = variant === 'night' ? song.night.tempo : 1;
  return ((60 / (song.bpm * tempo)) * song.meter.beats) / song.meter.steps;
}

/** One loop of a song in a variant (s). */
export function loopSecOf(song: Song, variant: Variant): number {
  return loopOf(song).steps * stepSecOf(song, variant);
}

/** The notes that start in [t0, t1) of song time (s; the first loop starts at 0, the loop repeats forever). */
export function notesIn(song: Song, t0: number, t1: number, variant: Variant): TimedNote[] {
  const loop = loopOf(song);
  if (!(t1 > t0) || loop.steps === 0 || loop.notes.length === 0) return [];
  const step = stepSecOf(song, variant);
  const muted = variant === 'night' ? song.night.mute : [];
  const out: TimedNote[] = [];
  // Loops that may hold a note of the window (a margin of one each side for the float division).
  const k0 = Math.max(0, Math.floor(t0 / step / loop.steps) - 1);
  const k1 = Math.floor(t1 / step / loop.steps) + 1;
  for (let k = k0; k <= k1; k++) {
    for (const p of loop.notes) {
      const t = (k * loop.steps + p.step) * step;
      if (t >= t1) break;
      if (t < t0 || muted.includes(p.part.id)) continue;
      const [, pitch, len, vel] = p.note;
      out.push({ t, dur: len * step, part: p.part.id, instrument: p.part.instrument, pitch, vel });
    }
  }
  return out;
}

export interface SchedulerOptions {
  /** The audio clock (s). */
  readonly ctx: { readonly currentTime: number };
  readonly song: Song;
  readonly variant: Variant;
  /** Starts a note at `when` on the audio clock (a voice; it may skip a note it cannot play yet). */
  readonly play: (note: TimedNote, when: number) => void;
  /** Start at global step `step` of the song at audio time `when` (a hand-over); default: the song's start, first tick. */
  readonly from?: { readonly when: number; readonly step: number };
}

/** A bar line where a playback can hand over: its audio time and its global step (song position). */
export interface Handover {
  readonly when: number;
  readonly step: number;
}

export interface Scheduler {
  /** Its first tick placed the start (the song's time is fixed on the audio clock). */
  started(): boolean;
  /** Places the notes of the look-ahead window. */
  tick(): void;
  /** The hand-over bar line (`THEME.cleanAcross`, `THEME.maxWaitBars`); null before the first tick. */
  handover(): Handover | null;
  /** From `at` (audio s) only the `THEME.carry` voices are placed, until `end`; nothing from `end` on. */
  end(at: number, end: number): void;
}

const CARRY: readonly Instrument[] = THEME.carry;
const CLEAN: readonly Instrument[] = THEME.cleanAcross;

/** No note of a held melodic voice sounding in `variant` crosses the bar line at loop step `s` (or across the seam). */
function clean(song: Song, variant: Variant, s: number): boolean {
  const loop = loopOf(song);
  const muted = variant === 'night' ? song.night.mute : [];
  const at = s % loop.steps;
  return !loop.notes.some(
    (p) =>
      CLEAN.includes(p.part.instrument) &&
      !muted.includes(p.part.id) &&
      [at, at + loop.steps].some((b) => p.step < b && b < p.step + p.note[2]),
  );
}

export function createScheduler(o: SchedulerOptions): Scheduler {
  const lead = SCHEDULER.leadMs / 1000;
  const ahead = SCHEDULER.lookaheadMs / 1000;
  const step = stepSecOf(o.song, o.variant);
  /** Audio-clock time of song time 0; null until the first tick. */
  let origin: number | null = o.from ? o.from.when - o.from.step * step : null;
  /** Song time placed up to (exclusive). */
  let cursor = o.from ? o.from.step * step : 0;
  let stop: { readonly at: number; readonly end: number } | null = null;
  return {
    started: () => origin !== null,
    tick: () => {
      const now = o.ctx.currentTime;
      origin ??= now + lead;
      // What is due before now + lead fell behind (no ticks, a late timer): dropped, never placed in the past.
      const from = Math.max(cursor, now + lead - origin);
      const to = Math.min(now + ahead - origin, stop ? stop.end - origin : Number.POSITIVE_INFINITY);
      if (to <= from) return;
      for (const note of notesIn(o.song, from, to, o.variant)) {
        const when = origin + note.t;
        if (stop && when >= stop.at && !CARRY.includes(note.instrument)) continue;
        o.play(note, when);
      }
      cursor = to;
    },
    handover: () => {
      if (origin === null) return null;
      // The first step not placed yet (a note exactly at the cursor was not: windows are half-open).
      const since = Math.max(cursor, o.ctx.currentTime + lead - origin);
      let g = Math.ceil(since / step);
      while (g * step < since) g += 1;
      const bar = o.song.meter.steps;
      const first = Math.ceil(g / bar) * bar;
      let b = first;
      while (!clean(o.song, o.variant, b) && b < first + THEME.maxWaitBars * bar) b += bar;
      if (!clean(o.song, o.variant, b)) b = first;
      return { when: origin + b * step, step: b };
    },
    end: (at, end) => {
      stop = { at, end };
    },
  };
}
