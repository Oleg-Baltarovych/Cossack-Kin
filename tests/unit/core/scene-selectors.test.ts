// M8-14: what the scene shows of the shop and the fair day — read by the render bridge only.
import { describe, expect, it } from 'vitest';
import { fairRunning, wornCosmetics } from '../../../src/core/scene-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';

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
