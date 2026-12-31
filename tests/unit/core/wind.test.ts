import { describe, expect, it } from 'vitest';
import { KHORTYTSIA, type WindLevel } from '../../../src/content/villages/khortytsia.ts';
import { collectModifiers, weatherMultAt } from '../../../src/core/modifiers.ts';
import { createInitialState } from '../../../src/core/state.ts';
import {
  quietSeed,
  stormStarts,
  stormsSurvivedDuring,
  windAt,
  windBreakpoints,
} from '../../../src/core/systems/village-mechanics/wind.ts';

const SLOT_MS = KHORTYTSIA.mechanic.slotSec * 1000;
const DAY_MS = 24 * 3600 * 1000;
const T0 = 1_763_400_000_000;
const SEED = 0xc0ffee;

describe('wind: a pure function of (seed, time) (M1-07)', () => {
  it('gives the same answer for (seed, t) in any call order', () => {
    const times = Array.from({ length: 200 }, (_, i) => T0 + i * 137_000);
    const forward = times.map((t) => windAt(SEED, t));
    const backward = [...times]
      .reverse()
      .map((t) => windAt(SEED, t))
      .reverse();
    expect(backward).toEqual(forward);
  });

  it('is constant inside a slot and changes only on slot boundaries', () => {
    for (let i = 0; i < 300; i++) {
      const start = Math.floor(T0 / SLOT_MS) * SLOT_MS + i * SLOT_MS;
      expect(windAt(SEED, start + SLOT_MS - 1)).toBe(windAt(SEED, start));
    }
    for (const b of windBreakpoints(SEED, T0, T0 + DAY_MS)) {
      expect(b % SLOT_MS).toBe(0);
      expect(windAt(SEED, b)).not.toBe(windAt(SEED, b - 1));
    }
  });

  it('windBreakpoints lists every change in (from, to], in order, and nothing else', () => {
    const from = T0 + 123_456;
    const to = from + 2 * DAY_MS;
    const points = windBreakpoints(SEED, from, to);
    expect(points).toEqual([...points].sort((a, b) => a - b));
    for (const p of points) expect(p > from && p <= to).toBe(true);
    // Walk every slot boundary: a change appears in the list exactly when the wind differs across it.
    const first = (Math.floor(from / SLOT_MS) + 1) * SLOT_MS;
    const expected: number[] = [];
    for (let b = first; b <= to; b += SLOT_MS) if (windAt(SEED, b) !== windAt(SEED, b - 1)) expected.push(b);
    expect(points).toEqual(expected);
  });

  it('a different seed gives a different wind', () => {
    const a = Array.from({ length: 50 }, (_, i) => windAt(1, T0 + i * SLOT_MS));
    const b = Array.from({ length: 50 }, (_, i) => windAt(2, T0 + i * SLOT_MS));
    expect(a).not.toEqual(b);
  });

  it('over 30 days each level takes its content share (±0.03)', () => {
    const counts: Record<WindLevel, number> = { calm: 0, breeze: 0, storm: 0 };
    const slots = (30 * DAY_MS) / SLOT_MS;
    for (let i = 0; i < slots; i++) counts[windAt(SEED, T0 + i * SLOT_MS)] += 1;
    const total = KHORTYTSIA.mechanic.levels.reduce((s, l) => s + l.weight, 0);
    for (const l of KHORTYTSIA.mechanic.levels)
      expect(Math.abs(counts[l.id] / slots - l.weight / total)).toBeLessThan(0.03);
  });
});

describe('storms (M1-07)', () => {
  it('stormStarts lists the times a storm begins in (from, to]: a storm slot after a non-storm slot', () => {
    const from = T0;
    const to = T0 + 3 * DAY_MS;
    const starts = stormStarts(SEED, from, to);
    expect(starts.length).toBeGreaterThan(0);
    for (const s of starts) {
      expect(windAt(SEED, s)).toBe('storm');
      expect(windAt(SEED, s - 1)).not.toBe('storm');
      expect(s > from && s <= to).toBe(true);
    }
    // Splitting the interval anywhere finds the same starts (offline = many online ticks).
    const mid = T0 + 1.37 * DAY_MS;
    expect([...stormStarts(SEED, from, mid), ...stormStarts(SEED, mid, to)]).toEqual(starts);
  });
});

describe('the wind on the windmill (M1-07)', () => {
  it('collectModifiers(state, now): windmill × land passive × the wind multiplier now', () => {
    const s = createInitialState({ seed: SEED, now: T0 });
    const look = (id: WindLevel): number => KHORTYTSIA.mechanic.levels.find((l) => l.id === id)?.windmillMult ?? 0;
    for (let i = 0; i < 40; i++) {
      const now = T0 + i * SLOT_MS;
      const m = collectModifiers(s, now);
      // The day's multipliers on top (M6-07: the weather; a new game has no fair, so no deal).
      expect(m.buildingMult.windmill).toBe(
        KHORTYTSIA.passive.mult * look(windAt(SEED, now)) * weatherMultAt(s, now, 'windmill'),
      );
      expect(m.buildingMult.field).toBe(weatherMultAt(s, now, 'field'));
    }
  });
});

describe('storms survived toward the Bloom goal (M1-07)', () => {
  it('count the storms that begin while the windmill is at the goal level; none below it', () => {
    const from = T0;
    const to = T0 + 2 * DAY_MS;
    const goal = KHORTYTSIA.bloomGoal.windmillLevel;
    const all = stormStarts(SEED, from, to).length;
    expect(stormsSurvivedDuring(SEED, from, to, goal)).toBe(all);
    expect(stormsSurvivedDuring(SEED, from, to, goal + 10)).toBe(all);
    expect(stormsSurvivedDuring(SEED, from, to, goal - 1)).toBe(0);
  });
});

describe('quietSeed (M9-11): a new game starts without a storm', () => {
  const quiet = (seed: number, now: number): boolean => {
    const until = now + KHORTYTSIA.mechanic.quietStartSec * 1000;
    for (let t = now; t <= until; t += 30_000) if (windAt(seed, t) === 'storm') return false;
    return true;
  };

  it('takes the first drawn seed with no storm for the first minutes, and leaves a quiet one as it is', () => {
    let skipped = 0;
    for (let k = 0; k < 200; k++) {
      const now = T0 + k * 97_000;
      const drawn: number[] = [];
      const seed = quietSeed(() => {
        drawn.push(k * 1000 + drawn.length);
        return drawn.at(-1) ?? 0;
      }, now);
      expect(quiet(seed, now), `start ${String(k)}`).toBe(true);
      expect(seed).toBe(drawn.at(-1));
      expect(drawn.slice(0, -1).some((s) => quiet(s, now))).toBe(false);
      if (drawn.length > 1) skipped += 1;
    }
    expect(skipped).toBeGreaterThan(40);
  });

  it('ends on a draw that never gives a quiet one', () => {
    let stormy = 0;
    while (quiet(stormy, T0)) stormy += 1;
    expect(quietSeed(() => stormy, T0)).toBe(stormy);
  });
});
