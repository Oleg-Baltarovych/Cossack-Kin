// Resettlement content integrity (plan M5-05, SPEC §3.5 «M5», §3.6 «Модель M5», ADR 018; Q4, Q5, Q7, Q11, Q12):
// `RESETTLE` rules every field of the game state, the legacy tree's prices rise, no reduction can pass its floor and
// no offline source can push any land past the 24 h ceiling with the deeper culture ranks and the legacy tree. The
// numbers are hypotheses (M5-10): the tests hold shapes and bounds, never values.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { CULTURE_DEEPER_RANKS, CULTURE_NODES, maxRankByLand } from '../../../src/content/culture.ts';
import { BLOOM, OFFLINE } from '../../../src/content/economy.ts';
import { EFFECT_FLOORS, EFFECT_KINDS, EFFECT_TARGETS, type EffectKind } from '../../../src/content/effects.ts';
import { HEROES } from '../../../src/content/heroes.ts';
import { LANDS, landOf, type LandDef } from '../../../src/content/lands.ts';
import { LEGACY_NODE_IDS, LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { PRESTIGE, RESETTLE, RESETTLE_PENDING_V6, type ResettleField } from '../../../src/content/prestige.ts';
import { RELIC_DEFS } from '../../../src/content/relics.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

/** The field a `RESETTLE` row rules: `currencies.ducats` → `currencies`. */
type TopOf<K> = K extends `${infer T}.${string}` ? T : K;
type Pending = (typeof RESETTLE_PENDING_V6)[number];

const EPS = 1e-9;
const top = (k: string): string => k.split('.')[0] ?? k;
const fieldsOf = (o: object): string[] => Object.keys(o).sort();

describe('RESETTLE: a row for every field of the game state (SPEC §3.6 «Таблиця переносу»)', () => {
  it('compile time: every GameState field has a row; every row names a GameState field or a pending v6 one', () => {
    expectTypeOf<Exclude<keyof GameState, TopOf<ResettleField>>>().toEqualTypeOf<never>();
    expectTypeOf<Exclude<TopOf<ResettleField>, keyof GameState>>().toEqualTypeOf<Pending>();
  });

  it('run time: the rows cover exactly the fields of a new game, plus the v6 fields still to come (M5-06)', () => {
    const state = createInitialState({ seed: 1, now: 1_000 });
    const tops = [...new Set(Object.keys(RESETTLE).map(top))];
    // M5-06 adds these fields: then delete them from RESETTLE_PENDING_V6 (this line fails until you do).
    for (const f of RESETTLE_PENDING_V6) expect(Object.keys(state), `${f} is in the state now`).not.toContain(f);
    expect(tops.sort()).toEqual([...fieldsOf(state), ...RESETTLE_PENDING_V6].sort());
  });

  it('a field ruled part by part has a row for each part and none for the whole', () => {
    const state = createInitialState({ seed: 1, now: 1_000 });
    const split = new Set(
      Object.keys(RESETTLE)
        .filter((k) => k.includes('.'))
        .map(top),
    );
    for (const f of split) {
      expect(Object.keys(RESETTLE), f).not.toContain(f);
      const parts = Object.keys(RESETTLE)
        .filter((k) => top(k) === f)
        .map((k) => k.slice(f.length + 1));
      expect(parts.sort(), f).toEqual(fieldsOf(state[f as keyof GameState] as object));
    }
  });

  it('SPEC §3.6: ducats, the village and the chain begin anew; what the move adds to grows; the rest is kept', () => {
    expectTypeOf(RESETTLE.village.rule).toEqualTypeOf<'reset'>();
    expectTypeOf(RESETTLE.tribute.rule).toEqualTypeOf<'credit'>();
    const rule = (k: ResettleField): string => RESETTLE[k].rule;
    for (const k of ['currencies.ducats', 'village', 'quests.chain'] as const) expect(rule(k), k).toBe('reset');
    expect(RESETTLE['currencies.glory']).toMatchObject({ rule: 'grow', how: 'credits' });
    expect(RESETTLE['currencies.regalia']).toMatchObject({ rule: 'grow', how: 'regalia' });
    expect(RESETTLE.completedVillages).toMatchObject({ rule: 'grow', how: 'appendLand' });
    expect(RESETTLE.stats).toMatchObject({ rule: 'grow', how: 'counters' });
    const kept: ResettleField[] = ['currencies.pysanky', 'culture', 'heroes', 'relics', 'army', 'raids', 'legacyTree'];
    for (const k of kept) expect(rule(k), k).toBe('carry');
    expect(rule('returnReport')).toBe('credit');
    expect(rule('tribute')).toBe('credit');
  });

  it('every summary line (labelKey) is in uk and en, in the lazy prestige table only', () => {
    const table = AREA_TABLES.prestige;
    const labels = Object.values(RESETTLE).flatMap((r) => ('labelKey' in r ? [r.labelKey] : []));
    expect(labels.length).toBeGreaterThan(0);
    for (const lang of ['uk', 'en'] as const)
      for (const k of labels) {
        expect(typeof table?.[lang][k], `${lang} ${k}`).toBe('string');
        expect(MAIN_TABLES[lang][k], `${lang} ${k} in the start table`).toBeUndefined();
      }
    // Nothing is lost and nothing paid out without a line (plan §0.1 П2): every reset and credit row is named.
    for (const [k, r] of Object.entries(RESETTLE))
      if (r.rule === 'reset' || r.rule === 'credit') expect('labelKey' in r, `${k} has a line`).toBe(true);
  });
});

describe('PRESTIGE (Q4, Q7)', () => {
  it("any land's Bloom (every farm building bought to the Bloom level) pays for the cheapest legacy rank, scale-free", () => {
    const cheapest = Math.min(...LEGACY_NODES.map((n) => legacyPrice(n, 0)));
    for (const land of LANDS) {
      // The least a land's lifetime can be at its Bloom: the farm levels it bought.
      const spent = land.buildings.reduce(
        (s, b) => s + (b.base * (b.growth ** BLOOM.farmLevel - 1)) / (b.growth - 1),
        0,
      );
      const regalia = Math.floor(
        PRESTIGE.regaliaMult * Math.sqrt((spent * land.scale) / (land.scale * PRESTIGE.regaliaBase)),
      );
      expect(regalia, land.id).toBeGreaterThanOrEqual(cheapest);
    }
  });

  it('the tribute: a share of income, and glory minutes per hour fewer than the hour (waiting never beats playing)', () => {
    expect(PRESTIGE.tributeIncomeShare).toBeLessThan(1);
    expect(PRESTIGE.tributeGloryMinPerHour).toBeLessThan(60);
  });
});

describe('the legacy tree (Q5, Q6)', () => {
  it('ids unique, listed in LEGACY_NODE_IDS order; the four nodes of Q5, no raid slot (Q6)', () => {
    expect(LEGACY_NODES.map((n) => n.id)).toEqual([...LEGACY_NODE_IDS]);
    expect(new Set(LEGACY_NODE_IDS).size).toBe(LEGACY_NODE_IDS.length);
    expect(LEGACY_NODES.map((n) => n.effect.kind).sort()).toEqual(
      ['autoBuy', 'income', 'offlineCapSec', 'startDucats'].sort(),
    );
  });

  it('prices: whole regalia, rising rank by rank, finite at the last rank', () => {
    for (const n of LEGACY_NODES) {
      expect(Number.isInteger(n.maxRank) && n.maxRank >= 1, n.id).toBe(true);
      const prices = Array.from({ length: n.maxRank }, (_, r) => legacyPrice(n, r));
      for (const p of prices) expect(Number.isSafeInteger(p) && p > 0, `${n.id} ${String(p)}`).toBe(true);
      for (let r = 1; r < prices.length; r++) expect(prices[r], n.id).toBeGreaterThan(prices[r - 1] ?? Infinity);
    }
  });

  it('a modifier effect names a known kind with a field target', () => {
    for (const n of LEGACY_NODES) {
      const e = n.effect;
      if (e.kind === 'autoBuy' || e.kind === 'startDucats') continue;
      expect(EFFECT_KINDS, n.id).toContain(e.kind);
      expect(EFFECT_TARGETS[e.kind].to, n.id).toBe('field');
    }
  });

  it('«Господар»: one interval a rank, whole seconds, faster each rank', () => {
    const steward = LEGACY_NODES.find((n) => n.effect.kind === 'autoBuy');
    const every = steward?.effect.kind === 'autoBuy' ? steward.effect.everySec : [];
    expect(every).toHaveLength(steward?.maxRank ?? -1);
    for (const s of every) expect(Number.isInteger(s) && s > 0).toBe(true);
    for (let i = 1; i < every.length; i++) expect(every[i]).toBeLessThan(every[i - 1] ?? 0);
  });

  it("«Скриня предків»: one rank adds at least a later land's own start purse (scale-free)", () => {
    const chest = LEGACY_NODES.find((n) => n.effect.kind === 'startDucats');
    const perRank = chest?.effect.kind === 'startDucats' ? chest.effect.perRank : 0;
    for (const land of LANDS.slice(1)) expect(perRank * land.scale, land.id).toBeGreaterThanOrEqual(land.start.ducats);
  });

  it('names and texts in uk and en, in the lazy prestige table only', () => {
    for (const lang of ['uk', 'en'] as const)
      for (const n of LEGACY_NODES)
        for (const k of [n.nameKey, n.textKey]) {
          expect(typeof AREA_TABLES.prestige?.[lang][k], `${lang} ${k}`).toBe('string');
          expect(MAIN_TABLES[lang][k], `${lang} ${k} in the start table`).toBeUndefined();
        }
    expect(fieldsOf(AREA_TABLES.prestige?.uk ?? {})).toEqual(fieldsOf(AREA_TABLES.prestige?.en ?? {}));
  });
});

describe('deeper culture ranks and glory prices by land (Q11, Q12)', () => {
  it('a land never lowers a max rank; land 1 adds none; every land on the road has a row', () => {
    expect(Object.keys(CULTURE_DEEPER_RANKS).sort()).toEqual(LANDS.map((l) => l.id).sort());
    expect(CULTURE_DEEPER_RANKS.khortytsia).toBe(0);
    for (let i = 1; i < LANDS.length; i++) {
      const [prev, land] = [LANDS[i - 1], LANDS[i]];
      if (!prev || !land) continue;
      expect(CULTURE_DEEPER_RANKS[land.id], land.id).toBeGreaterThanOrEqual(CULTURE_DEEPER_RANKS[prev.id]);
    }
    for (const n of CULTURE_NODES) expect(maxRankByLand(n, 'khortytsia'), n.id).toBe(n.maxRank);
  });

  it('glory prices: land 1 is the identity (gloryScale 1), later lands never cheaper', () => {
    expect(landOf('khortytsia').gloryScale).toBe(1);
    for (let i = 1; i < LANDS.length; i++)
      expect(LANDS[i]?.gloryScale).toBeGreaterThanOrEqual(LANDS[i - 1]?.gloryScale ?? Infinity);
  });
});

/** Σ of `kind` at every source's max in `land`: culture at the land's max rank, heroes, relics, the legacy tree. */
function maxSum(kind: EffectKind, land: LandDef): number {
  const culture = CULTURE_NODES.reduce(
    (s, n) => s + n.effects.reduce((a, e) => a + (e.kind === kind ? e.perRank : 0), 0) * maxRankByLand(n, land.id),
    0,
  );
  const heroes = HEROES.reduce(
    (s, h) => s + h.effects.reduce((a, e) => a + (e.kind === kind ? e.perRank : 0), 0) * h.levelMax,
    0,
  );
  const relics = RELIC_DEFS.reduce((s, r) => s + (r.effect.kind === kind ? r.effect.share : 0), 0);
  const legacy = LEGACY_NODES.reduce((s, n) => s + (n.effect.kind === kind ? n.effect.perRank * n.maxRank : 0), 0);
  return culture + heroes + relics + legacy;
}

describe('bounds in every land, every source at its max (SPEC §3.8, effects.ts floors)', () => {
  it.each(LANDS.map((l) => [l.id, l] as const))('%s: Σ max reduction ≤ 1 − floor', (_, land) => {
    for (const [kind, floor] of Object.entries(EFFECT_FLOORS) as [EffectKind, number][])
      expect(maxSum(kind, land), kind).toBeLessThanOrEqual(1 - floor + EPS);
  });

  it.each(LANDS.map((l) => [l.id, l] as const))(
    '%s: base + passive + culture (deeper ranks) + heroes + «Тиха пристань» ≤ the 24 h ceiling',
    (_, land) => {
      const passive = land.passive.kind === 'offline' ? land.passive.offlineCapSec : 0;
      expect(maxSum('offlineCapSec', land)).toBeGreaterThan(0);
      expect(OFFLINE.capSec + passive + maxSum('offlineCapSec', land)).toBeLessThanOrEqual(OFFLINE.ceilingSec);
    },
  );
});
