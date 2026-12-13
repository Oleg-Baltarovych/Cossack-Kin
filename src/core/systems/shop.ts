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
  COSMETIC_SETS,
  COSMETICS,
  PRODUCT_IDS,
  PRODUCTS,
  PURCHASES_GRANTED_MAX,
  SHOP_ITEM_IDS,
  SINKS,
  type CosmeticId,
  type CosmeticSetId,
  type CosmeticSlot,
  type Entitlement,
  type ShopItemId,
} from '../../content/monetization.ts';
import { applyWith, type ActionResult, type ShopAction, type ShopSinkId } from '../actions.ts';
import type { GameEvent, RejectReason } from '../events.ts';
import { steadyModifiers } from '../modifiers.ts';
import type { GameState, ShopState } from '../state.ts';
import { questDay } from './quests.ts';
import { rewardRates, earnPysanky } from './reward.ts';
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
function paid(s: GameState, id: ShopSinkId, price: number, ducats: SinkDucats = null): ActionResult | RejectReason {
  const spent = spendPysanky(s, price);
  if (spent === null) return 'pysanky';
  return { state: spent, events: [{ type: 'SinkBought', id, pysanky: price, ducats }] };
}
type SinkDucats = Extract<GameEvent, { type: 'SinkBought' }>['ducats'];

function buySink(s: GameState, id: ShopSinkId): ActionResult | RejectReason {
  switch (id) {
    case 'raidSlot': {
      if (s.shop.owned.includes('raidSlot')) return 'max';
      return paid(withOwned(s, ['raidSlot']), id, SINKS.raidSlot.limit.price);
    }
    case 'offlineHour': {
      const prices = SINKS.offlineHour.limit.prices;
      const rank = s.shop.owned.filter((x) => x.startsWith('offlineHour.')).length + 1;
      const item = SHOP_ITEM_IDS.find((x) => x === `offlineHour.${String(rank)}`);
      const price = prices[rank - 1];
      if (item === undefined || price === undefined) return 'max';
      const next = withOwned(s, [item]);
      // SPEC §3.8: a rank past the 24-h ceiling adds nothing — not sold.
      if (steadyModifiers(next).offlineCapSec <= steadyModifiers(s).offlineCapSec) return 'full';
      return paid(next, id, price);
    }
    case 'tailwind': {
      const sinks = today(s);
      const n = sinks.counts.tailwind ?? 0;
      const { price, perDay } = SINKS.tailwind.limit;
      if (n >= perDay) return 'cap';
      // The steady rate (no wind of the moment, no fair): the same hour whenever it is bought.
      const ducats = rewardRates(s).income.mul(SINKS.tailwind.grant.sec);
      const c = s.currencies;
      const next: GameState = {
        ...s,
        currencies: { ...c, ducats: c.ducats.add(ducats) },
        village: { ...s.village, lifetimeDucats: s.village.lifetimeDucats.add(ducats) },
        shop: { ...s.shop, sinks: { ...sinks, counts: { ...sinks.counts, tailwind: n + 1 } } },
      };
      return paid(next, id, price, ducats);
    }
    default:
      // The daily reroll for pysanky is `rerollDaily`; anything else is not a sink.
      return 'range';
  }
}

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
    const grants: readonly { readonly kind: string; readonly id?: string; readonly set?: CosmeticSetId }[] =
      PRODUCTS[p].grants;
    if (!grants.some((g) => g.kind === 'entitlement' && g.id === id)) return [];
    return grants.flatMap((g) => (g.kind === 'cosmetics' && g.set !== undefined ? COSMETIC_SETS[g.set].items : []));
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
  if (productId === undefined || !TOKEN_HASH.test(a.tokenHash) || !Number.isFinite(a.purchaseTime)) return 'range';
  // Once per token (ADR 021): a token already granted is no news — the platform just finishes it again.
  if (s.purchases.granted.includes(a.tokenHash)) return null;
  const granted = [...s.purchases.granted, a.tokenHash].slice(-PURCHASES_GRANTED_MAX);
  let next: GameState = { ...s, purchases: { ...s.purchases, granted } };
  const def = PRODUCTS[productId];
  const grants: readonly { readonly kind: string; readonly n?: number; readonly id?: Entitlement }[] = def.grants;
  const rights = grants.flatMap((g) => (g.kind === 'entitlement' && g.id !== undefined ? [g.id] : []));
  // A non-consumable is had once (by product, not only by token): held = its entitlements already in the cache.
  const held = def.type === 'nonConsumable' && rights.length > 0 && rights.every((id) => s.purchases.cache[id]);
  const events: GameEvent[] = [];
  if (!held) {
    for (const g of grants) if (g.kind === 'pysanky' && g.n !== undefined) next = earnPysanky(next, g.n);
    if (rights.length > 0) {
      const cache: Cache = { ...next.purchases.cache };
      const r = withRights(
        next,
        rights.reduce((c, id) => ({ ...c, [id]: true }), cache),
      );
      next = r.state;
      events.push(...r.events);
    }
  }
  const pysanky = next.currencies.pysanky - s.currencies.pysanky;
  return { state: next, events: [{ type: 'PurchaseGranted', productId, pysanky }, ...events] };
}

function setEntitlements(s: GameState, a: Extract<ShopAction, { type: 'setEntitlements' }>, at: number): ActionResult {
  return withRights(s, { noAds: a.noAds, starter: a.starter, checkedAt: at });
}
