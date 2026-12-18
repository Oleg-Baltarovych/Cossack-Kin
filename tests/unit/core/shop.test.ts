// The shop in core (plan M8-10; SPEC §4.2, §4.4, §3.4, §3.8; ADR 021, 022): pysanky sinks (`buySink` — the 3rd raid
// slot, offline hours as source `shop`, «Попутний вітер»; `sinkOffer` is the preview and equals the grant), cosmetics
// (`buyCosmetic` a set, `equipCosmetic` per slot), Play purchases (`grantPurchase`: once per token hash, a
// non-consumable once per product; `setEntitlements`: the cache, the starter cosmetics). Every state a step leaves
// passes the save gate; an import clears the entitlement cache; resettling carries the shop and the purchases.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { landOf } from '../../../src/content/lands.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { PURCHASES_GRANTED_MAX, SINKS } from '../../../src/content/monetization.ts';
import { COSMETIC_SETS, PRODUCTS, type ProductId } from '../../../src/content/products.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { REWARD } from '../../../src/content/rewards.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { withLevels } from '../../../src/core/levels.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import type { ShopAction } from '../../../src/core/actions.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { foldSources, modifierSources, steadyModifiers } from '../../../src/core/modifiers.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { exportSave } from '../../../src/core/save/export.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { importSave } from '../../../src/core/save/decode.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { canStart, openSlotCount } from '../../../src/core/systems/raids.ts';
import { earnPysanky, rewardAmount, rewardRates } from '../../../src/core/systems/reward.ts';
import { applyShop, sinkOffer } from '../../../src/core/systems/shop.ts';
import { bloomed } from './prestige-states.ts';

/** 2025-11-17 17:20 UTC — a Monday. */
const T0 = 1_763_400_000_000;
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v)) as unknown;
const gate = (s: GameState): string => {
  const r = validateState(json(s));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const rejected = (events: readonly GameEvent[]): string | undefined => of(events, 'ActionRejected')[0]?.reason;

/** Runs a shop action and checks the state it leaves against the save gate. */
function run(s: GameState, action: ShopAction, now = s.time.lastSeen): ReturnType<typeof applyShop> {
  const r = applyShop(s, action, now);
  expect(gate(r.state), action.type).toBe('ok');
  return r;
}
const fresh = (seed = 5): GameState => createInitialState({ seed, now: T0 });
const rich = (s: GameState, n = 5000): GameState => earnPysanky(s, n);
const hash = (i: number): string => i.toString(16).padStart(64, '0');
/** A Play purchase in state PURCHASED; `acknowledged` — finished already (a restore), so never new. */
const grant = (productId: ProductId, i: number, acknowledged = false): ShopAction => ({
  type: 'grantPurchase',
  productId,
  tokenHash: hash(i),
  acknowledged,
});
const starterPysanky = (): number => {
  const g = PRODUCTS.starter.grants.find((x) => x.kind === 'pysanky');
  if (!g) throw new Error('test setup: the starter pack grants pysanky');
  return g.n;
};

describe('buySink: the 3rd raid slot (SPEC §3.4)', () => {
  it('opens slot 3 for good for its price; a second buy is refused', () => {
    const s = rich(fresh());
    expect(openSlotCount(s)).toBe(RAIDS.slots);
    expect(canStart(s, RAIDS.slots, 'm5')).toEqual({ ok: false, reason: 'range' });
    const r = run(s, { type: 'buySink', id: 'raidSlot' });
    expect(rejected(r.events)).toBeUndefined();
    expect(r.state.shop.owned).toContain('raidSlot');
    expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky - SINKS.raidSlot.limit.price);
    expect(r.state.stats.pysankySpent).toBe(s.stats.pysankySpent + SINKS.raidSlot.limit.price);
    expect(of(r.events, 'SinkBought')).toEqual([
      { type: 'SinkBought', id: 'raidSlot', pysanky: SINKS.raidSlot.limit.price, ducats: null },
    ]);
    expect(openSlotCount(r.state)).toBe(SINKS.raidSlot.grant.slots);
    expect(canStart(r.state, RAIDS.slots, 'm5')).not.toEqual({ ok: false, reason: 'range' });
    expect(rejected(run(r.state, { type: 'buySink', id: 'raidSlot' }).events)).toBe('max');
  });

  it('is refused for too few pysanky, with nothing spent', () => {
    const s = rich(fresh(), SINKS.raidSlot.limit.price - 1);
    const r = run(s, { type: 'buySink', id: 'raidSlot' });
    expect(rejected(r.events)).toBe('pysanky');
    expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky);
    expect(r.state.shop).toEqual(s.shop);
  });

  it('the gate lets a raid run in slot 3 only once the slot is bought', () => {
    const bought = run(rich(fresh()), { type: 'buySink', id: 'raidSlot' }).state;
    const s: GameState = { ...bought, army: { infantry: 40 }, stats: { ...bought.stats, hires: 40 } };
    const started = applyAny(s, { type: 'startRaid', slot: RAIDS.slots, tier: 'm5' }, s.time.lastSeen + SEC);
    expect(rejected(started.events)).toBeUndefined();
    expect(started.state.raids.slots[RAIDS.slots]?.kind).toBe('running');
    expect(gate(started.state)).toBe('ok');
    const unbought: GameState = { ...started.state, shop: { ...started.state.shop, owned: [] } };
    expect(gate(unbought)).toBe(`range at raids.slots.${String(RAIDS.slots)}.kind`);
  });
});

