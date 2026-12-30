// M8-14, M6-13: what the scene shows of the shop, the fair day and the weather — read by the render bridge only.
import { describe, expect, it } from 'vitest';
import { fairRunning, weatherView, wornCosmetics } from '../../../src/core/scene-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { weatherAt, weatherChanges } from '../../../src/core/systems/meta-time.ts';

const T0 = 1_780_315_800_000;
const fresh = (): GameState => createInitialState({ seed: 1, now: T0 });

describe('fairRunning (M8-14)', () => {
  it('is off in a new game', () => {
    expect(fairRunning(fresh())).toBe(false);
  });

  it('runs while the state clock is before `boosts.fairUntil`, and not from its end on', () => {
    const s = fresh();
    const at = (lastSeen: number): GameState => ({
      ...s,
      time: { ...s.time, lastSeen },
      boosts: { fairUntil: T0 + 1000, visitor: null },
    });
    expect(fairRunning(at(T0))).toBe(true);
    expect(fairRunning(at(T0 + 999))).toBe(true);
    expect(fairRunning(at(T0 + 1000))).toBe(false);
  });
});

describe('wornCosmetics (M8-14)', () => {
  it('is empty with nothing equipped', () => {
    expect(wornCosmetics(fresh())).toEqual([]);
  });

  it('lists every equipped cosmetic once, in one order whatever the order they were put on', () => {
    const s = fresh();
    const a: GameState = {
      ...s,
      shop: {
        ...s.shop,
        equipped: { windmill: 'khortytsia.windmill', banner: 'starter.banner', house: 'starter.rushnyk' },
      },
    };
    const b: GameState = {
      ...s,
      shop: {
        ...s.shop,
        equipped: { house: 'starter.rushnyk', banner: 'starter.banner', windmill: 'khortytsia.windmill' },
      },
    };
    expect(wornCosmetics(a)).toEqual(['khortytsia.windmill', 'starter.banner', 'starter.rushnyk']);
    expect(wornCosmetics(b)).toEqual(wornCosmetics(a));
  });
});

describe('weatherView (M6-13)', () => {
  const DAY = 86_400_000;
  const at = (lastSeen: number, tzOffsetMin = 0): GameState => {
    const s = fresh();
    return { ...s, time: { ...s.time, lastSeen }, settings: { ...s.settings, tzOffsetMin } };
  };
  const changes = weatherChanges(1, T0, T0 + 7 * DAY);

  it('is the economy’s weather, since the change that began it, with the weather before', () => {
    expect(changes.length).toBeGreaterThan(20);
    changes.forEach((start, i) => {
      const end = changes[i + 1] ?? start + 1;
      for (const t of [start, Math.floor((start + end) / 2), end - 1]) {
        const v = weatherView(at(t));
        expect(v.weather).toBe(weatherAt(1, t));
        expect(v.since).toBe(start);
        expect(v.before).toBe(weatherAt(1, start - 1));
        expect(v.before).not.toBe(v.weather);
      }
    });
  });

  it('is one view for a whole stretch, and each stretch draws its own', () => {
    const draws = changes.map((start, i) => {
      const end = changes[i + 1] ?? start + 1;
      expect(weatherView(at(end - 1))).toEqual(weatherView(at(start)));
      return weatherView(at(start)).draw;
    });
    expect(new Set(draws).size).toBe(draws.length);
  });

  it('takes the season of the player’s own week', () => {
    const monday = Date.UTC(2027, 1, 1); // 00:00 UTC, the winter week over (ADR 031)
    expect(weatherView(at(monday)).season).toBe('spring');
    expect(weatherView(at(monday, -60)).season).toBe('winter');
    expect(weatherView(at(monday - 1)).season).toBe('winter');
  });
});
