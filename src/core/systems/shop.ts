// The shop — a lazy action group (ADR 020/021/022; plan M8-10; SPEC §4.2, §4.4, §3.4, §3.8): `applyShop` reduces the
// pysanky sinks, the cosmetics and the Play purchases through the one action skeleton (`applyWith`); `sinkOffer` runs
// the same sink step on the state at its own time, so the preview is the grant by construction. Nothing in the start
// chunk imports this module (import-guard test); the start holds only what the shop's items do: `openSlotCount`
// (raids.ts) and the source `shop` of the offline cap (modifiers.ts, clamped to `OFFLINE.ceilingSec`).
//   sinks      `once` (the 3rd raid slot) and `ranked` (offline hours, rank k after k − 1) are owned for good in
//              `shop.owned`; `daily` («Попутний вітер») counts in `shop.sinks` on day `max(sinks.day, questDay)` — a
//              clock set back or a zone moved west gives no new day. Pysanky go out only through `spendPysanky`.
//   purchases  once per token hash (`purchases.granted`, the latest `PURCHASES_GRANTED_MAX`): a repeated token is
//              ignored — no state change, no event, no refusal; a non-consumable already held (its entitlements in the
//              cache) keeps the token and grants nothing more; pysanky come in only through `earnPysanky`.
//   rights     `setEntitlements` writes Play's answer into the cache; the starter set's cosmetics follow the starter
//              entitlement (restored with it, taken off and away without it). The platform grants every unfinished
//              purchase before it sets the entitlements (M8-11), so a held product is one already paid out.
import {
  COSMETIC_IDS,
  COSMETICS,
  PURCHASES_GRANTED_MAX,
  SHOP_ITEM_IDS,
  SINK_IDS,
  SINKS,
  type CosmeticId,
  type CosmeticSetId,
  type CosmeticSlot,
  type ShopItemId,
} from '../../content/monetization.ts';
import { landOf, type VillageId } from '../../content/lands.ts';
import {
  COSMETIC_SETS,
  PRODUCT_IDS,
  PRODUCTS,
  type CosmeticSetDef,
  type Entitlement,
  type ProductDef,
  type ProductGrant,
  type ProductId,
} from '../../content/products.ts';
import { applyWith, type ActionResult, type ShopAction, type ShopSinkId } from '../actions.ts';
import type { GameEvent, RejectReason } from '../events.ts';
import { offlineRanks, steadyModifiers } from '../modifiers.ts';
import type { GameState, ShopState } from '../state.ts';
import { questDay } from './quests.ts';
import { openSlotCount } from './raids.ts';
import { earnPysanky, grantReward } from './reward.ts';
import { spendPysanky } from './spend.ts';

/** A sink now: its price and exactly the events buying it would send, or why not. */
export type SinkOffer =
  | { readonly kind: 'ready'; readonly price: number; readonly events: readonly GameEvent[] }
  | { readonly kind: 'refused'; readonly reason: RejectReason };

/** SHA-256 in lowercase hex (ADR 021; the save gate holds the same rule). */
const TOKEN_HASH = /^[0-9a-f]{64}$/;

/** Applies a shop action at `now` (through `applyWith`). */
export function applyShop(state: GameState, action: ShopAction, now: number): ActionResult {
  return applyWith(state, now, action.type, (s, at) => {
    switch (action.type) {
      case 'buySink':
        return buySink(s, action.id);
      case 'buyCosmetic':
        return buySet(s, action.set);
      case 'equipCosmetic':
        return equip(s, action.slot, action.id);
      case 'grantPurchase':
        return grantPurchase(s, action);
      case 'setEntitlements':
        return setEntitlements(s, action, at);
    }
  });
}

/** What buying sink `id` would do now — read at the state's own time (the action runs the same step). */
export function sinkOffer(state: GameState, id: ShopSinkId): SinkOffer {
  const r = buySink(state, id);
  if (typeof r === 'string') return { kind: 'refused', reason: r };
  return { kind: 'ready', price: r.state.stats.pysankySpent - state.stats.pysankySpent, events: r.events };
}

// --- sinks ---------------------------------------------------------------------------------------------------------

/** Today's daily-sink ledger: the stored one, or a fresh one on a later day. */
function today(s: GameState): ShopState['sinks'] {
  const day = Math.max(s.shop.sinks.day, questDay(s));
  return day === s.shop.sinks.day ? s.shop.sinks : { day, counts: {} };
}

