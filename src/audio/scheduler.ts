// The song clock (ADR 025, SPEC §7.1, plan M7-04). `notesIn` is pure: a song and a window of song time → the notes that
// start in it. A note's time is an integer global step × the step length, the same expression for every window, and
// windows are half-open [t0, t1): consecutive windows meet with no gap and no note twice — at the loop's seam too.
// `startScheduler` is the look-ahead player: its own timer places the notes of the next `SCHEDULER.lookaheadMs` on the
// audio clock. It idles while the music bus is not active (slider 0, page away, hush) or the context is not running,
// and what fell behind (an idle stretch, a throttled timer) is dropped, never played late as a burst: the song keeps
// its time under the silence and goes on at the elapsed time (a suspended context stands its clock, so after a suspend
// it goes on where it was). The variant is read every tick; a day/night switch rescales the song time at the cursor
// (same step, new step length), so no note is lost or doubled at the switch (the 1.5 s crossfade is M7-08's).
// A tick scans the loop's notes (O(notes per loop)): fine for themes of a few thousand notes; a binary search if not.
import { SCHEDULER } from './config.ts';
import type { Note, Part, Song, TimedNote, Variant } from './song.ts';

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
  /** The audio clock (s) and whether it runs. */
  readonly ctx: { readonly currentTime: number; readonly state: string };
  readonly song: Song;
  /** Day or night, read every tick. */
  readonly variant: () => Variant;
  /** The music bus sounds (`Audio.active('music')`). */
  readonly active: () => boolean;
  /** Each sounding tick's variant (its one read): the music's mood follows it, notes or not. */
  readonly onTick?: (variant: Variant) => void;
  /** Starts a note at `when` on the audio clock (a voice; it may skip a note it cannot play yet). */
  readonly play: (note: TimedNote, when: number) => void;
  /** A repeating timer; returns its stop. Default `setInterval`. */
  readonly every?: (ms: number, tick: () => void) => () => void;
}

const interval = (ms: number, tick: () => void): (() => void) => {
  const id = setInterval(tick, ms);
  return () => {
    clearInterval(id);
  };
};

/** Plays the song from its start the first time the music sounds; returns the stop function. */
export function startScheduler(o: SchedulerOptions): () => void {
  const lead = SCHEDULER.leadMs / 1000;
  const ahead = SCHEDULER.lookaheadMs / 1000;
  /** Audio-clock time of song time 0; null until the music first sounds. */
  let origin: number | null = null;
  /** Song time placed up to (exclusive), in the timeline of `variant`. */
  let cursor = 0;
  let variant = o.variant();
  const tick = (): void => {
    if (o.ctx.state !== 'running' || !o.active()) return;
    const now = o.ctx.currentTime;
    origin ??= now + lead;
    const next = o.variant();
    if (next !== variant) {
      // Song time is linear in steps: the cursor's step stays, its audio time stays — only what follows is re-timed.
      const rescaled = (cursor * stepSecOf(o.song, next)) / stepSecOf(o.song, variant);
      origin += cursor - rescaled;
      cursor = rescaled;
      variant = next;
    }
    o.onTick?.(variant);
    // What is due before now + lead fell behind (idle, a late timer): dropped, never placed in the past.
    const from = Math.max(cursor, now + lead - origin);
    const to = now + ahead - origin;
    if (to <= from) return;
    for (const note of notesIn(o.song, from, to, variant)) o.play(note, origin + note.t);
    cursor = to;
  };
  return (o.every ?? interval)(SCHEDULER.intervalMs, tick);
}