describe('buySink: offline hours (SPEC §3.8, Q9)', () => {
  it('each rank adds an hour as source `shop`, last in the sources, at its own price; past 3 ranks: max', () => {
    let s = rich(fresh());
    const base = steadyModifiers(s).offlineCapSec;
    const prices = SINKS.offlineHour.limit.prices;
    prices.forEach((price, i) => {
      const r = run(s, { type: 'buySink', id: 'offlineHour' });
      expect(rejected(r.events)).toBeUndefined();
      expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky - price);
      expect(r.state.shop.owned).toContain(`offlineHour.${String(i + 1)}`);
      s = r.state;
      expect(steadyModifiers(s).offlineCapSec).toBe(base + (i + 1) * SINKS.offlineHour.grant.perRank);
      expect(modifierSources(s).at(-1)).toEqual({
        field: 'offlineCapSec',
        source: { kind: 'shop' },
        share: (i + 1) * SINKS.offlineHour.grant.perRank,
      });
    });
    expect(rejected(run(s, { type: 'buySink', id: 'offlineHour' }).events)).toBe('max');
  });

  it('the fold clamps the offline cap to the 24-h ceiling, and an absence counts no more', () => {
    const land = landOf('khortytsia');
    const share = OFFLINE.ceilingSec;
    expect(foldSources([{ field: 'offlineCapSec', source: { kind: 'shop' }, share }], land, 1).offlineCapSec).toBe(
      OFFLINE.ceilingSec,
    );
    const steward = LEGACY_NODES.find((n) => n.effect.kind === 'offlineCapSec');
    if (!steward) throw new Error('test setup: a legacy node with the offline cap');
    const s: GameState = { ...fresh(), legacyTree: { [steward.id]: 40 } };
    expect(steadyModifiers(s).offlineCapSec).toBe(OFFLINE.ceilingSec);
    const back = applyOffline(s, T0 + 3 * DAY);
    expect(back.state.returnReport?.countedSec).toBe(OFFLINE.ceilingSec);
  });

  it('offline with 3 ranks: 3 days count min(base + ranks, ceiling); a 10-h absence equals ticking through it (0.1 %)', () => {
    let s = rich(fresh());
    for (let i = 0; i < SINKS.offlineHour.limit.prices.length; i += 1)
      s = run(s, { type: 'buySink', id: 'offlineHour' }).state;
    const ranks = SINKS.offlineHour.limit.prices.length;
    s = { ...s, village: withLevels(s.village, { field: 25, garden: 10 }) };
    const t = s.time.lastSeen;
    const want = Math.min(OFFLINE.capSec + ranks * OFFLINE.shopRankSec, OFFLINE.ceilingSec);
    expect(applyOffline(s, t + 3 * DAY).state.returnReport?.countedSec).toBe(want);
    const away = 10 * HOUR;
    expect(away / SEC).toBeLessThan(want);
    const report = applyOffline(s, t + away).state.returnReport;
    let ticked = s;
    for (let at = t + MIN; at <= t + away; at += MIN) ticked = advance(ticked, at).state;
    const gained = ticked.currencies.ducats.sub(s.currencies.ducats);
    if (!report) throw new Error('no report');
    expect(report.countedSec).toBe(away / SEC);
    expect(Math.abs(report.ducats.sub(gained.mul(OFFLINE.mult)).div(gained).toNumber())).toBeLessThan(1e-3);
  });

  it('a rank that adds nothing under the ceiling is refused (`full`), nothing spent', () => {
    const steward = LEGACY_NODES.find((n) => n.effect.kind === 'offlineCapSec');
    if (!steward) throw new Error('test setup');
    const s: GameState = rich({ ...fresh(), legacyTree: { [steward.id]: 40 } });
    expect(sinkOffer(s, 'offlineHour')).toEqual({ kind: 'refused', reason: 'full' });
    const r = applyShop(s, { type: 'buySink', id: 'offlineHour' }, s.time.lastSeen);
    expect(rejected(r.events)).toBe('full');
    expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky);
  });
});

