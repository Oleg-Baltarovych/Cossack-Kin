// Monetization content integrity (plan M8-03, SPEC §4.1–§4.3, ADR 021/022): ad placements of M8 only, caps in
// content, the 7-day calendar, sinks within their limits, Play products without prices, cosmetics without power, and
// the §4.2 «never sold» list: nothing sold may touch regalia, glory, levels, the legacy tree, relics, raid chance, land
// access, the Bloom or a permanent income ×N.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { LANDS, landOf } from '../../../src/content/lands.ts';
import {
  ADS,
  AD_PLACEMENTS,
  type AdPlacementDef,
  type AdReward,
  CALENDAR,
  COSMETICS,
  COSMETIC_IDS,
  COSMETIC_SET_IDS,
  SINKS,
  SINK_IDS,
} from '../../../src/content/monetization.ts';
import {
  COSMETIC_SETS,
  PRODUCTS,
  PRODUCT_IDS,
  type ProductDef,
  type ProductGrant,
} from '../../../src/content/products.ts';
import { STORK } from '../../../src/content/meta-time.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

/** As shipped: ids are stored in saves (`ads.counts`, `shop`, `purchases`) — append only (plan M8-03 AC). */
const SHIPPED = {
  placements: [
    'return',
    'fair',
    'raidHurry',
    'raidDouble',
    'dailyReroll',
    'calendarDouble',
    'weeklyDouble',
    'gift',
    // M6-04 (SPEC §4.3): stork, news of the day, visitor — sparse caps, no save bump (ADR 022).
    'stork',
    'news',
    'visitor',
  ],
  sinks: ['raidSlot', 'offlineHour', 'tailwind', 'reroll'],
  products: ['noAds', 'starter', 'basketS', 'basketM', 'basketL'],
  sets: ['starter', 'khortytsia', 'velykyi-luh'],
  cosmetics: [
    'starter.rushnyk',
    'starter.banner',
    'khortytsia.banner',
    'khortytsia.windmill',
    'khortytsia.tavern',
    'velykyi-luh.banner',
    'velykyi-luh.boatyard',
    'velykyi-luh.ferry',
  ],
};

/**
 * SPEC §4.2 «Не продається ніколи», as grant kinds: regalia, glory, building levels, legacy ranks, relics, raid
 * success chance, land/mechanic access, a Bloom skip, a permanent income ×N, culture.
 */
const NEVER_SOLD = [
  'regalia',
  'glory',
  'gloryMinutes',
  'levels',
  'buildingLevel',
  'sichLevel',
  'legacyRank',
  'relic',
  'raidChance',
  'land',
  'mechanic',
  'bloom',
  'incomeMult',
  'cultureRank',
  'heroLevel',
];
/** What a sink, a product or a cosmetic set may grant (SPEC §4.2 «Що продається за писанки», the Play products). */
const SOLD_KINDS = [
  'raidSlots',
  'offlineCapSec',
  'steadyIncome',
  'incomeMinutes',
  'reroll',
  'pysanky',
  'entitlement',
  'cosmetics',
];

/** Every `kind` string anywhere inside a value. */
function kinds(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(kinds);
  if (typeof value !== 'object' || value === null) return [];
  const own = (value as Record<string, unknown>)['kind'];
  return [...(typeof own === 'string' ? [own] : []), ...Object.values(value).flatMap(kinds)];
}

/** Every key anywhere inside a value. */
function keys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keys);
  if (typeof value !== 'object' || value === null) return [];
  return [...Object.keys(value), ...Object.values(value).flatMap(keys)];
}

const whole = (n: number): boolean => Number.isInteger(n) && n > 0;
const shop = AREA_TABLES['shop'];

