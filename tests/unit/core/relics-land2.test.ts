// Relics by land (plan M5-13, Q14; SPEC §3.4 «Реліквії», §2.4 «2–3 реліквії краю»): each relic is found only on the
// raids of its own land. The roll, the pity's «left to find», the treasury list and hint and the save gate read the
// land of the state (a raid slot: the land of its region). Land 1 is unchanged: its rolls never give a land-2 relic,
// its treasury lists only its own three. Relics found in a land left behind keep acting and stay in the treasury.
import { describe, expect, it } from 'vitest';
import { RAID_TIER_IDS, RAID_TIERS, REGIONS, tierRank, type RaidTierId } from '../../../src/content/raids.ts';
import {
  RELIC_DEFS,
  RELIC_IDS,
  RELICS,
  pityThreshold,
  relicsOfLand,
  type RelicId,
} from '../../../src/content/relics.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { relicHint, relicsView } from '../../../src/core/raid-selectors.ts';
import { modifierSources } from '../../../src/core/modifiers.ts';
import { createRng } from '../../../src/core/rng.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { previewRaid, type RaidRoll } from '../../../src/core/systems/raids.ts';
import { claimedPity, rollRaid } from '../../../src/core/systems/raids-actions.ts';
import { moved } from './prestige-states.ts';

const T0 = 1_763_400_000_000;
const LAND1: readonly RelicId[] = relicsOfLand('khortytsia').map((r) => r.id);
const LAND2: readonly RelicId[] = relicsOfLand('velykyi-luh').map((r) => r.id);
const PITY_TIERS = RAID_TIER_IDS.filter((t) => tierRank(t) >= tierRank(RELICS.pityMinTier));
const tierDef = (id: RaidTierId) => RAID_TIERS.find((t) => t.id === id) ?? fail(`content: ${id}`);

function fail(why: string): never {
  throw new Error(why);
}

function land1(o: { rngSeed?: number; relics?: readonly RelicId[]; pity?: number } = {}): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return {
    ...s,
    rng: createRng(o.rngSeed ?? 1),
    story: { seen: [...STORY_BEAT_IDS] },
    army: { infantry: 5000 },
    raids: { ...s.raids, pity: o.pity ?? 0 },
    relics: o.relics ?? [],
  };
}

const LUH = moved(8);
function land2(o: { rngSeed?: number; relics?: readonly RelicId[]; pity?: number } = {}): GameState {
  return {
    ...LUH,
    rng: createRng(o.rngSeed ?? 1),
    army: { infantry: 5000 },
    raids: { ...LUH.raids, slots: LUH.raids.slots.map(() => ({ kind: 'idle' as const })), pity: o.pity ?? 0 },
    relics: o.relics ?? [],
  };
}

describe('content (Q14)', () => {
  it('land 2 has 2 relics, appended after land 1’s three, with existing effect kinds', () => {
    expect(LAND1).toEqual(['pernach', 'porokhivnytsia', 'kobza']);
    expect(LAND2).toHaveLength(2);
    expect(RELIC_IDS.slice(0, 3)).toEqual(LAND1);
    expect(RELIC_IDS.slice(3)).toEqual(LAND2);
    for (const r of RELIC_DEFS) expect(['power', 'loot', 'cultureCost']).toContain(r.effect.kind);
  });
});

describe('land 1 never finds a land-2 relic', () => {
  it('with land 1’s relics all held, no tier has a relic left: chance 0, no pity (as before M5-13)', () => {
    for (const tier of RAID_TIER_IDS) {
      const pre = previewRaid(land1({ relics: LAND1, pity: 0 }), tier);
      expect([pre.relicChance, pre.relicSure, pre.pityCounts], tier).toEqual([0, false, false]);
    }
  });

  it('a sure find (the pity) gives a land-1 relic, never a land-2 one', () => {
    for (const tier of PITY_TIERS) {
      const won = Array.from(
        { length: 60 },
        (_, i) => rollRaid(land1({ rngSeed: i + 1, pity: pityThreshold(0) - 1 }), tier, T0).roll,
      ).filter((r) => r.success);
      expect(won.length, tier).toBeGreaterThan(0);
      // The pity makes every success give a relic: none is null, each of land 1.
      for (const r of won) expect(LAND1, tier).toContain(r.loot.relic);
    }
  });

  it('the treasury lists land 1’s three; the hint ends once they are found', () => {
    expect(relicsView(land1()).map((r) => r.id)).toEqual(LAND1);
    expect(relicHint(land1({ relics: LAND1 }))).toBeNull();
  });
});

describe('land 2 finds only its own relics', () => {
  it('a sure find in land 2 gives a land-2 relic, even with land 1’s relics unfound', () => {
    for (const tier of PITY_TIERS) {
      const s = land2({ pity: pityThreshold(0) - 1 });
      const pre = previewRaid(s, tier);
      expect(pre.relicSure, tier).toBe(true);
      const got = rollRaid(s, tier, T0).roll.loot.relic;
      expect(got, tier).not.toBeNull();
      expect(LAND2, tier).toContain(got);
    }
  });

  it('with land 1’s relics held, land 2’s are still left to find (chance > 0, the pity counts)', () => {
    const s = land2({ relics: LAND1 });
    const pre = previewRaid(s, 'h1');
    expect(pre.relicChance).toBeGreaterThan(0);
    expect(pre.pityCounts).toBe(true);
  });

  it('the treasury: the found land-1 relics and land 2’s own; the hint stays while a land-2 relic is missing', () => {
    expect(relicsView(land2({ relics: ['pernach'] })).map((r) => r.id)).toEqual(['pernach', ...LAND2]);
    expect(relicHint(land2({ relics: LAND1 }))).not.toBeNull();
    expect(relicHint(land2({ relics: [...LAND1, ...LAND2] }))).toBeNull();
  });

  it('a relic found in land 1 keeps acting in land 2', () => {
    const with1 = modifierSources(land2({ relics: ['pernach'] }));
    expect(with1.some((m) => m.source.kind === 'relic' && m.source.id === 'pernach')).toBe(true);
  });
});

