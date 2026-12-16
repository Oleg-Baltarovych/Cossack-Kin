// M7-04: the song clock (ADR 025, SPEC §7.1). `notesIn` — the loop has no gap and no duplicate at its seam, whatever
// the windows; night tempo and muted parts. `startScheduler` — notes go on the audio clock inside the look-ahead window,
// never in the past; it idles while the music bus is not active or the context is not running, and after an idle
// stretch, a late timer or a suspend/resume it drops what fell behind instead of playing it as a burst.
import { describe, expect, it } from 'vitest';
import { SCHEDULER } from '../../../src/audio/config.ts';
import { notesIn, startScheduler } from '../../../src/audio/scheduler.ts';
import type { TimedNote } from '../../../src/audio/song.ts';
import { stepSec, TINY, TINY_LOOP } from './songs.ts';

const STEP = stepSec(TINY);
const LOOP_STEPS = 48;
const LOOP = LOOP_STEPS * STEP;
const close = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

/** A note as [loop step, part, pitch] (its time folded into the loop) — comparable with TINY_LOOP. */
const folded = (n: TimedNote, step = STEP): readonly [number, string, number] => {
  const s = Math.round(n.t / step);
  expect(close(n.t, s * step)).toBe(true);
  return [s % LOOP_STEPS, n.part, n.pitch];
};

/** Seeded window lengths in (0, max]: a linear congruential walk, no Math.random. */
function windows(seed: number, until: number, max: number): number[] {
  const cuts: number[] = [0];
  let x = seed;
  while ((cuts.at(-1) ?? 0) < until) {
    x = (x * 1103515245 + 12345) % 2147483648;
    cuts.push((cuts.at(-1) ?? 0) + ((x % 1000) + 1) * (max / 1000));
  }
  return cuts;
}

describe('notesIn', () => {
  it('plays the order list once per loop, in time order, from t = 0', () => {
    const notes = notesIn(TINY, 0, LOOP, 'day');
    expect(notes.map((n) => folded(n))).toEqual(TINY_LOOP);
    const first = notes[0];
    expect(first?.t).toBe(0);
    expect(first?.instrument).toBe('bandura');
    expect(first?.vel).toBe(0.8);
    expect(first?.dur).toBeCloseTo(2 * STEP, 12);
  });

  it('a window ending at the seam leaves the next loop out; one starting there takes its first notes', () => {
    expect(notesIn(TINY, LOOP - STEP, LOOP, 'day').map((n) => folded(n))).toEqual([[47, 'melody', 62]]);
    const next = notesIn(TINY, LOOP, LOOP + STEP, 'day');
    expect(next.map((n) => folded(n))).toEqual([
      [0, 'melody', 62],
      [0, 'drone', 50],
    ]);
    expect(next.every((n) => close(n.t, LOOP))).toBe(true);
  });

  it('a window across the seam has the end of one loop and the start of the next, with no gap between', () => {
    const across = notesIn(TINY, LOOP - 2 * STEP, LOOP + 5 * STEP, 'day');
    expect(across.map((n) => folded(n))).toEqual([
      [47, 'melody', 62],
      [0, 'melody', 62],
      [0, 'drone', 50],
      [4, 'melody', 65],
    ]);
    // The seam keeps the grid: the next loop's first note comes one step after the last one.
    expect((across[1]?.t ?? 0) - (across[0]?.t ?? 0)).toBeCloseTo(STEP, 9);
  });

  it('any cut of the timeline into windows gives every note of every loop exactly once', () => {
    const loops = 4;
    const whole = notesIn(TINY, 0, loops * LOOP, 'day');
    expect(whole).toHaveLength(loops * TINY_LOOP.length);
    for (const [seed, max] of [
      [1, 0.05],
      [2, 0.3],
      [3, 2],
      [4, LOOP * 1.3],
    ] as const) {
      const cuts = windows(seed, loops * LOOP, max);
      const pieced: TimedNote[] = [];
      for (let i = 1; i < cuts.length; i++) {
        const t0 = cuts[i - 1] ?? 0;
        const t1 = Math.min(cuts[i] ?? 0, loops * LOOP);
        const got = notesIn(TINY, t0, t1, 'day');
        for (const n of got) expect(n.t >= t0 && n.t < t1).toBe(true);
        pieced.push(...got);
      }
      expect(pieced, `seed ${String(seed)}`).toEqual(whole);
    }
    for (let k = 0; k < loops; k++)
      expect(
        whole.slice(k * 13, k * 13 + 13).map((n) => folded(n)),
        `loop ${String(k)}`,
      ).toEqual(TINY_LOOP);
  });

  it('windows at the seams on the exact boundary times still give each note once', () => {
    const cuts = [0, LOOP, 2 * LOOP - STEP, 2 * LOOP, 3 * LOOP];
    const pieced = cuts.slice(1).flatMap((t1, i) => notesIn(TINY, cuts[i] ?? 0, t1, 'day'));
    expect(pieced).toHaveLength(3 * TINY_LOOP.length);
    expect(pieced).toEqual(notesIn(TINY, 0, 3 * LOOP, 'day'));
  });

  it('an empty or reversed window, or one before the song, has no notes', () => {
    expect(notesIn(TINY, 3, 3, 'day')).toEqual([]);
    expect(notesIn(TINY, 5, 2, 'day')).toEqual([]);
    expect(notesIn(TINY, -10, 0, 'day')).toEqual([]);
    expect(notesIn(TINY, -10, STEP, 'day')).toHaveLength(2);
  });

  it('a score bar in no section never plays', () => {
    const notes = notesIn(TINY, 0, 5 * LOOP, 'day');
    expect(notes).toHaveLength(5 * TINY_LOOP.length);
    expect(notes.some((n) => n.pitch === 60)).toBe(false);
  });

  it('the night is the same song slower, without its muted parts', () => {
    const slow = stepSec(TINY, TINY.night.tempo);
    const night = notesIn(TINY, 0, 2 * LOOP_STEPS * slow, 'night');
    const dayLoop = TINY_LOOP.filter(([, part]) => !TINY.night.mute.includes(part));
    expect(night.map((n) => folded(n, slow))).toEqual([...dayLoop, ...dayLoop]);
    expect(night[2]?.t).toBeCloseTo(4 * slow, 9);
    expect(night[0]?.dur).toBeCloseTo(2 * slow, 9);
    // The night loop is longer: a day-length window holds less than a full night loop.
    expect(notesIn(TINY, 0, LOOP, 'night').length).toBeLessThan(dayLoop.length);
  });
});