describe('buySink: «Попутний вітер» (1 h of steady income, ≤ 4 a day)', () => {
  it('grants an hour of the steady rate — the fair does not double it — and the preview equals the grant', () => {
    const s0 = rich(fresh());
    const s: GameState = { ...s0, boosts: { fairUntil: s0.time.lastSeen + HOUR, visitor: null } };
    const offer = sinkOffer(s, 'tailwind');
    const ducats = rewardAmount(SINKS.tailwind.grant.reward, rewardRates(s), landOf(s.village.id)).amount;
    if (typeof ducats === 'number') throw new Error('test setup: the wind grants ducats');
    const r = run(s, { type: 'buySink', id: 'tailwind' });
    const bought = of(r.events, 'SinkBought');
    expect(bought).toHaveLength(1);
    expect(bought[0]?.ducats?.eq(ducats)).toBe(true);
    expect(offer).toEqual({ kind: 'ready', price: SINKS.tailwind.limit.price, events: bought });
    expect(r.state.currencies.ducats.eq(s.currencies.ducats.add(ducats))).toBe(true);
    expect(r.state.village.lifetimeDucats.eq(s.village.lifetimeDucats.add(ducats))).toBe(true);
    expect(r.state.shop.sinks.counts.tailwind).toBe(1);
  });

  it('at a very low income it pays the reward floor (`REWARD.minPerMinute`), like any reward in minutes', () => {
    const s = rich(fresh());
    const minutes = SINKS.tailwind.grant.reward.minutes;
    const floor = Big.from(minutes * REWARD.minPerMinute.ducats * landOf(s.village.id).scale);
    expect(
      rewardRates(s)
        .income.mul(minutes * 60)
        .lt(floor),
    ).toBe(true);
    const r = run(s, { type: 'buySink', id: 'tailwind' });
    expect(r.state.currencies.ducats.sub(s.currencies.ducats).eq(floor)).toBe(true);
    expect(sinkOffer(s, 'tailwind')).toEqual({
      kind: 'ready',
      price: SINKS.tailwind.limit.price,
      events: of(r.events, 'SinkBought'),
    });
  });

  it('every sink: the offer is what the action grants, or the reason it refuses', () => {
    let s = rich(fresh(), 2000);
    for (let i = 0; i < 12; i += 1) {
      for (const id of ['raidSlot', 'offlineHour', 'tailwind'] as const) {
        const offer = sinkOffer(s, id);
        const r = run(s, { type: 'buySink', id });
        if (offer.kind === 'ready') {
          expect(of(r.events, 'SinkBought')).toEqual(offer.events);
          expect(r.state.stats.pysankySpent - s.stats.pysankySpent).toBe(offer.price);
        } else expect(rejected(r.events)).toBe(offer.reason);
        s = r.state;
      }
    }
  });

  it('the daily limit holds to the last minute of the day and opens at midnight; a clock set back opens nothing', () => {
    const lastMinute = T0 + (DAY - (T0 % DAY)) - MIN; // 23:59 UTC (tz offset 0)
    let s = rich(fresh());
    s = { ...s, time: { ...s.time, lastSeen: lastMinute - HOUR, maxSeen: lastMinute - HOUR } };
    for (let i = 0; i < SINKS.tailwind.limit.perDay; i += 1)
      s = run(s, { type: 'buySink', id: 'tailwind' }, lastMinute).state;
    expect(sinkOffer(s, 'tailwind')).toEqual({ kind: 'refused', reason: 'cap' });
    expect(rejected(run(s, { type: 'buySink', id: 'tailwind' }, lastMinute).events)).toBe('cap');
    // A clock behind the last action: the action runs at the state's own time — still the same day.
    expect(rejected(run(s, { type: 'buySink', id: 'tailwind' }, lastMinute - DAY).events)).toBe('cap');
    const next = run(s, { type: 'buySink', id: 'tailwind' }, lastMinute + 2 * MIN);
    expect(rejected(next.events)).toBeUndefined();
    expect(next.state.shop.sinks).toEqual({ day: s.shop.sinks.day + 1, counts: { tailwind: 1 } });
  });

  it('the daily reroll is not a shop sink (it goes through `rerollDaily`)', () => {
    const s = rich(fresh());
    // The action type leaves the reroll out; a dispatcher that sends it anyway is refused.
    const action = { type: 'buySink', id: 'reroll' } as unknown as ShopAction; // a malformed dispatch on purpose
    expect(rejected(run(s, action).events)).toBe('range');
  });
});