const withOwned = (s: GameState, items: readonly ShopItemId[]): GameState => ({
  ...s,
  shop: { ...s.shop, owned: [...s.shop.owned, ...items.filter((x) => !s.shop.owned.includes(x))] },
});

/** `s` with `price` spent and the `SinkBought` event, or 'pysanky'. */
function paid(s: GameState, id: ShopSinkId, step: SinkStep): ActionResult | RejectReason {
  const spent = spendPysanky(step.next, step.price);
  if (spent === null) return 'pysanky';
  return { state: spent, events: [{ type: 'SinkBought', id, pysanky: step.price, ducats: step.ducats }] };
}
type SinkDucats = Extract<GameEvent, { type: 'SinkBought' }>['ducats'];

/** A sink bought, before it is paid for: its price, the state it leaves, the ducats it grants. */
interface SinkStep {
  readonly price: number;
  readonly next: GameState;
  readonly ducats: SinkDucats;
}

function buySink(s: GameState, id: ShopSinkId): ActionResult | RejectReason {
  const step = sinkStep(s, id);
  return typeof step === 'string' ? step : paid(s, id, step);
}

function sinkStep(s: GameState, id: ShopSinkId): SinkStep | RejectReason {
  switch (id) {
    case 'raidSlot': {
      if (s.shop.owned.includes('raidSlot')) return 'max';
      return { price: SINKS.raidSlot.limit.price, next: withOwned(s, ['raidSlot']), ducats: null };
    }
    case 'offlineHour': {
      const prices = SINKS.offlineHour.limit.prices;
      const rank = offlineRanks(s.shop) + 1;
      const item = SHOP_ITEM_IDS.find((x) => x === `offlineHour.${String(rank)}`);
      const price = prices[rank - 1];
      if (item === undefined || price === undefined) return 'max';
      const next = withOwned(s, [item]);
      // SPEC §3.8: a rank past the 24-h ceiling adds nothing — not sold.
      if (steadyModifiers(next).offlineCapSec <= steadyModifiers(s).offlineCapSec) return 'full';
      return { price, next, ducats: null };
    }
    case 'tailwind': {
      const sinks = today(s);
      const n = sinks.counts.tailwind ?? 0;
      const { price, perDay } = SINKS.tailwind.limit;
      if (n >= perDay) return 'cap';
      // A reward in minutes (steady rate, no wind of the moment, no fair; the `REWARD.minPerMinute` floor).
      const g = grantReward(s, SINKS.tailwind.grant.reward);
      const next: GameState = {
        ...g.state,
        shop: { ...s.shop, sinks: { ...sinks, counts: { ...sinks.counts, tailwind: n + 1 } } },
      };
      return { price, next, ducats: g.granted.currency === 'ducats' ? g.granted.amount : null };
    }
    default:
      // The daily reroll for pysanky is `rerollDaily`; anything else is not a sink.
      return 'range';
  }
}

// --- the shop page's views (M8-12): read at the state's own time, by the same steps the actions run ---------------

/** A sink's price and the pysanky still missing (0: affordable), or why it is not sold any more. */
export type SinkBuy =
  | { readonly kind: 'offer'; readonly price: number; readonly short: number }
  | { readonly kind: 'done'; readonly reason: 'max' | 'full' | 'cap' };

/** A sink on the page: «зараз → після» (slots, offline seconds) or the ducats «Попутний вітер» grants and today's left. */
export type SinkView =
  | { readonly id: 'raidSlot' | 'offlineHour'; readonly buy: SinkBuy; readonly now: number; readonly after: number }
  | {
      readonly id: 'tailwind';
      readonly buy: SinkBuy;
      readonly ducats: SinkDucats;
      readonly left: number;
      readonly perDay: number;
    };

const doneReason = (r: RejectReason): 'max' | 'full' | 'cap' => (r === 'full' || r === 'cap' ? r : 'max');

/** The sinks the shop sells, in content order (the daily reroll for pysanky is `rerollDaily`, on its quest). */
export const SHOP_SINK_IDS: readonly ShopSinkId[] = SINK_IDS.filter((id): id is ShopSinkId => id !== 'reroll');

