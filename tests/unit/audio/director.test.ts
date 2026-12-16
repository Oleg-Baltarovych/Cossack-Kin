// M7-08: theme switching (SPEC §7.1, AC 1) — a land change, a land view and day ↔ night each hand the music from one
// playback to another with a 1.5 s crossfade on a bar line; the music playing is never cut (a theme not ready yet, or
// no land on screen, keeps it); the night boundary's flicker does not switch; one crossfade at a time.
import { describe, expect, it } from 'vitest';
import { SCHEDULER, THEME } from '../../../src/audio/config.ts';
import { createDirector, type Voices } from '../../../src/audio/director.ts';
import type { EnvPoint } from '../../../src/audio/dsp/envelope.ts';
import { moodOf } from '../../../src/audio/mood.ts';
import { stepSecOf } from '../../../src/audio/scheduler.ts';
import type { Song, TimedNote, Variant } from '../../../src/audio/song.ts';
import type { SongId } from '../../../src/audio/songs/index.ts';
import type { Crossfade, Theme } from '../../../src/audio/theme.ts';
import { HELD, TINY } from './songs.ts';

const TICK = SCHEDULER.intervalMs / 1000;
const FADE = THEME.crossfadeMs / 1000;

interface Started {
  readonly id: SongId;
  readonly variant: Variant;
  readonly level: number;
  readonly notes: { note: TimedNote; when: number }[];
  readonly fades: (readonly EnvPoint[])[];
  released: number | null;
}

/** Two stand-in songs under the real ids: HELD plays as Khortytsia, TINY as Velykyi Luh. */
const SONG: Record<SongId, Song> = { khortytsia: HELD, 'velykyi-luh': TINY };

function rig(first: Theme | undefined = { song: 'khortytsia', variant: 'day' }) {
  const clock = { currentTime: 5, state: 'running' };
  let want: Theme | undefined = first;
  let on = true;
  const loaded = new Set<SongId>(['khortytsia', 'velykyi-luh']);
  const readyIds = new Set<SongId>(['khortytsia', 'velykyi-luh']);
  const started: Started[] = [];
  /** Clock time of each start and each release call (by start index); the most playbacks unreleased after a tick. */
  const startedAt: number[] = [];
  const releasedAt: number[] = [];
  let most = 0;
  const d = createDirector({
    clock,
    active: () => on,
    want: () => want,
    load: (id) => (loaded.has(id) ? SONG[id] : undefined),
    ready: (id) => readyIds.has(id),
    start: (_song, id, variant, level): Voices => {
      const s: Started = { id, variant, level, notes: [], fades: [], released: null };
      started.push(s);
      startedAt.push(clock.currentTime);
      const index = started.length - 1;
      return {
        play: (note, when) => s.notes.push({ note, when }),
        fade: (points) => s.fades.push(points),
        release: (t) => {
          s.released = t;
          releasedAt[index] = clock.currentTime;
        },
      };
    },
  });
  const run = (sec: number): void => {
    for (let t = 0; t < sec - 1e-9; t += TICK) {
      if (clock.state === 'running') clock.currentTime += TICK;
      d.tick();
      most = Math.max(most, started.filter((x) => x.released === null).length);
    }
  };
  return {
    clock,
    d,
    started,
    startedAt,
    releasedAt,
    get most() {
      return most;
    },
    run,
    loaded,
    readyIds,
    want: (t: Theme | undefined) => {
      want = t;
    },
    active: (v: boolean) => {
      on = v;
    },
  };
}

/** The crossfade just planned, checked against what both playbacks did. */
function expectCrossfade(r: ReturnType<typeof rig>, from: Started, to: Started): Crossfade {
  const plan = r.d.state().crossfade;
  if (!plan) throw new Error('no crossfade');
  // On a bar line of the old playback's song, ahead of everything it had placed.
  expect(to.notes[0]?.when ?? Number.POSITIVE_INFINITY).toBeGreaterThanOrEqual(plan.at - 1e-9);
  expect(plan.end - plan.at).toBeCloseTo(FADE, 9);
  // The old one: from the bar line only its carried drone, nothing from the fade's end; its level falls to 0.
  for (const n of from.notes) {
    expect(n.when).toBeLessThan(plan.end);
    if (n.when >= plan.at - 1e-9) expect(THEME.carry).toContain(n.note.instrument);
  }
  expect(from.fades.at(-1)).toEqual(plan.out);
  expect(plan.out.at(-1)?.[1]).toBe(0);
  // The new one starts at the old level and moves to its own.
  expect(to.level).toBe(from.fades.at(-1)?.[0]?.[1]);
  expect(to.fades.at(-1)).toEqual(plan.in);
  return plan;
}