describe('cosmetics (SPEC §4.2: looks only)', () => {
  it('a land set for pysanky: every item owned, spent once; again — max; another land or the product set — locked', () => {
    const s = rich(fresh());
    const set = COSMETIC_SETS.khortytsia;
    const r = run(s, { type: 'buyCosmetic', set: 'khortytsia' });
    expect(rejected(r.events)).toBeUndefined();
    expect(r.state.shop.owned).toEqual([...set.items]);
    expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky - set.source.pysanky);
    expect(of(r.events, 'CosmeticSetBought')).toEqual([
      { type: 'CosmeticSetBought', set: 'khortytsia', pysanky: set.source.pysanky },
    ]);
    expect(rejected(run(r.state, { type: 'buyCosmetic', set: 'khortytsia' }).events)).toBe('max');
    expect(rejected(run(s, { type: 'buyCosmetic', set: 'velykyi-luh' }).events)).toBe('locked');
    expect(rejected(run(s, { type: 'buyCosmetic', set: 'starter' }).events)).toBe('locked');
    expect(rejected(run(rich(fresh(), 10), { type: 'buyCosmetic', set: 'khortytsia' }).events)).toBe('pysanky');
  });

  it('equips an owned cosmetic in its own slot (`CosmeticChanged`), takes it off with null', () => {
    const owned = run(rich(fresh()), { type: 'buyCosmetic', set: 'khortytsia' }).state;
    expect(rejected(run(fresh(), { type: 'equipCosmetic', slot: 'banner', id: 'khortytsia.banner' }).events)).toBe(
      'locked',
    );
    expect(rejected(run(owned, { type: 'equipCosmetic', slot: 'house', id: 'khortytsia.banner' }).events)).toBe(
      'range',
    );
    const on = run(owned, { type: 'equipCosmetic', slot: 'banner', id: 'khortytsia.banner' });
    expect(on.state.shop.equipped).toEqual({ banner: 'khortytsia.banner' });
    expect(of(on.events, 'CosmeticChanged')).toEqual([
      { type: 'CosmeticChanged', slot: 'banner', id: 'khortytsia.banner' },
    ]);
    const again = run(on.state, { type: 'equipCosmetic', slot: 'banner', id: 'khortytsia.banner' });
    expect(of(again.events, 'CosmeticChanged')).toEqual([]);
    const off = run(on.state, { type: 'equipCosmetic', slot: 'banner', id: null });
    expect(off.state.shop.equipped).toEqual({});
    expect(of(off.events, 'CosmeticChanged')).toEqual([{ type: 'CosmeticChanged', slot: 'banner', id: null }]);
  });
});