export function sinkView(s: GameState, id: ShopSinkId): SinkView {
  const step = sinkStep(s, id);
  const buy: SinkBuy =
    typeof step === 'string'
      ? { kind: 'done', reason: doneReason(step) }
      : { kind: 'offer', price: step.price, short: Math.max(0, step.price - s.currencies.pysanky) };
  const next = typeof step === 'string' ? s : step.next;
  switch (id) {
    case 'raidSlot':
      return { id, buy, now: openSlotCount(s), after: openSlotCount(next) };
    case 'offlineHour':
      return { id, buy, now: steadyModifiers(s).offlineCapSec, after: steadyModifiers(next).offlineCapSec };
    case 'tailwind': {
      const { perDay } = SINKS.tailwind.limit;
      const left = Math.max(0, perDay - (today(s).counts.tailwind ?? 0));
      return { id, buy, ducats: typeof step === 'string' ? null : step.ducats, left, perDay };
    }
  }
}

/** A cosmetic set on the page: owned, for pysanky (short by…), not before its land, or only with a Play product. */
export type SetView =
  | { readonly kind: 'owned' }
  | { readonly kind: 'offer'; readonly price: number; readonly short: number }
  | { readonly kind: 'locked'; readonly land: VillageId }
  | { readonly kind: 'product' };

export function setView(s: GameState, set: CosmeticSetId): SetView {
  const def: CosmeticSetDef = COSMETIC_SETS[set];
  if (def.items.every((x) => s.shop.owned.includes(x))) return { kind: 'owned' };
  const src = def.source;
  if (src.kind !== 'pysanky') return { kind: 'product' };
  if (s.village.id !== src.land && !s.completedVillages.some((c) => c.id === src.land))
    return { kind: 'locked', land: src.land };
  return { kind: 'offer', price: src.pysanky, short: Math.max(0, src.pysanky - s.currencies.pysanky) };
}

/**
 * A Play product on the page: offered, owned (a non-consumable's rights in the cache — «Куплено»), or gone (the starter
 * set once its land has begun, SPEC §4.2: no timer); `pysanky`: what a new purchase of it grants.
 */
export interface ProductView {
  readonly kind: 'offer' | 'owned' | 'gone';
  readonly pysanky: number;
}

export function productView(s: GameState, id: ProductId): ProductView {
  const def: ProductDef = PRODUCTS[id];
  const pysanky = def.grants.reduce((n, g) => n + (g.kind === 'pysanky' ? g.n : 0), 0);
  const rights = def.grants.flatMap((g) => (g.kind === 'entitlement' ? [g.id] : []));
  if (def.type === 'nonConsumable' && rights.length > 0 && rights.every((r) => s.purchases.cache[r]))
    return { kind: 'owned', pysanky };
  if (def.untilLand !== undefined && landOf(s.village.id).number >= def.untilLand) return { kind: 'gone', pysanky };
  return { kind: 'offer', pysanky };
}

/** SPEC §4.5: the starter set is mentioned after the first Bloom (the kin has moved on) while it is still offered. */
export const starterMention = (s: GameState): boolean =>
  s.completedVillages.length > 0 && productView(s, 'starter').kind === 'offer';

// --- cosmetics -----------------------------------------------------------------------------------------------------

function buySet(s: GameState, set: CosmeticSetId): ActionResult | RejectReason {
  const def = Object.hasOwn(COSMETIC_SETS, set) ? COSMETIC_SETS[set] : undefined;
  if (def === undefined) return 'range';
  const src = def.source;
  // A product's set comes only with its purchase; a land's set once the kin has reached the land.
  if (src.kind !== 'pysanky') return 'locked';
  if (def.items.every((x) => s.shop.owned.includes(x))) return 'max';
  if (s.village.id !== src.land && !s.completedVillages.some((c) => c.id === src.land)) return 'locked';
  const spent = spendPysanky(withOwned(s, def.items), src.pysanky);
  if (spent === null) return 'pysanky';
  return { state: spent, events: [{ type: 'CosmeticSetBought', set, pysanky: src.pysanky }] };
}

function equip(s: GameState, slot: CosmeticSlot, id: CosmeticId | null): ActionResult | null | RejectReason {
  const equipped = s.shop.equipped;
  const worn = Object.hasOwn(equipped, slot) ? equipped[slot] : undefined;
  if (id === null) {
    if (worn === undefined) return null;
    return { state: unworn(s, [slot]), events: [{ type: 'CosmeticChanged', slot, id: null }] };
  }
  if (!COSMETIC_IDS.includes(id) || COSMETICS[id].slot !== slot) return 'range';
  if (!s.shop.owned.includes(id)) return 'locked';
  if (worn === id) return null;
  return {
    state: { ...s, shop: { ...s.shop, equipped: { ...equipped, [slot]: id } } },
    events: [{ type: 'CosmeticChanged', slot, id }],
  };
}