describe('ad placements and caps (SPEC §4.3, plan M8-03)', () => {
  it('lists the placements once each, append-only (M8, then M6); each has its row', () => {
    expect(AD_PLACEMENTS.slice(0, SHIPPED.placements.length)).toEqual(SHIPPED.placements);
    expect(new Set(AD_PLACEMENTS).size).toBe(AD_PLACEMENTS.length);
    expect(Object.keys(ADS.placements).sort()).toEqual([...AD_PLACEMENTS].sort());
  });

  it("M6's placements (SPEC §4.3): the stork tops an income catch up to the stork's ad income within its window, once a catch; news ×2 once a day; a visitor's buff ×2 once a visit", () => {
    expectTypeOf<AdPlacementDef<'stork'>['reward']>().toEqualTypeOf<Extract<AdReward, { kind: 'storkIncome' }>>();
    const stork = ADS.placements.stork;
    expect(stork.reward).toEqual({ kind: 'storkIncome', incomeSec: STORK.adIncomeSec, windowSec: STORK.adWindowSec });
    expect(STORK.adIncomeSec).toBeGreaterThan(STORK.incomeSec);
    expect(stork.cap).toEqual({ per: 'catch', n: 1 });
    expect(ADS.placements.news.cap).toEqual({ per: 'day', n: 1 });
    expect(ADS.placements.visitor.cap).toEqual({ per: 'visit', n: 1 });
    expect(ADS.placements.news.reward.mult).toBeGreaterThan(1);
    expect(ADS.placements.visitor.reward.mult).toBeGreaterThan(1);
  });

  it('each placement can carry only its own reward kind (typed: the fair cannot pay a gift)', () => {
    expectTypeOf<AdPlacementDef<'fair'>['reward']>().toEqualTypeOf<Extract<AdReward, { kind: 'fair' }>>();
    expectTypeOf<AdPlacementDef<'gift'>['reward']>().toEqualTypeOf<Extract<AdReward, { kind: 'gift' }>>();
    expectTypeOf<AdPlacementDef<'return'>['reward']>().toEqualTypeOf<Extract<AdReward, { kind: 'returnDouble' }>>();
    expect(ADS.placements.fair.reward.kind).toBe('fair');
  });

  it('every cap is a whole count; a daily cap never exceeds the daily total of all views', () => {
    expect(whole(ADS.dailyTotal)).toBe(true);
    for (const p of AD_PLACEMENTS) {
      const { cap } = ADS.placements[p];
      expect(whole(cap.n), p).toBe(true);
      if (cap.per === 'day') expect(cap.n, p).toBeLessThanOrEqual(ADS.dailyTotal);
    }
  });

  it('the 30-s gap binds a watched ad only; «Без реклами» skips it (Q10)', () => {
    expect(ADS.cooldownSec.watched).toBeGreaterThan(0);
    expect(ADS.cooldownSec.noAds).toBe(0);
  });

  it('the fair stacks whole boosts up to its ceiling; the return ×2 is bounded by the offline ceiling (Q16)', () => {
    const fair = ADS.placements.fair.reward;
    expect(fair.incomeMult).toBeGreaterThan(1);
    expect(fair.fairMaxSec % fair.fairSec).toBe(0);
    expect(fair.fairMaxSec).toBeGreaterThanOrEqual(fair.fairSec);
    const ret = ADS.placements.return.reward;
    expect(ret.returnDoubleCapSec).toBeGreaterThan(0);
    expect(ret.returnDoubleCapSec).toBeLessThanOrEqual(OFFLINE.ceilingSec);
    expect(ret.returnMinAwaySec).toBeGreaterThan(OFFLINE.returnMinSec);
  });

  it('a raid is hurried by a share of what is left; the gift pays whole pysanky with its own cooldown', () => {
    const hurry = ADS.placements.raidHurry.reward;
    const cut: number = hurry.cut;
    expect(cut > 0 && cut < 1).toBe(true);
    expect(ADS.placements.raidHurry.cap.per).toBe('raid');
    expect(ADS.placements.raidDouble.cap.per).toBe('raid');
    expect(ADS.placements.weeklyDouble.cap.per).toBe('week');
    const gift = ADS.placements.gift.reward;
    expect(whole(gift.pysanky)).toBe(true);
    expect(gift.cooldownSec).toBeGreaterThan(ADS.cooldownSec.watched);
  });
});

