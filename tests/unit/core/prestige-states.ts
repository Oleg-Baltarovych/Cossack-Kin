// Test states for resettling (plan M5-08): a bloomed land-1 game with whatever the kin carries — glory, culture,
// heroes (their beats fired by `advance`), an army with a raid on the road, a return report waiting, legacy ranks —
// and the land-2 game a move from it leaves. Seeded variety only (no Math.random).
import { BLOOM } from '../../../src/content/economy.ts';
import { RAID_TIER_IDS } from '../../../src/content/raids.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { landOf } from '../../../src/content/lands.ts';
import { withLevels } from '../../../src/core/levels.ts';
import { isNetsVillage } from '../../../src/core/systems/village-mechanics/nets.ts';

const LAND2 = landOf('velykyi-luh');
import { resettle } from '../../../src/core/systems/prestige.ts';
import { land1 } from './land1.ts';

export const T0 = 1_763_400_000_000;
export const SEC = 1000;
export const HOUR = 3600 * SEC;

/** A land-1 game at its Bloom at about `T0 + 2 days`, varied by `seed`. */
export function bloomed(seed: number, opts: { report?: boolean; chest?: number } = {}): GameState {
  const s0 = createInitialState({ seed, now: T0 });
  const v = land1(s0.village);
  const levels = { ...v.levels };
  for (const id of Object.keys(levels) as (keyof typeof levels)[])
    levels[id] = BLOOM.farmLevel + ((seed * 7 + id.length) % 11);
  const sichLevels = { ...v.sichLevels };
  for (const id of SICH_BUILDING_IDS) sichLevels[id] = BLOOM.sichLevel + (seed % 4);
  const at = T0 + 48 * HOUR;
  const chest = opts.chest ?? seed % 3;
  let s: GameState = {
    ...s0,
    time: { lastSeen: at - SEC, maxSeen: at - SEC, created: T0 },
    currencies: {
      ducats: Big.from(3e9 * (1 + (seed % 5))),
      glory: Big.from(2e5 * (1 + (seed % 3))),
      regalia: seed % 4,
      pysanky: seed % 9,
    },
    village: {
      ...v,
      levels,
      sichLevels,
      lifetimeDucats: Big.from(1e13 * (1 + (seed % 6)) + seed * 1e9),
      mechanic: { kind: 'wind', stormsSurvived: 3 + (seed % 4) },
    },
    army: { infantry: 40 + seed },
    culture: { 'music.dumy': 1 + (seed % 3) },
    legacyTree: chest > 0 ? { chest, glory: 1 } : {},
    stats: {
      ...s0.stats,
      regaliaEarned: 50,
      // Save v7: pysanky held = earned − spent.
      pysankyEarned: seed % 9,
      legacyRanks: chest + 1,
      cultureRanks: 3,
      purchases: 900,
      hires: 40 + seed,
    },
  };
  s = advance(s, at).state;
  const raid = applyAny(s, { type: 'startRaid', slot: seed % 2, tier: RAID_TIER_IDS[0] }, at);
  s = raid.state;
  if (opts.report === true) {
    s = {
      ...s,
      returnReport: {
        awaySec: 3600,
        countedSec: 3600,
        capped: false,
        reason: 'normal',
        ducats: Big.from(4e12),
        glory: Big.from(5e3),
      },
    };
  }
  return s;
}

/** The land-2 game a move from `bloomed(seed)` leaves. */
export function moved(seed: number, opts: { chest?: number } = {}): GameState {
  const r = resettle(bloomed(seed, opts));
  if (typeof r === 'string') throw new Error(`test setup: resettle refused (${r})`);
  return r.state;
}

/** Land 2 at its Bloom: every building at the Bloom's levels and the catch goal hauled. */
export function bloomedLand2(seed: number): GameState {
  const s = moved(seed);
  const v = s.village;
  if (!isNetsVillage(v)) throw new Error('test setup: land 2 expected');
  const sichLevels = { ...v.sichLevels };
  for (const id of SICH_BUILDING_IDS) sichLevels[id] = BLOOM.sichLevel;
  const levels = Object.fromEntries(LAND2.buildingIds.map((id) => [id, BLOOM.farmLevel]));
  const village = withLevels({ ...v, sichLevels, mechanic: { ...v.mechanic, catchTotal: LAND2.bloomGoal.n } }, levels);
  return { ...s, village };
}