/** `s` with nothing worn in `slots`. */
function unworn(s: GameState, slots: readonly CosmeticSlot[]): GameState {
  const equipped = Object.fromEntries(Object.entries(s.shop.equipped).filter(([k]) => !slots.some((x) => x === k)));
  return { ...s, shop: { ...s.shop, equipped } };
}

// --- purchases -----------------------------------------------------------------------------------------------------

/** The cosmetic items an entitlement carries (the starter set with `starter`), from the products that grant both. */
function entitledItems(id: Entitlement): CosmeticId[] {
  return PRODUCT_IDS.flatMap((p) => {
    const grants: readonly ProductGrant[] = PRODUCTS[p].grants;
    if (!grants.some((g) => g.kind === 'entitlement' && g.id === id)) return [];
    return grants.flatMap((g) => (g.kind === 'cosmetics' ? COSMETIC_SETS[g.set].items : []));
  });
}

type Cache = GameState['purchases']['cache'];

/** `s` with the rights `cache` (and the starter cosmetics following it): the events of what changed. */
function withRights(s: GameState, cache: Cache): { state: GameState; events: GameEvent[] } {
  const old = s.purchases.cache;
  let next: GameState = { ...s, purchases: { ...s.purchases, cache } };
  const events: GameEvent[] = [];
  const items = entitledItems('starter');
  if (cache.starter) next = withOwned(next, items);
  else {
    const slots = items.flatMap((x) => (next.shop.equipped[COSMETICS[x].slot] === x ? [COSMETICS[x].slot] : []));
    next = unworn(next, slots);
    next = { ...next, shop: { ...next.shop, owned: next.shop.owned.filter((x) => !items.some((i) => i === x)) } };
    for (const slot of slots) events.push({ type: 'CosmeticChanged', slot, id: null });
  }
  if (old.noAds !== cache.noAds || old.starter !== cache.starter)
    events.push({ type: 'EntitlementsChanged', noAds: cache.noAds, starter: cache.starter });
  return { state: next, events };
}

function grantPurchase(
  s: GameState,
  a: Extract<ShopAction, { type: 'grantPurchase' }>,
): ActionResult | null | RejectReason {
  const productId = PRODUCT_IDS.find((p) => p === a.productId);
  if (productId === undefined || !TOKEN_HASH.test(a.tokenHash) || typeof a.acknowledged !== 'boolean') return 'range';
  // Once per token (ADR 021): a token already granted is no news — the platform just finishes it again.
  if (s.purchases.granted.includes(a.tokenHash)) return null;
  const granted = [...s.purchases.granted, a.tokenHash].slice(-PURCHASES_GRANTED_MAX);
  const recorded: GameState = { ...s, purchases: { ...s.purchases, granted } };
  const def = PRODUCTS[productId];
  const grants: readonly ProductGrant[] = def.grants;
  const rights = grants.flatMap((g) => (g.kind === 'entitlement' ? [g.id] : []));
  // A non-consumable is had once (by product, not only by token): held = its entitlements already in the cache.
  if (def.type === 'nonConsumable' && rights.length > 0 && rights.every((id) => s.purchases.cache[id]))
    return { state: recorded, events: [] };
  const r =
    rights.length > 0
      ? withRights(
          recorded,
          rights.reduce<Cache>((c, id) => ({ ...c, [id]: true }), recorded.purchases.cache),
        )
      : { state: recorded, events: [] };
  // An acknowledged purchase was paid out when it was finished (on this device or another; an old save imported):
  // a restore brings its rights back, never its pysanky (SPEC §4.4).
  if (a.acknowledged) return r;
  let next = r.state;
  for (const g of grants) if (g.kind === 'pysanky') next = earnPysanky(next, g.n);
  const pysanky = next.currencies.pysanky - s.currencies.pysanky;
  return { state: next, events: [{ type: 'PurchaseGranted', productId, pysanky }, ...r.events] };
}

function setEntitlements(s: GameState, a: Extract<ShopAction, { type: 'setEntitlements' }>, at: number): ActionResult {
  return withRights(s, { noAds: a.noAds, starter: a.starter, checkedAt: at });
}