describe('daily calendar (SPEC §3.9, plan Q11)', () => {
  it('a 7-day cycle of whole pysanky, the 7th day the chest (the largest); opens from day 2 of the game', () => {
    expect(CALENDAR.pysanky).toHaveLength(7);
    expect(CALENDAR.pysanky.every(whole)).toBe(true);
    const last = CALENDAR.pysanky[CALENDAR.pysanky.length - 1] ?? 0;
    expect(CALENDAR.pysanky.every((n) => n <= last)).toBe(true);
    expect(CALENDAR.opensOnGameDay).toBeGreaterThan(1);
  });
});

describe('pysanky sinks (SPEC §4.2, plan M8-03, Q6, Q9)', () => {
  it('ids unique, append-only, each with its row', () => {
    expect(SINK_IDS.slice(0, SHIPPED.sinks.length)).toEqual(SHIPPED.sinks);
    expect(new Set(SINK_IDS).size).toBe(SINK_IDS.length);
    expect(Object.keys(SINKS).sort()).toEqual([...SINK_IDS].sort());
  });

  it('prices are whole pysanky; ranked prices rise; repeatable sinks have a daily cap', () => {
    for (const id of SINK_IDS) {
      const s = SINKS[id];
      const prices: readonly number[] = s.limit.kind === 'ranked' ? s.limit.prices : [s.limit.price];
      expect(prices.every(whole), id).toBe(true);
      if (s.limit.kind === 'ranked')
        expect(
          [...prices].sort((a, b) => a - b),
          id,
        ).toEqual(prices);
      if (s.limit.kind === 'daily') expect(whole(s.limit.perDay), id).toBe(true);
    }
  });

  it('the raid slot opens one slot past the free ones, within the save shape', () => {
    const g = SINKS.raidSlot.grant;
    expect(SINKS.raidSlot.limit.kind).toBe('once');
    expect(g.slots).toBe(RAIDS.slots + 1);
    expect(g.slots).toBeLessThanOrEqual(RAIDS.maxSlots);
  });

  it('offline hours never sell past the 24-h ceiling (the fold clamps to it — Q9)', () => {
    const s = SINKS.offlineHour;
    const total = s.limit.prices.length * s.grant.perRank;
    expect(total).toBeGreaterThan(0);
    expect(OFFLINE.capSec + total).toBeLessThanOrEqual(OFFLINE.ceilingSec);
  });
});

describe('Play products (SPEC §4.2, §4.4, ADR 021; AC 6)', () => {
  it('ids and Play ids unique, append-only; Play ids in the Play Console format', () => {
    expect(PRODUCT_IDS.slice(0, SHIPPED.products.length)).toEqual(SHIPPED.products);
    expect(Object.keys(PRODUCTS).sort()).toEqual([...PRODUCT_IDS].sort());
    const play = PRODUCT_IDS.map((id) => PRODUCTS[id].playId);
    expect(new Set(play).size).toBe(play.length);
    for (const p of play) expect(p).toMatch(/^[a-z0-9][a-z0-9_.]{0,99}$/);
  });

  it('carry no price of any kind: prices come only from Play (`formattedPrice`)', () => {
    for (const id of PRODUCT_IDS)
      expect(
        keys(PRODUCTS[id]).filter((k) => /price|cost|amount|micros/i.test(k)),
        id,
      ).toEqual([]);
  });

  it('a consumable grants only pysanky (typed); a non-consumable grants an entitlement (restored from Play)', () => {
    type Consumable = Extract<ProductDef, { type: 'consumable' }>;
    expectTypeOf<Consumable['grants'][number]>().toEqualTypeOf<Extract<ProductGrant, { kind: 'pysanky' }>>();
    for (const id of PRODUCT_IDS) {
      const p: ProductDef = PRODUCTS[id];
      if (p.type === 'nonConsumable') expect(kinds(p.grants), id).toContain('entitlement');
    }
  });

  it('the starter set: pysanky and the starter cosmetics, offered until a land past the built ones begins', () => {
    const s = PRODUCTS.starter;
    expect(kinds(s.grants).sort()).toEqual(['cosmetics', 'entitlement', 'pysanky']);
    expect(s.untilLand).toBeGreaterThan(LANDS.length);
  });
});

