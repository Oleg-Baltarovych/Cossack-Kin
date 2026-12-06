import { describe, expect, it } from 'vitest';
import { BLOOM, FARM } from '../../../src/content/economy.ts';
import { KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { landOf } from '../../../src/content/lands.ts';
import { createInitialState, freshVillage, type GameState } from '../../../src/core/state.ts';
import { bloomStatus } from '../../../src/core/systems/bloom.ts';
import { land1, type Land1Village } from './land1.ts';

const T0 = 1_763_400_000_000;

function state(farm: number, sich: number, storms: number): GameState {
  const s = createInitialState({ seed: 1, now: T0 });
  const levels = Object.fromEntries(Object.keys(s.village.levels).map((k) => [k, farm])) as Land1Village['levels'];
  const sichLevels = Object.fromEntries(
    Object.keys(s.village.sichLevels).map((k) => [k, sich]),
  ) as GameState['village']['sichLevels'];
  return {
    ...s,
    village: { ...land1(s.village), levels, sichLevels, mechanic: { kind: 'wind', stormsSurvived: storms } },
  };
}

describe('bloomStatus (SPEC §3.6, plan Q6)', () => {
  it('all three conditions: farm ≥ 50, every open Sich building ≥ 25, the land goal (3 storms)', () => {
    expect(bloomStatus(state(BLOOM.farmLevel, BLOOM.sichLevel, KHORTYTSIA.bloomGoal.storms))).toEqual({
      farm: true,
      sich: true,
      goal: true,
      reached: true,
    });
  });

  it('each condition alone is not enough', () => {
    expect(bloomStatus(state(BLOOM.farmLevel - 1, 50, 9)).reached).toBe(false);
    expect(bloomStatus(state(FARM.levelMax, BLOOM.sichLevel - 1, 9)).reached).toBe(false);
    expect(bloomStatus(state(FARM.levelMax, 50, KHORTYTSIA.bloomGoal.storms - 1)).reached).toBe(false);
  });

  it('a Sich building still locked (the cannon foundry of land 5) does not block bloom', () => {
    const s = state(BLOOM.farmLevel, BLOOM.sichLevel, 3);
    const noCannons = { ...s, village: { ...land1(s.village), sichLevels: { ...s.village.sichLevels, cannonry: 0 } } };
    expect(bloomStatus(noCannons).sich).toBe(true);
  });
});

describe('bloomStatus in land 2: the goal is the catch (SPEC §3.7, plan M5-08)', () => {
  const luh = (catchTotal: number): GameState => {
    const s = state(BLOOM.farmLevel, BLOOM.sichLevel, 0);
    const v = freshVillage('velykyi-luh');
    if (v.id !== 'velykyi-luh') throw new Error('test setup: land 2 expected');
    const levels = Object.fromEntries(Object.keys(v.levels).map((k) => [k, BLOOM.farmLevel]));
    return {
      ...s,
      village: {
        ...v,
        levels: { ...v.levels, ...levels },
        sichLevels: s.village.sichLevels,
        mechanic: { ...v.mechanic, catchTotal },
      },
    };
  };
  const goal = landOf('velykyi-luh').bloomGoal.n;

  it('the catch at the goal blooms; one short does not; storms count for nothing there', () => {
    expect(bloomStatus(luh(goal))).toEqual({ farm: true, sich: true, goal: true, reached: true });
    expect(bloomStatus(luh(goal - 1))).toMatchObject({ goal: false, reached: false });
  });
});