describe('grantPurchase (ADR 021: once per token hash)', () => {
  it('a basket: its pysanky through `earnPysanky`, the token kept, `PurchaseGranted`', () => {
    const s = fresh();
    const r = run(s, grant('basketM', 1));
    const n = PRODUCTS.basketM.grants[0].n;
    expect(r.state.currencies.pysanky).toBe(n);
    expect(r.state.stats.pysankyEarned).toBe(n);
    expect(r.state.purchases.granted).toEqual([hash(1)]);
    expect(of(r.events, 'PurchaseGranted')).toEqual([{ type: 'PurchaseGranted', productId: 'basketM', pysanky: n }]);
  });

  it('a repeated token grants nothing and sends no event — not even a refusal', () => {
    const once = run(fresh(), grant('basketL', 7)).state;
    const twice = run(once, grant('basketL', 7), once.time.lastSeen);
    expect(twice.state).toEqual(once);
    expect(twice.events).toEqual([]);
  });

  it('an unacknowledged starter pack grants pysanky, the entitlement and its cosmetics once', () => {
    const r = run(fresh(), grant('starter', 2));
    const n = starterPysanky();
    expect(r.state.currencies.pysanky).toBe(n);
    expect(r.state.purchases.cache.starter).toBe(true);
    expect(r.state.shop.owned).toEqual([...COSMETIC_SETS.starter.items]);
    expect(of(r.events, 'PurchaseGranted')).toEqual([{ type: 'PurchaseGranted', productId: 'starter', pysanky: n }]);
  });

  it('two tokens for the same non-consumable: the second keeps its token and grants nothing, with no event', () => {
    const first = run(fresh(), grant('starter', 2)).state;
    const again = run(first, grant('starter', 3));
    expect(again.state.currencies).toEqual(first.currencies);
    expect(again.state.purchases.granted).toEqual([hash(2), hash(3)]);
    expect(again.events).toEqual([]);
  });

  it('a restore (acknowledged) with an empty `granted` and a cleared cache gives the rights and cosmetics, 0 pysanky', () => {
    // An old export imported after the purchase: the token is not in `granted`, the cache is cleared.
    const s = fresh();
    const r = run(s, grant('starter', 2, true));
    expect(r.state.currencies.pysanky).toBe(0);
    expect(r.state.stats.pysankyEarned).toBe(0);
    expect(r.state.purchases.cache.starter).toBe(true);
    expect(r.state.shop.owned).toEqual([...COSMETIC_SETS.starter.items]);
    expect(r.state.purchases.granted).toEqual([hash(2)]);
    expect(of(r.events, 'PurchaseGranted')).toEqual([]);
    expect(of(r.events, 'EntitlementsChanged')).toEqual([{ type: 'EntitlementsChanged', noAds: false, starter: true }]);
    // Acknowledged baskets were paid out when they were finished: never again.
    expect(run(s, grant('basketL', 3, true)).state.currencies.pysanky).toBe(0);
  });

  it('the ordering contract: entitlements set before an unfinished starter is granted would swallow its pysanky', () => {
    const early = run(fresh(), { type: 'setEntitlements', noAds: false, starter: true }).state;
    expect(run(early, grant('starter', 2)).state.currencies.pysanky).toBe(0);
  });

  it('a consumable token trimmed out of the latest 200 grants again if replayed (by design: Play never replays a consumed one)', () => {
    let s = fresh();
    for (let i = 1; i <= PURCHASES_GRANTED_MAX + 1; i += 1)
      s = applyShop(s, grant('basketS', i), s.time.lastSeen).state;
    expect(s.purchases.granted).not.toContain(hash(1));
    const replay = run(s, grant('basketS', 1));
    expect(replay.state.currencies.pysanky - s.currencies.pysanky).toBe(PRODUCTS.basketS.grants[0].n);
  });

  it('«Без реклами» sets only the cache: no pysanky, no shop item', () => {
    const s = fresh();
    const r = run(s, grant('noAds', 4));
    expect(r.state.purchases.cache.noAds).toBe(true);
    expect(r.state.currencies).toEqual(s.currencies);
    expect(r.state.shop).toEqual(s.shop);
    // Then Play says it is gone (a refund): the cache is the only place it lived.
    const gone = run(r.state, { type: 'setEntitlements', noAds: false, starter: false });
    expect(gone.state.purchases.cache.noAds).toBe(false);
    expect(gone.state.purchases.granted).toEqual([hash(4)]);
  });

  it('refuses a malformed token hash or an unknown product', () => {
    for (const tokenHash of [
      '',
      hash(1).toUpperCase().replace('0', 'A'),
      hash(1).slice(1),
      `${hash(1)}0`,
      'g'.repeat(64),
    ])
      expect(
        rejected(run(fresh(), { type: 'grantPurchase', productId: 'basketS', tokenHash, acknowledged: false }).events),
      ).toBe('range');
    const unknown = { type: 'grantPurchase', productId: 'basketXL', tokenHash: hash(1), acknowledged: false };
    expect(rejected(run(fresh(), unknown as unknown as ShopAction).events)).toBe('range'); // a malformed dispatch
  });

  it(`keeps the latest ${String(PURCHASES_GRANTED_MAX)} token hashes`, () => {
    let s = fresh();
    for (let i = 1; i <= 250; i += 1) s = applyShop(s, grant('basketS', i), s.time.lastSeen).state;
    expect(s.purchases.granted).toHaveLength(PURCHASES_GRANTED_MAX);
    expect(s.purchases.granted[0]).toBe(hash(51));
    expect(s.purchases.granted.at(-1)).toBe(hash(250));
    expect(gate(s)).toBe('ok');
  });
});

