// What the «Крамниця» page reads from core (plan M8-12; SPEC §4.2, §4.5, §3.8): each sink's «зараз → після» and its
// price or the reason it is not sold (`sinkView` — the same step the action runs, so the preview is the grant), a
// cosmetic set's state (`setView`), a Play product's place on the page (`productView`: the starter set only before
// land 3, «Куплено» once held), the one mention of the starter set after the first Bloom (`starterMention`), and the
// offline limit's sources saying when the 24-h ceiling cuts them (`modifierBreakdown(…).cut`, M8-10 follow-up).
import { describe, expect, it } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { SINKS } from '../../../src/content/monetization.ts';
import { COSMETIC_SETS, PRODUCT_IDS, PRODUCTS } from '../../../src/content/products.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { modifierBreakdown } from '../../../src/core/culture-selectors.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { earnPysanky } from '../../../src/core/systems/reward.ts';
import {
  applyShop,
  productView,
  setView,
  sinkOffer,
  sinkView,
  starterMention,
} from '../../../src/core/systems/shop.ts';
import { bloomed } from './prestige-states.ts';

const T0 = 1_763_400_000_000;
const fresh = (): GameState => createInitialState({ seed: 5, now: T0 });
const buy = (s: GameState, id: 'raidSlot' | 'offlineHour' | 'tailwind'): GameState =>
  applyShop(s, { type: 'buySink', id }, s.time.lastSeen).state;
const steward = (): GameState => {
  const node = LEGACY_NODES.find((n) => n.effect.kind === 'offlineCapSec');
  if (!node) throw new Error('test setup: a legacy node with the offline cap');
  return { ...fresh(), legacyTree: { [node.id]: 40 } };
};

describe('sinkView (M8-12: «зараз → після», price, or why not)', () => {
  it('the 3rd slot: 2 → 3 at its price; short by the missing pysanky; owned — done (max), 3 → 3', () => {
    const price = SINKS.raidSlot.limit.price;
    expect(sinkView(earnPysanky(fresh(), price), 'raidSlot')).toEqual({
      id: 'raidSlot',
      buy: { kind: 'offer', price, short: 0 },
      now: RAIDS.slots,
      after: RAIDS.slotsBought,
    });
    expect(sinkView(earnPysanky(fresh(), price - 40), 'raidSlot').buy).toEqual({ kind: 'offer', price, short: 40 });
    const owned = buy(earnPysanky(fresh(), price), 'raidSlot');
    expect(sinkView(owned, 'raidSlot')).toEqual({
      id: 'raidSlot',
      buy: { kind: 'done', reason: 'max' },
      now: RAIDS.slotsBought,
      after: RAIDS.slotsBought,
    });
  });

  it('offline hours: the cap now → after the next rank at that rank’s price; past the ranks — max; at 24 h — full', () => {
    let s = earnPysanky(fresh(), 5000);
    const prices = SINKS.offlineHour.limit.prices;
    for (const [i, price] of prices.entries()) {
      const v = sinkView(s, 'offlineHour');
      const now = steadyModifiers(s).offlineCapSec;
      expect(v).toEqual({
        id: 'offlineHour',
        buy: { kind: 'offer', price, short: 0 },
        now,
        after: now + SINKS.offlineHour.grant.perRank,
      });
      s = buy(s, 'offlineHour');
      expect(steadyModifiers(s).offlineCapSec, `rank ${String(i + 1)}`).toBe(now + SINKS.offlineHour.grant.perRank);
    }
    const cap = steadyModifiers(s).offlineCapSec;
    expect(sinkView(s, 'offlineHour')).toEqual({
      id: 'offlineHour',
      buy: { kind: 'done', reason: 'max' },
      now: cap,
      after: cap,
    });
    const full = earnPysanky(steward(), 5000);
    expect(sinkView(full, 'offlineHour')).toEqual({
      id: 'offlineHour',
      buy: { kind: 'done', reason: 'full' },
      now: OFFLINE.ceilingSec,
      after: OFFLINE.ceilingSec,
    });
  });

  it('«Попутний вітер»: the ducats the action grants, today’s left; at the day’s limit — done (cap), no ducats', () => {
    let s = earnPysanky(fresh(), 5000);
    const { perDay, price } = SINKS.tailwind.limit;
    const v = sinkView(s, 'tailwind');
    const offer = sinkOffer(s, 'tailwind');
    const granted = offer.kind === 'ready' ? offer.events.find((e) => e.type === 'SinkBought') : undefined;
    if (v.id !== 'tailwind' || granted?.type !== 'SinkBought' || granted.ducats === null) throw new Error('setup');
    expect(v.buy).toEqual({ kind: 'offer', price, short: 0 });
    expect(v.left).toBe(perDay);
    expect(v.perDay).toBe(perDay);
    expect(v.ducats?.eq(granted.ducats)).toBe(true);
    for (let i = 0; i < perDay; i += 1) s = buy(s, 'tailwind');
    expect(sinkView(s, 'tailwind')).toEqual({
      id: 'tailwind',
      buy: { kind: 'done', reason: 'cap' },
      ducats: null,
      left: 0,
      perDay,
    });
  });
});

