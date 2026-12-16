// M7-04: the song clock (ADR 025, SPEC §7.1). `notesIn` — the loop has no gap and no duplicate at its seam, whatever
// the windows; night tempo and muted parts. `createScheduler` — notes go on the audio clock inside the look-ahead
// window, never in the past; after a stretch with no ticks, a late tick or a standing clock it drops what fell behind
// instead of playing it as a burst. M7-08: one scheduler per variant (`from`: start mid-song), the hand-over bar
// (a clean bar line not placed yet) and the end of a playback (only the carried drone through the fade).
import { describe, expect, it } from 'vitest';
import { SCHEDULER, THEME } from '../../../src/audio/config.ts';
import { createScheduler, notesIn } from '../../../src/audio/scheduler.ts';
import type { Note, Song, TimedNote, Variant } from '../../../src/audio/song.ts';
import { HELD, stepSec, TINY, TINY_LOOP, VARIED, VARIED_LOOP } from './songs.ts';

const STEP = stepSec(TINY);
const LOOP_STEPS = 48;
const LOOP = LOOP_STEPS * STEP;
const close = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

/** A note as [loop step, part, pitch] (its time folded into the loop) — comparable with TINY_LOOP. */
const folded = (n: TimedNote, step = STEP, loopSteps = LOOP_STEPS): readonly [number, string, number] => {
  const s = Math.round(n.t / step);
  expect(close(n.t, s * step)).toBe(true);
  return [s % loopSteps, n.part, n.pitch];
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

  it('sections of different lengths, one score bar played by two of them', () => {
    const step = stepSec(VARIED);
    const steps = 20;
    const notes = notesIn(VARIED, 0, 2 * steps * step, 'day');
    expect(notes.map((n) => folded(n, step, steps))).toEqual([...VARIED_LOOP, ...VARIED_LOOP]);
    expect(notes[7]?.t).toBeCloseTo(steps * step, 9);
  });

  it('after 5000 loops the notes still fold to the grid and any cut gives each exactly once', () => {
    for (const [song, loopNotes, loopSteps] of [
      [TINY, TINY_LOOP, LOOP_STEPS],
      [VARIED, VARIED_LOOP, 20],
    ] as const) {
      const step = stepSec(song);
      const loop = loopSteps * step;
      const [a, b] = [4999 * loop, 5002 * loop];
      const whole = notesIn(song, a, b, 'day');
      expect(whole.map((n) => folded(n, step, loopSteps))).toEqual([...loopNotes, ...loopNotes, ...loopNotes]);
      const cuts = windows(5, b - a, 0.4).map((c) => a + Math.min(c, b - a));
      const pieced = cuts.slice(1).flatMap((t1, i) => notesIn(song, cuts[i] ?? a, t1, 'day'));
      expect(pieced).toEqual(whole);
    }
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

/** A context clock the test moves and a scheduler on it; `run` ticks once per scheduler interval. */
function rig(song: Song = TINY, variant: Variant = 'day', from?: { when: number; step: number }) {
  const ctx = { currentTime: 10 };
  const played: { note: TimedNote; when: number; at: number }[] = [];
  const s = createScheduler({
    ctx,
    song,
    variant,
    ...(from ? { from } : {}),
    play: (note, when) => {
      played.push({ note, when, at: ctx.currentTime });
    },
  });
  /** Moves the clock and ticks: one tick per `step`. */
  const run = (sec: number, step = SCHEDULER.intervalMs / 1000): void => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      ctx.currentTime += step;
      s.tick();
    }
  };
  return { ctx, played, run, s };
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

describe('createScheduler', () => {
  it('places the whole song, in order, on the audio clock from its first tick', () => {
    const r = rig();
    expect(r.s.started()).toBe(false);
    expect(r.s.handover()).toBeNull();
    r.s.tick();
    expect(r.s.started()).toBe(true);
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

  it('after a stretch with no ticks (the bus silent) it drops what fell behind instead of a burst', () => {
    const r = rig();
    r.run(1);
    r.ctx.currentTime += 4;
    const before = r.played.length;
    r.s.tick();
    const burst = r.played.slice(before);
    expect(burst.length).toBeGreaterThan(0);
    expectSane(r.played);
    const nowSong = r.ctx.currentTime + LEAD - (r.played[0]?.when ?? 0);
    for (const p of burst) expect(p.note.t).toBeGreaterThanOrEqual(nowSong - 1e-9);
    // The song kept its time under the silence: it goes on at the elapsed time, not where it stopped.
    expect(burst[0]?.note.t).toBeGreaterThan(4);
  });

  it('a standing clock (suspended) places nothing twice; the song goes on where it was', () => {
    const r = rig();
    r.run(3);
    const before = r.played.length;
    for (let i = 0; i < 20; i++) r.s.tick();
    expect(r.played).toHaveLength(before);
    r.run(LOOP);
    expectSane(r.played);
    const origin = r.played[0]?.when ?? 0;
    expect(r.played.map((p) => p.note)).toEqual(notesIn(TINY, 0, r.ctx.currentTime + AHEAD - origin, 'day'));
  });

  it('a variant plays its own timeline: the night slower, without its muted parts', () => {
    const r = rig(TINY, 'night');
    r.run(2 * LOOP);
    const origin = r.played[0]?.when ?? 0;
    expect(r.played.map((p) => p.note)).toEqual(notesIn(TINY, 0, r.ctx.currentTime + AHEAD - origin, 'night'));
    expect(r.played.some((p) => TINY.night.mute.includes(p.note.part))).toBe(false);
  });

  it('`from` starts the song at a step on a given audio time: the notes from that step on, none before', () => {
    const night = stepSec(HELD, HELD.night.tempo);
    const r = rig(HELD, 'night', { when: 12, step: 16 });
    r.run(6);
    expectSane(r.played);
    expect(r.played[0]?.when).toBeCloseTo(12, 9);
    expect(r.played[0]?.note.t).toBeCloseTo(16 * night, 9);
    for (const p of r.played) {
      expect(p.when).toBeGreaterThanOrEqual(12 - 1e-9);
      expect(p.when).toBeCloseTo(12 + p.note.t - 16 * night, 9);
    }
  });
});

describe('Scheduler.handover', () => {
  const STEP_H = stepSec(HELD);
  const BAR = 8;

  it('is the first bar line not placed yet that no flute note crosses', () => {
    const r = rig(HELD);
    r.s.tick();
    const origin = r.played[0]?.when ?? 0;
    // Placed up to now + look-ahead: bar 0 is placed, bar line 8 is crossed by the tie 4–10 → 16.
    const h = r.s.handover();
    expect(h?.step).toBe(2 * BAR);
    expect(h?.when).toBeCloseTo(origin + 2 * BAR * STEP_H, 9);
    // Past bar 16: the next clean one is 24, then 32 (the next loop's first bar).
    r.run(2 * BAR * STEP_H);
    expect(r.s.handover()?.step).toBe(3 * BAR);
    r.run(BAR * STEP_H);
    expect(r.s.handover()?.step).toBe(4 * BAR);
  });

  it('never a bar line whose notes were already placed', () => {
    const r = rig(HELD);
    for (let i = 0; i < 200; i++) {
      r.run(0.05);
      const h = r.s.handover();
      if (!h) throw new Error('started');
      const placedUntil = Math.max(...r.played.map((p) => p.when));
      expect(h.when).toBeGreaterThan(placedUntil);
      expect(h.when).toBeGreaterThan(r.ctx.currentTime + LEAD);
      expect(h.step % BAR).toBe(0);
    }
  });

  it(`with no clean bar line within THEME.maxWaitBars (${String(THEME.maxWaitBars)}) it takes the first one`, () => {
    // A tie over every bar line of a 16-bar loop.
    const longTied: Song = {
      ...HELD,
      bars: 16,
      sections: [{ at: 0, bars: 16 }],
      parts: [
        {
          id: 'tune',
          instrument: 'sopilka',
          notes: Array.from({ length: 15 }, (_, b): Note => [(b + 1) * BAR - 2, 74, 4, 0.8]),
        },
      ],
    };
    const r = rig(longTied);
    r.s.tick();
    expect(r.s.handover()?.step).toBe(BAR);
  });
});

describe('Scheduler.end', () => {
  it('from `at` only the carried voices (the drone) are placed, until `end`; after it nothing', () => {
    const r = rig(HELD);
    r.s.tick();
    const h = r.s.handover();
    if (!h) throw new Error('started');
    const end = h.when + 1.5;
    r.s.end(h.when, end);
    r.run(20);
    expectSane(r.played);
    for (const p of r.played) {
      expect(p.when).toBeLessThan(end);
      if (p.when >= h.when - 1e-9) expect(THEME.carry).toContain(p.note.instrument);
    }
    // The drone's next note on the bar line is placed: the held drone joins it instead of releasing under the fade.
    expect(r.played.some((p) => p.note.instrument === 'drone' && Math.abs(p.when - h.when) < 1e-9)).toBe(true);
    // The flute's last note ends by the bar line (the hand-over bar is clean): no overlap with the new playback.
    const flutes = r.played.filter((p) => p.note.instrument === 'sopilka');
    expect(Math.max(...flutes.map((p) => p.when + p.note.dur))).toBeLessThanOrEqual(h.when + 1e-9);
  });
});