describe('setEntitlements (Play at each start; the save keeps a cache)', () => {
  it('writes the cache at the action time; `EntitlementsChanged` only when a right changed', () => {
    const s = fresh();
    const r = run(s, { type: 'setEntitlements', noAds: true, starter: false }, T0 + MIN);
    expect(r.state.purchases.cache).toEqual({ noAds: true, starter: false, checkedAt: T0 + MIN });
    expect(of(r.events, 'EntitlementsChanged')).toEqual([{ type: 'EntitlementsChanged', noAds: true, starter: false }]);
    const same = run(r.state, { type: 'setEntitlements', noAds: true, starter: false }, T0 + 2 * MIN);
    expect(same.state.purchases.cache.checkedAt).toBe(T0 + 2 * MIN);
    expect(of(same.events, 'EntitlementsChanged')).toEqual([]);
  });

  it('the starter set follows the entitlement: restored with it, taken off and away without it', () => {
    const restored = run(fresh(), { type: 'setEntitlements', noAds: false, starter: true });
    expect(restored.state.shop.owned).toEqual([...COSMETIC_SETS.starter.items]);
    expect(restored.state.currencies.pysanky).toBe(0);
    const worn = run(restored.state, { type: 'equipCosmetic', slot: 'house', id: 'starter.rushnyk' }).state;
    const refunded = run(worn, { type: 'setEntitlements', noAds: false, starter: false });
    expect(refunded.state.shop.owned).toEqual([]);
    expect(refunded.state.shop.equipped).toEqual({});
    expect(of(refunded.events, 'CosmeticChanged')).toEqual([{ type: 'CosmeticChanged', slot: 'house', id: null }]);
  });
});