describe('the save gate: a slot’s relic belongs to the land of its region', () => {
  const tier = tierDef('h1');
  const slot = (region: string, relic: RelicId) => ({
    slots: [
      {
        kind: 'running',
        raid: {
          region,
          tier: tier.id,
          startedAt: T0,
          returnAt: T0 + tier.durationSec * 1000,
          success: true,
          rumor: false,
          loot: { ducats: '10', glory: '1', pysanky: 0, relic },
          hurries: 0,
        },
      },
      { kind: 'idle' },
      { kind: 'idle' },
    ],
    rumorDay: -1,
    pity: 0,
  });
  const json = (s: GameState, raids: unknown) => {
    const j = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
    const stats = j['stats'] as Record<string, number>;
    return { ...j, raids, relics: [], stats: { ...stats, raidsSent: (stats['raidsDone'] ?? 0) + 1 } };
  };
  const r1 = REGIONS.khortytsia[0].id;
  const r2 = REGIONS['velykyi-luh'][0].id;
  const [one, two] = [LAND2[0] ?? fail('relic'), 'pernach' as const];

  it('a land-2 region with a land-2 relic loads; with a land-1 relic it is refused', () => {
    expect(validateState(json(LUH, slot(r2, one))).ok).toBe(true);
    const bad = validateState(json(LUH, slot(r2, two)));
    expect(bad.ok ? 'ok' : bad.error.path).toBe('raids.slots.0.raid.loot.relic');
  });

  it('a squad from land 1 still away in land 2 may bring a land-1 relic, not a land-2 one', () => {
    expect(validateState(json(LUH, slot(r1, two))).ok).toBe(true);
    const bad = validateState(json(LUH, slot(r1, one)));
    expect(bad.ok ? 'ok' : bad.error.path).toBe('raids.slots.0.raid.loot.relic');
  });
});

describe('the pity counts per land (M5-13 review)', () => {
  const first = RELICS.pityAt[0];

  it('arriving in land 2 with land 1’s relics all found, the first land-2 relic is sure by pityAt[0]', () => {
    // `pityAt[0] − 1` qualifying successes without a relic: the next one is sure (land 2's own count is 0).
    const s = land2({ relics: LAND1, pity: first - 1 });
    expect(previewRaid(s, 'm30').relicSure).toBe(true);
    const got = rollRaid(s, 'm30', T0).roll;
    expect(got.success ? got.loot.relic : 'failed').not.toBeNull();
    expect(previewRaid(land2({ relics: LAND1, pity: first - 2 }), 'm30').relicSure).toBe(false);
  });

  it('the gate accepts a pity carried from land 1 above land 2’s own threshold (land 1 left with 2 relics)', () => {
    const carried = pityThreshold(2) - 1;
    expect(carried).toBeGreaterThanOrEqual(pityThreshold(0));
    // The moved game as saved (its own army and counters), with two land-1 relics and the pity it carried.
    const won = Math.max(2, LUH.stats.raidsWon);
    const stats = {
      ...LUH.stats,
      raidsWon: won,
      raidsDone: Math.max(won, LUH.stats.raidsDone),
      raidsSent: Math.max(won, LUH.stats.raidsSent),
    };
    const saved = {
      ...LUH,
      stats,
      relics: ['pernach', 'porokhivnytsia'] as const,
      raids: { ...LUH.raids, slots: LUH.raids.slots.map(() => ({ kind: 'idle' as const })), pity: carried },
    };
    const j: unknown = JSON.parse(JSON.stringify(saved));
    const r = validateState(j);
    expect(r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`).toBe('ok');
  });

  it('claimedPity on a land-2 raid: + 1 on a success while a land-2 relic is left, 0 on a find', () => {
    const region = REGIONS['velykyi-luh'][0].id;
    const raid = (relic: RelicId | null): RaidRoll => {
      const base = rollRaid(land2(), 'm30', T0).roll;
      return { ...base, region, success: true, loot: { ...base.loot, relic } };
    };
    const s = land2({ relics: LAND1, pity: 1 });
    expect(claimedPity(s, raid(null))).toBe(2);
    expect(claimedPity(s, raid(LAND2[0] ?? fail('relic')))).toBe(0);
    // Capped below land 2's own threshold (land 1's three found do not raise it).
    expect(claimedPity(land2({ relics: LAND1, pity: first - 1 }), raid(null))).toBe(first - 1);
  });

  it('relicsView in land 2: Тулумбас from 30 min, Печатка Війська from 1 h', () => {
    const v = relicsView(land2());
    expect(v.map((r) => [r.id, r.fromTier])).toEqual([
      ['tulumbas', 'm30'],
      ['pechatka', 'h1'],
    ]);
  });
});
