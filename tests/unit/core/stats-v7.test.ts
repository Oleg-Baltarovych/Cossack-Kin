// The v7 counters the play moves (plan M8-04, ADR 022): storms weathered (whole game, monotone — land 1's
// `stormsSurvived` belongs to the land), tiers reached by buying, pysanky earned. The save gate holds pysanky =
// earned − spent and the tiers/storms floors, so every source must count — a missed one would refuse the game's own save.
import { describe, expect, it } from 'vitest';
import { FARM, SICH } from '../../../src/content/economy.ts';
import { landOf } from '../../../src/content/lands.ts';
import { PYSANKY_MAX } from '../../../src/content/monetization.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { applyAction } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import { tier } from '../../../src/core/economy.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { grantReward } from '../../../src/core/systems/reward.ts';
import { resettle } from '../../../src/core/systems/prestige.ts';
import { bloomed } from './prestige-states.ts';
import { land1, stormsOf } from './land1.ts';

const T0 = 1_763_400_000_000;
const HOUR = 3600 * 1000;
const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v)) as unknown;
const gate = (s: GameState): string => {
  const r = validateState(json(s));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};

/** A land-1 game with the windmill past the storm goal, every beat seen (the economy only), ducats and glory to spend. */
function windy(seed: number): GameState {
  const s = createInitialState({ seed, now: T0 });
  const mill = landOf('khortytsia').bloomGoal.windmillLevel;
  return {
    ...s,
    story: { seen: [...STORY_BEAT_IDS.filter((id) => id.startsWith('khortytsia.'))] },
    village: { ...land1(s.village), levels: { ...land1(s.village).levels, windmill: mill } },
    stats: {
      ...s.stats,
      tiersReached:
        tier(
          mill,
          FARM.milestones.map((m) => m.level),
        ) + 1,
    },
  };
}

describe('stats.storms (v7): storms weathered in the whole game', () => {
  it('advance and applyOffline count each storm the land weathers into stats.storms too', () => {
    for (const seed of [1, 2, 3]) {
      const s = windy(seed);
      for (const r of [advance(s, T0 + 8 * HOUR), applyOffline(s, T0 + 8 * HOUR)]) {
        const weathered = stormsOf(r.state.village) - stormsOf(s.village);
        expect(r.state.stats.storms - s.stats.storms, `seed ${String(seed)}`).toBe(weathered);
      }
    }
    // Not vacuous: some seed sees a storm in 8 h.
    expect([1, 2, 3].some((seed) => advance(windy(seed), T0 + 8 * HOUR).state.stats.storms > 0)).toBe(true);
  });

  it('a move keeps the count (the land 1 counter goes with the land)', () => {
    const s = bloomed(2);
    const before = { ...s, stats: { ...s.stats, storms: stormsOf(s.village) + 4 } };
    const moved = resettle(before);
    if (typeof moved === 'string') throw new Error(moved);
    expect(moved.state.village.mechanic.kind).toBe('nets');
    expect(moved.state.stats.storms).toBe(before.stats.storms);
  });
});

describe('stats.tiersReached (v7): tiers reached by buying', () => {
  it('a farm buy over two milestones counts two; one within a tier counts none', () => {
    const s0 = createInitialState({ seed: 1, now: T0 });
    const milestones = FARM.milestones.map((m) => m.level);
    const [first, second] = milestones;
    if (first === undefined || second === undefined) throw new Error('content: two farm milestones');
    const id = landOf('khortytsia').buildingIds[0];
    if (id === undefined) throw new Error('content: a building');
    const v = land1(s0.village);
    const s: GameState = {
      ...s0,
      story: { seen: [...STORY_BEAT_IDS.filter((b) => b.startsWith('khortytsia.'))] },
      currencies: { ...s0.currencies, ducats: Big.from(1e30) },
      village: { ...v, levels: { ...v.levels, [id]: first - 1 } },
      stats: { ...s0.stats, tiersReached: tier(first - 1, milestones) + 1 },
    };
    // To the top: past every milestone from the first one on.
    const r = applyAction(s, { type: 'buyBuilding', id, mode: 'max' }, T0);
    const to = r.state.village.levels[id as keyof typeof r.state.village.levels];
    const gained = tier(to, milestones) - tier(first - 1, milestones);
    expect(gained).toBeGreaterThanOrEqual(2);
    expect(r.state.stats.tiersReached - s.stats.tiersReached).toBe(gained);
    const at = { ...s, village: { ...v, levels: { ...v.levels, [id]: first } } };
    const within = applyAction(at, { type: 'buyBuilding', id, mode: 1 }, T0);
    expect(within.state.stats.tiersReached).toBe(s.stats.tiersReached);
  });

  it('a Sich buy over a milestone counts it', () => {
    const s0 = createInitialState({ seed: 1, now: T0 });
    const first = SICH.milestones[0];
    const s: GameState = {
      ...s0,
      currencies: { ...s0.currencies, glory: Big.from(1e30) },
      village: { ...s0.village, sichLevels: { ...s0.village.sichLevels, walls: first - 1 } },
    };
    const r = applyAction(s, { type: 'buySich', id: 'walls', mode: 1 }, T0);
    expect(r.state.village.sichLevels.walls).toBe(first);
    expect(r.state.stats.tiersReached - s.stats.tiersReached).toBe(1);
  });
});

describe('stats.pysankyEarned (v7): every pysanky gained is earned', () => {
  it('a pysanky reward counts as earned', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    const r = grantReward(s, { kind: 'pysanky', n: 3 });
    expect([r.state.currencies.pysanky, r.state.stats.pysankyEarned]).toEqual([3, 3]);
  });

  it("a raid's pysanky count as earned on the claim", () => {
    const s0 = bloomed(1);
    const slot = s0.raids.slots.findIndex((x) => x.kind !== 'idle');
    const x = s0.raids.slots[slot];
    if (x === undefined || x.kind === 'idle') throw new Error('setup: a raid on the road');
    const raid = { ...x.raid, success: true, loot: { ...x.raid.loot, pysanky: 2 } };
    const s = {
      ...s0,
      raids: { ...s0.raids, slots: s0.raids.slots.map((y, i) => (i === slot ? { kind: x.kind, raid } : y)) },
    };
    const r = applyAny(s, { type: 'claimRaid', slot }, raid.returnAt);
    expect(r.state.stats.pysankyEarned - s.stats.pysankyEarned).toBe(2);
    expect(r.state.currencies.pysanky - s.currencies.pysanky).toBe(2);
  });

  it('a gain near PYSANKY_MAX is clamped to the ceiling and counted as earned only so far: the save still validates', () => {
    const s0 = createInitialState({ seed: 1, now: T0 });
    const held = PYSANKY_MAX - 2;
    const s = {
      ...s0,
      currencies: { ...s0.currencies, pysanky: held },
      stats: { ...s0.stats, pysankyEarned: held + 10, pysankySpent: 10 },
    };
    const r = grantReward(s, { kind: 'pysanky', n: 5 });
    expect([r.state.currencies.pysanky, r.state.stats.pysankyEarned]).toEqual([PYSANKY_MAX, held + 12]);
    expect(gate(r.state)).toBe('ok');
    expect(grantReward(r.state, { kind: 'pysanky', n: 3 }).state).toBe(r.state);
  });

  it('a new game passes the gate with the v7 counters at 0', () => {
    expect(gate(createInitialState({ seed: 5, now: T0 }))).toBe('ok');
  });
});