describe('setView (cosmetic sets)', () => {
  it('a land set: offer (short when poor), locked before its land, owned once bought; the starter set — product', () => {
    const price = COSMETIC_SETS.khortytsia.source.pysanky;
    const s = earnPysanky(fresh(), price - 1);
    expect(setView(s, 'khortytsia')).toEqual({ kind: 'offer', price, short: 1 });
    expect(setView(s, 'velykyi-luh')).toEqual({ kind: 'locked', land: 'velykyi-luh' });
    expect(setView(s, 'starter')).toEqual({ kind: 'product' });
    const rich = earnPysanky(s, 1);
    const bought = applyShop(rich, { type: 'buyCosmetic', set: 'khortytsia' }, rich.time.lastSeen).state;
    expect(setView(bought, 'khortytsia')).toEqual({ kind: 'owned' });
    const starter = applyShop(fresh(), { type: 'setEntitlements', noAds: false, starter: true }, T0).state;
    expect(setView(starter, 'starter')).toEqual({ kind: 'owned' });
  });
});

describe('productView and the starter mention (SPEC §4.2, §4.5)', () => {
  it('baskets always offer; «Без реклами» and the starter set: owned once Play says so', () => {
    const s = fresh();
    expect(productView(s, 'basketS').kind).toBe('offer');
    expect(productView(s, 'noAds').kind).toBe('offer');
    expect(productView(s, 'starter').kind).toBe('offer');
    const held = applyShop(s, { type: 'setEntitlements', noAds: true, starter: true }, T0).state;
    expect(productView(held, 'noAds').kind).toBe('owned');
    expect(productView(held, 'starter').kind).toBe('owned');
    expect(productView(held, 'basketL').kind).toBe('offer');
  });

  it('carries the pysanky a purchase grants (the page never sums grants itself)', () => {
    const s = fresh();
    for (const id of PRODUCT_IDS) {
      const want = PRODUCTS[id].grants.reduce((n, g) => n + (g.kind === 'pysanky' ? g.n : 0), 0);
      expect(productView(s, id).pysanky, id).toBe(want);
    }
    expect(productView(s, 'noAds').pysanky).toBe(0);
    expect(productView(s, 'basketM').pysanky).toBeGreaterThan(productView(s, 'basketS').pysanky);
  });

  it('mentioned only after the first Bloom (the kin has moved on), while it is still offered', () => {
    const s = bloomed(2);
    expect(starterMention(s)).toBe(false); // bloomed, not moved yet
    const moved = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen).state;
    expect(starterMention(moved)).toBe(true);
    const held = applyShop(moved, { type: 'setEntitlements', noAds: false, starter: true }, moved.time.lastSeen).state;
    expect(starterMention(held)).toBe(false);
    expect(starterMention(fresh())).toBe(false);
  });
});

describe('the offline limit’s sources at the 24-h ceiling (M8-10 follow-up)', () => {
  it('`cut` is the ceiling when the sources pass it; null under it and on other fields', () => {
    expect(modifierBreakdown(fresh(), 'offlineCapSec').cut).toBeNull();
    const b = modifierBreakdown(steward(), 'offlineCapSec');
    expect(b.cut).toBe(OFFLINE.ceilingSec);
    expect(b.value).toBe(OFFLINE.ceilingSec);
    expect(b.base + b.sources.reduce((n, x) => n + x.share, 0)).toBeGreaterThan(OFFLINE.ceilingSec);
    expect(modifierBreakdown(steward(), 'incomeMult').cut).toBeNull();
  });
});