describe('createDirector', () => {
  it('plays the wanted theme once its song and opening buffers are ready — not before', () => {
    const r = rig();
    r.readyIds.delete('khortytsia');
    r.run(2);
    expect(r.started).toEqual([]);
    expect(r.d.state()).toEqual({ theme: null, playing: false, crossfade: null });
    r.readyIds.add('khortytsia');
    r.run(1);
    expect(r.started.map((s) => [s.id, s.variant, s.level])).toEqual([['khortytsia', 'day', 1]]);
    expect(r.d.state().playing).toBe(true);
    expect(r.started[0]?.notes[0]?.note.t).toBe(0);
  });

  it('places nothing while the music bus is silent or the context not running', () => {
    const r = rig();
    r.active(false);
    r.run(2);
    expect(r.started).toEqual([]);
    r.active(true);
    r.clock.state = 'suspended';
    r.run(2);
    expect(r.started).toEqual([]);
    r.clock.state = 'running';
    r.run(0.1);
    expect(r.started).toHaveLength(1);
  });

  it('a land change crossfades on a bar line to the new land’s theme from its beginning, then releases the old one', () => {
    const r = rig();
    r.run(3.4);
    r.want({ song: 'velykyi-luh', variant: 'day' });
    r.run(TICK);
    const [old, luh] = r.started;
    if (!old || !luh) throw new Error('two playbacks');
    expect(luh.id).toBe('velykyi-luh');
    const plan = expectCrossfade(r, old, luh);
    // Velykyi Luh from its first note, on the bar line.
    r.run(plan.end - r.clock.currentTime + 1);
    expect(luh.notes[0]?.note.t).toBe(0);
    expect(luh.notes[0]?.when).toBeCloseTo(plan.at, 9);
    // The bar line is HELD's (8 steps a bar), the first clean one not placed by then.
    const step = stepSecOf(HELD, 'day');
    const origin = old.notes[0]?.when ?? 0;
    const bar = Math.round((plan.at - origin) / step);
    expect(bar % HELD.meter.steps).toBe(0);
    expect(plan.at).toBeGreaterThan(Math.max(...old.notes.filter((n) => n.when < plan.at).map((n) => n.when)));
    // Released once silent; nothing more from it.
    expect(old.released).not.toBeNull();
    expect(old.released ?? 0).toBeGreaterThanOrEqual(plan.end + THEME.releaseMarginMs / 1000 - 1e-9);
    const placed = old.notes.length;
    r.run(10);
    expect(old.notes).toHaveLength(placed);
    expect(r.d.state().theme).toEqual({ song: 'velykyi-luh', variant: 'day' });
  });

  it('day → night after the hold: the same song goes on from the hand-over bar, slower, on its own scheduler', () => {
    const r = rig();
    r.run(2);
    r.want({ song: 'khortytsia', variant: 'night' });
    r.run(THEME.nightHoldSec - 0.5);
    expect(r.started).toHaveLength(1);
    r.run(1);
    const [day, night] = r.started;
    if (!day || !night) throw new Error('two playbacks');
    expect(night.variant).toBe('night');
    const plan = expectCrossfade(r, day, night);
    // The new level goes from the day's to the night's.
    expect(plan.in.at(-1)?.[1]).toBe(moodOf(HELD, 'night').gain);
    r.run(4);
    // Song position: the night's first note is the note of the hand-over bar's step, at the bar line.
    const dayStep = stepSecOf(HELD, 'day');
    const nightStep = stepSecOf(HELD, 'night');
    const origin = day.notes[0]?.when ?? 0;
    const barStep = Math.round((plan.at - origin) / dayStep);
    const first = night.notes[0];
    expect(first?.when).toBeCloseTo(plan.at, 9);
    expect((first?.note.t ?? 0) / nightStep).toBeCloseTo(barStep, 6);
    // No flute overlap: the day's last flute note ends by the bar line; the night's start on it or after.
    const flutes = (s: Started) => s.notes.filter((n) => n.note.instrument === 'sopilka');
    expect(Math.max(...flutes(day).map((n) => n.when + n.note.dur))).toBeLessThanOrEqual(plan.at + 1e-9);
    expect(Math.min(...flutes(night).map((n) => n.when))).toBeGreaterThanOrEqual(plan.at - 1e-9);
    // The drone is carried: the day's drone notes run unbroken through the fade (the held voice joins them).
    const drones = day.notes.filter((n) => n.note.instrument === 'drone');
    const covered = drones.reduce((t, n) => (n.when <= t + 1e-9 ? Math.max(t, n.when + n.note.dur) : t), origin);
    expect(covered).toBeGreaterThanOrEqual(plan.end - 1e-9);
  });

  it('a phase flickering around the night key never switches', () => {
    const r = rig();
    r.run(1);
    for (let i = 0; i < 30; i++) {
      r.want({ song: 'khortytsia', variant: i % 2 === 0 ? 'night' : 'day' });
      r.run(THEME.nightHoldSec / 3);
    }
    expect(r.started).toHaveLength(1);
  });

  it('a land not ready yet keeps the music playing; it crossfades in once ready', () => {
    const r = rig();
    r.loaded.delete('velykyi-luh');
    r.run(2);
    r.want({ song: 'velykyi-luh', variant: 'day' });
    const asked = r.clock.currentTime;
    r.run(12);
    expect(r.started).toHaveLength(1);
    // The old theme went on meanwhile.
    expect(Math.max(...(r.started[0]?.notes.map((n) => n.when) ?? []))).toBeGreaterThan(asked + 10);
    r.loaded.add('velykyi-luh');
    r.run(TICK);
    expect(r.started).toHaveLength(2);
  });

  it('no land on screen (between two worlds) keeps the music playing', () => {
    const r = rig();
    r.run(2);
    r.want(undefined);
    const asked = r.clock.currentTime;
    r.run(12);
    expect(r.started).toHaveLength(1);
    expect(Math.max(...(r.started[0]?.notes.map((n) => n.when) ?? []))).toBeGreaterThan(asked + 10);
  });

  it('a change during a crossfade waits for its end: never more than two playbacks at once', () => {
    const r = rig();
    r.run(2);
    r.want({ song: 'velykyi-luh', variant: 'day' });
    r.run(TICK);
    const plan = r.d.state().crossfade;
    if (!plan) throw new Error('crossfade');
    // A land view and back at once: the return waits for the first fade to end.
    r.want({ song: 'khortytsia', variant: 'day' });
    r.run(plan.end - r.clock.currentTime - 2 * TICK);
    expect(r.started).toHaveLength(2);
    r.run(4 * TICK);
    expect(r.started).toHaveLength(3);
    const [first, second, third] = r.started;
    expect(first?.released).not.toBeNull();
    expect(second?.released).toBeNull();
    expect(third?.id).toBe('khortytsia');
    // The first was released before the third started (on the tick the fade ended, the new crossfade planned after).
    expect(r.releasedAt[0]).toBeLessThanOrEqual(r.startedAt[2] ?? 0);
    expect(r.most).toBeLessThanOrEqual(2);
    // At any time at most two playbacks place notes.
    const spans = r.started.map((s) => [s.notes[0]?.when ?? 0, Math.max(...s.notes.map((n) => n.when))] as const);
    for (const [i, [a]] of spans.entries()) {
      const live = spans.filter(([s, e], j) => j !== i && s <= a && a <= e).length;
      expect(live).toBeLessThanOrEqual(1);
    }
  });

  it('a crossfade that ends while the music bus is silent (slider 0, page away) still releases the old playback', () => {
    const r = rig();
    r.run(2);
    r.want({ song: 'velykyi-luh', variant: 'day' });
    r.run(TICK);
    const plan = r.d.state().crossfade;
    if (!plan) throw new Error('crossfade');
    r.active(false);
    r.run(plan.release - r.clock.currentTime + TICK);
    expect(r.started[0]?.released ?? 0).toBeGreaterThanOrEqual(plan.release - 1e-9);
    // Silent: nothing placed meanwhile.
    expect(r.started[1]?.notes.every((n) => n.when < plan.at + 1)).toBe(true);
  });

  it('a new request after the crossfade is planned, before its bar line, does not release the old playback early', () => {
    const r = rig();
    r.run(2);
    r.want({ song: 'velykyi-luh', variant: 'day' });
    r.run(TICK);
    const plan = r.d.state().crossfade;
    if (!plan) throw new Error('crossfade');
    expect(plan.at).toBeGreaterThan(r.clock.currentTime);
    r.want({ song: 'khortytsia', variant: 'night' });
    r.run(plan.end - r.clock.currentTime - TICK);
    expect(r.started[0]?.released).toBeNull();
    expect(r.started).toHaveLength(2);
    expect(r.d.state().crossfade).toBe(plan);
    r.run(2 * TICK);
    expect(r.started[0]?.released ?? 0).toBeGreaterThanOrEqual(plan.release - 1e-9);
  });
});