describe('cosmetics (SPEC §4.2, plan Q8)', () => {
  it('ids unique, append-only; each item belongs to a set that lists it', () => {
    expect(COSMETIC_IDS.slice(0, SHIPPED.cosmetics.length)).toEqual(SHIPPED.cosmetics);
    expect(COSMETIC_SET_IDS.slice(0, SHIPPED.sets.length)).toEqual(SHIPPED.sets);
    expect(Object.keys(COSMETICS).sort()).toEqual([...COSMETIC_IDS].sort());
    expect(Object.keys(COSMETIC_SETS).sort()).toEqual([...COSMETIC_SET_IDS].sort());
    for (const id of COSMETIC_IDS) {
      const c = COSMETICS[id];
      const items: readonly string[] = COSMETIC_SETS[c.set].items;
      expect(items, id).toContain(id);
    }
    for (const set of COSMETIC_SET_IDS)
      for (const item of COSMETIC_SETS[set].items) expect(COSMETICS[item].set, item).toBe(set);
  });

  it("a land set is bought with pysanky and decorates only its land's buildings; the starter set comes from Play", () => {
    for (const set of COSMETIC_SET_IDS) {
      const s = COSMETIC_SETS[set];
      if (s.source.kind === 'product') {
        expect(
          PRODUCTS[s.source.product].grants.some((g) => g.kind === 'cosmetics' && g.set === set),
          set,
        ).toBe(true);
        continue;
      }
      expect(whole(s.source.pysanky), set).toBe(true);
      const land: readonly string[] = landOf(s.source.land).buildingIds;
      for (const item of s.items) {
        const slot = COSMETICS[item].slot;
        if (slot !== 'banner' && slot !== 'house') expect(land, item).toContain(slot);
      }
    }
  });

  it('a cosmetic changes the look only: no effect, no modifier', () => {
    for (const id of COSMETIC_IDS) expect(Object.keys(COSMETICS[id]).sort(), id).toEqual(['nameKey', 'set', 'slot']);
  });
});

describe('«Не продається ніколи» (SPEC §4.2; AC 7)', () => {
  const sold = { SINKS, PRODUCTS, COSMETIC_SETS };

  it('every grant of a sink, a product or a cosmetic set is of a sellable kind, none of the never-sold ones', () => {
    const found = kinds(sold);
    expect(found.filter((k) => NEVER_SOLD.includes(k))).toEqual([]);
    const grantKinds = kinds([
      ...SINK_IDS.map((id) => SINKS[id].grant),
      ...PRODUCT_IDS.map((id) => PRODUCTS[id].grants),
    ]);
    expect(grantKinds.filter((k) => !SOLD_KINDS.includes(k))).toEqual([]);
  });

  it('no sold row names glory, regalia, relics, the legacy tree, raid chance, the Bloom or an income multiplier', () => {
    const forbidden = /glory|regalia|relic|legacy|chance|bloom|mult/i;
    expect(keys(sold).filter((k) => forbidden.test(k))).toEqual([]);
  });

  it('the scan sees a forbidden grant (guard against a scan that finds nothing)', () => {
    expect(kinds({ a: [{ kind: 'glory', minutes: 5 }] })).toContain('glory');
    expect(kinds(sold).length).toBeGreaterThan(SINK_IDS.length);
  });
});

describe('shop strings (M8-03): every name in the lazy shop table, uk and en, none at start', () => {
  it.each([
    ...SINK_IDS.map((id) => SINKS[id].nameKey),
    ...PRODUCT_IDS.map((id) => PRODUCTS[id].nameKey),
    ...COSMETIC_SET_IDS.map((id) => COSMETIC_SETS[id].nameKey),
    ...COSMETIC_IDS.map((id) => COSMETICS[id].nameKey),
  ])('%s', (key) => {
    expect(shop?.uk).toHaveProperty([key]);
    expect(shop?.en).toHaveProperty([key]);
    expect(MAIN_TABLES.uk).not.toHaveProperty([key]);
  });
});