/** A context clock the test moves, the music bus's `active`, and the scheduler's timer. */
function rig() {
  const ctx = { currentTime: 10, state: 'running' as AudioContextState };
  let on = true;
  let tick = (): void => undefined;
  let period = 0;
  const played: { note: TimedNote; when: number; at: number }[] = [];
  const stop = startScheduler({
    ctx,
    song: TINY,
    variant: 'day',
    active: () => on,
    play: (note, when) => {
      played.push({ note, when, at: ctx.currentTime });
    },
    every: (ms, fn) => {
      period = ms;
      tick = fn;
      return () => {
        tick = () => undefined;
      };
    },
  });
  /** Moves the clock (if running) and the timer together: one tick per `period`. */
  const run = (sec: number, step = SCHEDULER.intervalMs / 1000): void => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      if (ctx.state === 'running') ctx.currentTime += step;
      tick();
    }
  };
  return {
    ctx,
    played,
    run,
    tick: () => {
      tick();
    },
    period: () => period,
    stop,
    setActive: (v: boolean) => {
      on = v;
    },
  };
}

const LEAD = SCHEDULER.leadMs / 1000;
const AHEAD = SCHEDULER.lookaheadMs / 1000;

/** No note goes into the past, none further than the look-ahead, none twice. */
function expectSane(played: { note: TimedNote; when: number; at: number }[]): void {
  for (const p of played) {
    expect(p.when).toBeGreaterThan(p.at);
    expect(p.when - p.at).toBeLessThanOrEqual(AHEAD + 1e-9);
  }
  const keys = played.map((p) => `${p.note.part}@${p.when.toFixed(6)}`);
  expect(new Set(keys).size).toBe(keys.length);
}

describe('startScheduler', () => {
  it('ticks at the configured interval and places the whole song, in order, on the audio clock', () => {
    const r = rig();
    expect(r.period()).toBe(SCHEDULER.intervalMs);
    r.tick();
    const origin = r.played[0]?.when ?? 0;
    expect(origin).toBeCloseTo(10 + LEAD, 9);
    r.run(2 * LOOP + 1);
    expectSane(r.played);
    const until = r.ctx.currentTime + AHEAD - origin;
    const expected = notesIn(TINY, 0, 2 * LOOP, 'day');
    expect(r.played.filter((p) => p.note.t < 2 * LOOP).map((p) => p.note)).toEqual(expected);
    for (const p of r.played) expect(p.when).toBeCloseTo(origin + p.note.t, 9);
    expect(r.played.every((p) => p.note.t < until)).toBe(true);
  });

  it('places nothing while the music bus is not active, and starts the song only when it is', () => {
    const r = rig();
    r.setActive(false);
    r.run(3);
    expect(r.played).toEqual([]);
    r.setActive(true);
    r.tick();
    expect(r.played[0]?.note.t).toBe(0);
    expect(r.played[0]?.when).toBeCloseTo(r.ctx.currentTime + LEAD, 9);
  });

  it('after an idle stretch it drops what fell behind instead of a burst', () => {
    const r = rig();
    r.run(1);
    r.setActive(false);
    r.run(4);
    const before = r.played.length;
    r.setActive(true);
    r.tick();
    const burst = r.played.slice(before);
    expect(burst.length).toBeGreaterThan(0);
    expectSane(r.played);
    // Only what is due inside the look-ahead window from now on.
    const nowSong = r.ctx.currentTime + LEAD - (r.played[0]?.when ?? 0);
    for (const p of burst) expect(p.note.t).toBeGreaterThanOrEqual(nowSong - 1e-9);
    expect(burst.length).toBeLessThanOrEqual(notesIn(TINY, nowSong, nowSong + AHEAD, 'day').length);
  });

  it('a timer that comes 2 s late never places notes in the past', () => {
    const r = rig();
    r.run(1);
    r.ctx.currentTime += 2;
    r.tick();
    r.run(LOOP);
    expect(r.played.length).toBeGreaterThan(TINY_LOOP.length);
    expectSane(r.played);
  });

  it('survives suspend and resume: the clock stands, nothing is placed twice or late, the song goes on', () => {
    const r = rig();
    r.run(3);
    const before = r.played.length;
    expect(before).toBeGreaterThan(0);
    r.ctx.state = 'suspended';
    r.run(30);
    expect(r.played.length).toBe(before);
    r.ctx.state = 'running';
    r.run(LOOP);
    expectSane(r.played);
    // The clock stood still while suspended: the song resumes where it was, with no note lost.
    const origin = r.played[0]?.when ?? 0;
    const placed = r.played.map((p) => p.note);
    expect(placed).toEqual(notesIn(TINY, 0, r.ctx.currentTime + AHEAD - origin, 'day'));
  });

  it('stop ends the ticks', () => {
    const r = rig();
    r.run(2);
    const before = r.played.length;
    expect(before).toBeGreaterThan(0);
    r.stop();
    r.run(2);
    expect(r.played).toHaveLength(before);
  });
});