describe('the save around the shop', () => {
  /** A game with a slot, an hour, a set worn, a basket and «Без реклами». */
  function shopped(): GameState {
    let s = rich(fresh());
    for (const a of [
      { type: 'buySink', id: 'raidSlot' },
      { type: 'buySink', id: 'offlineHour' },
      { type: 'buyCosmetic', set: 'khortytsia' },
      { type: 'equipCosmetic', slot: 'windmill', id: 'khortytsia.windmill' },
      grant('basketS', 9),
      grant('noAds', 10),
    ] as const satisfies readonly ShopAction[])
      s = run(s, a).state;
    return s;
  }

  it('an import clears the entitlement cache (rights come from Play, never from a file)', () => {
    const s = shopped();
    expect(s.purchases.cache.noAds).toBe(true);
    const r = importSave(exportSave(s), null);
    if (!r.ok) throw new Error(r.reason);
    expect(r.state.purchases.cache).toEqual({ noAds: false, starter: false, checkedAt: 0 });
    expect(r.state.purchases.granted).toEqual(s.purchases.granted);
    expect(r.state.shop).toEqual(s.shop);
  });

  it('resettling carries the shop, the purchases and the open 3rd slot', () => {
    const b = bloomed(3);
    let s = earnPysanky(b, 2000);
    s = run(s, { type: 'buySink', id: 'raidSlot' }).state;
    s = run(s, grant('noAds', 11)).state;
    s = run(s, { type: 'buyCosmetic', set: 'khortytsia' }).state;
    const r = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen);
    expect(rejected(r.events)).toBeUndefined();
    expect(r.state.village.id).toBe('velykyi-luh');
    expect(r.state.shop).toEqual(s.shop);
    expect(r.state.purchases).toEqual(s.purchases);
    expect(openSlotCount(r.state)).toBe(SINKS.raidSlot.grant.slots);
    expect(gate(r.state)).toBe('ok');
  });

  it('the shop actions go through `applyAny`', () => {
    const s = rich(fresh());
    expect(applyAny(s, { type: 'buySink', id: 'raidSlot' }, s.time.lastSeen)).toEqual(
      applyShop(s, { type: 'buySink', id: 'raidSlot' }, s.time.lastSeen),
    );
  });

  it('a cosmetic set of a land the kin has reached', () => {
    const s = earnPysanky(bloomed(2), 2000);
    const moved = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen).state;
    expect(rejected(run(moved, { type: 'buyCosmetic', set: 'velykyi-luh' }).events)).toBeUndefined();
    expect(rejected(run(moved, { type: 'buyCosmetic', set: 'khortytsia' }).events)).toBeUndefined();
  });
});

describe('the shop fixture (M8-10)', () => {
  it('v8-shop.json (captured: seed 7, 8 days, then the shop through the real actions) loads with its purchases', () => {
    const boot = chooseSave(readFileSync('tests/fixtures/saves/v8-shop.json', 'utf8').trim(), null, MIGRATIONS);
    if (boot.kind !== 'loaded') throw new Error(boot.kind);
    const s = boot.state;
    expect(openSlotCount(s)).toBe(SINKS.raidSlot.grant.slots);
    expect(s.shop.owned).toEqual(
      expect.arrayContaining(['raidSlot', 'offlineHour.1', ...COSMETIC_SETS.khortytsia.items]),
    );
    expect(s.shop.equipped).toEqual({ windmill: 'khortytsia.windmill', house: 'starter.rushnyk' });
    expect(s.shop.sinks.counts).toEqual({ tailwind: 1 });
    expect(s.purchases.granted).toHaveLength(2);
    expect(s.purchases.cache).toMatchObject({ noAds: false, starter: true });
    expect(s.stats.pysankyEarned - s.stats.pysankySpent).toBe(s.currencies.pysanky);
    // A token the fixture holds grants nothing again.
    const token = s.purchases.granted[0] ?? '';
    const again = applyShop(
      s,
      { type: 'grantPurchase', productId: 'basketL', tokenHash: token, acknowledged: false },
      s.time.lastSeen,
    );
    expect(again.state).toEqual(s);
  });
});
