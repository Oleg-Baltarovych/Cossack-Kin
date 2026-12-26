// The bot's monetization policies (plan M8-09, Q6, Q16; SPEC §2.3, §4.2, §4.3). Pure: a state in, the bot's choice out,
// read through the core's own previews (`sinkOffer`, `adOffer`) — so what the bot picks is exactly what the action
// grants, with every cap, cooldown and day limit as core enforces them.
//   sinks both profiles spend the pysanky they earned by Q6's order (`sinkChoice`; ads: its worst case, SPEC §2.3): the 3rd raid slot → the offline hours, rank by rank →
//         «Попутний вітер». It saves for the first item of the order it may still buy; one sold out or adding nothing
//         (an offline rank past the 24-h ceiling) is passed over.
//   ads   every rewarded placement as far as two sessions a day allow (the gift's 2 h cooldown, «Швидше» only on a
//         raid on the road), `proof: 'rewarded'`, without «Без реклами» (rights `noAds: false`),
//         offered from the game's second day like the UI (§4.5, `adPlace.ts`). The return window's ×2 and a raid's ×2
//         are taken where the bot claims them (`returnAdMode`, `raidAdMode`); the rest by `nextAd`'s order.
import { DAILY } from '../../../src/content/quests.ts';
import type { AdPlacement } from '../../../src/content/monetization.ts';
import type { Action, ShopSinkId } from '../../../src/core/actions.ts';
import { adOffer, type AdRights } from '../../../src/core/systems/ads.ts';
import { calendarDay, poolDone } from '../../../src/core/systems/daily.ts';
import { productView, sinkOffer } from '../../../src/core/systems/shop.ts';
import { PRODUCT_IDS, type ProductId } from '../../../src/content/products.ts';
import type { GameState } from '../../../src/core/state.ts';

/**
 * Who plays: no ads, no purchases (the corridor's profile); every ad placement as far as two sessions allow; or the
 * payer (M8-15): `ads`' ads plus the starter set, basket M every month and every pysanka into the sinks. No «Казна» (Q3).
 */
export type Profile = 'free' | 'ads' | 'payer';
export const PROFILES: readonly Profile[] = ['free', 'ads', 'payer'];

/** Whether the profile watches rewarded ads (the payer keeps ads on: it never buys «Без реклами» in this bot). */
export const watchesAds = (p: Profile): boolean => p !== 'free';

/** The bot never owns «Без реклами»: ads are the payer's worst case too (every ad on top of the purchases). */
export const BOT_RIGHTS: AdRights = { noAds: false };

/** Q6: the free bot's order of the sinks. */
export const SINK_ORDER: readonly ShopSinkId[] = ['raidSlot', 'offlineHour', 'tailwind'];

/**
 * The sink the bot buys now (null: it saves, or nothing is left to buy). By default it saves for the first item of the
 * order it may still buy (free, ads); `spendAll` (the payer: money is no object, nothing is left unspent) takes the
 * first item in the order it can pay for now, so an item it cannot afford yet never holds the pysanky back.
 */
export function sinkChoice(s: GameState, spendAll = false): ShopSinkId | null {
  for (const id of SINK_ORDER) {
    const offer = sinkOffer(s, id);
    if (offer.kind === 'ready') return id;
    // Not enough pysanky for the first item still for sale: save for it (the payer goes on down the order).
    if (offer.reason === 'pysanky' && !spendAll) return null;
  }
  return null;
}

/** Ads are offered from the game's second day (§4.5; the UI's gate, the calendar's Q11). */
export const adsOpen = (s: GameState): boolean => calendarDay(s)[1];

/**
 * How the ads bot takes what a placement acts on that it would otherwise claim at once: `ad` — by the ad now,
 * `wait` — the ad is only cooling down (claim it in a later step), `plain` — the plain claim (capped, or nothing to
 * double).
 */
export type AdMode = 'ad' | 'wait' | 'plain';

function modeOf(s: GameState, placement: AdPlacement, ref: number | undefined, now: number): AdMode {
  if (!adsOpen(s)) return 'plain';
  const o = adOffer(s, placement, ref, now, BOT_RIGHTS);
  return o.kind === 'ready' ? 'ad' : o.kind === 'cooldown' ? 'wait' : 'plain';
}

/** The return window: ×2 by an ad, or wait for the cooldown, or the plain «Забрати». */
export const returnAdMode = (s: GameState, now: number): AdMode => modeOf(s, 'return', undefined, now);

/** A returned raid in `slot`: «Забрати ×2» by an ad, or wait for the cooldown, or the plain claim. */
export const raidAdMode = (s: GameState, slot: number, now: number): AdMode => modeOf(s, 'raidDouble', slot, now);

/**
 * The order of the placements `nextAd` fills, after the return and the raids' ×2 (taken at their claims) and the
 * news' ×2 (taken at its answer): the stork's top-up and the visitor's ×2 (their windows are short), then the
 * pysanky of the calendar and the week, the gift, then the fair (time-limited: it stacks up to 4 h ahead), «Швидше»
 * on each raid on the road, the daily reroll last.
 */
export const AD_ORDER: readonly AdPlacement[] = [
  'stork',
  'visitor',
  'calendarDouble',
  'weeklyDouble',
  'gift',
  'fair',
  'raidHurry',
  'dailyReroll',
];

/** The refs the ads bot tries `placement` on: raid slots, the daily quests not done nor claimed, or none. */
function refsOf(s: GameState, placement: AdPlacement): readonly (number | undefined)[] {
  if (placement === 'raidHurry') return s.raids.slots.map((_, i) => i);
  if (placement === 'dailyReroll') {
    const d = s.quests.daily;
    return d.ids.flatMap((id, i) => (d.claimed[i] || poolDone(DAILY.pool, id, d.base[i] ?? 0, s.stats) ? [] : [i]));
  }
  if (placement === 'stork') return [s.stork.slot];
  if (placement === 'visitor') return [s.visitors.slot];
  return [undefined];
}

/** The news' ×2 (`ref`: the news and its answer): by an ad, or wait for the cooldown, or the plain answer. */
export const newsAdMode = (s: GameState, ref: number, now: number): AdMode => modeOf(s, 'news', ref, now);

/** The ad the ads bot watches now (null: none is ready), in `AD_ORDER`. */
export function nextAd(s: GameState, now: number): Action | null {
  if (!adsOpen(s)) return null;
  for (const placement of AD_ORDER)
    for (const ref of refsOf(s, placement))
      if (adOffer(s, placement, ref, now, BOT_RIGHTS).kind === 'ready')
        return ref === undefined
          ? { type: 'adReward', placement, proof: 'rewarded' }
          : { type: 'adReward', placement, ref, proof: 'rewarded' };
  return null;
}

/** Every claim of the calendar and the daily/weekly sets the bot tries when a session opens (and closes). */
export const DAILY_CLAIMS: readonly Action[] = [
  { type: 'claimCalendar' },
  { type: 'claimDaily', i: 0 },
  { type: 'claimDaily', i: 1 },
  { type: 'claimDaily', i: 2 },
  { type: 'claimDailyBonus' },
  { type: 'claimWeekly', i: 0 },
  { type: 'claimWeekly', i: 1 },
  { type: 'claimWeekly', i: 2 },
  { type: 'claimWeeklyChest' },
];

const DAY_MS = 86_400_000;
/** Basket M is bought once per game month, 30 days (SPEC §2.3: «кошик M щомісяця»). */
export const BASKET_PERIOD_MS = 30 * DAY_MS;
/** The basket the payer buys monthly (SPEC §2.3: «кошик M щомісяця»). */
export const PAYER_BASKET: ProductId = 'basketM';

/** A purchase token's hash, unique per product and time (the bot's stand-in for Play's SHA-256 of the token). */
export function tokenOf(product: ProductId, at: number): string {
  return `${String(PRODUCT_IDS.indexOf(product)).padStart(2, '0')}${at.toString(16).padStart(62, '0')}`;
}

/**
 * What the payer buys at `now` (§4.5: the shop is in from the first session, nothing is pushed before the game's day 2,
 * so the bot buys from day 2 — its worst case): the starter set once, while the shop offers it (`productView`), and
 * basket M when a month has passed since the last one (`lastBasketAt`, null: none yet). Real `grantPurchase`, as the
 * store's reconcile sends it (new, unacknowledged), then Play's rights.
 */
export function payerPurchases(s: GameState, now: number, lastBasketAt: number | null): Action[] {
  if (!adsOpen(s)) return [];
  const out: Action[] = [];
  if (productView(s, 'starter').kind === 'offer')
    out.push(
      { type: 'grantPurchase', productId: 'starter', tokenHash: tokenOf('starter', now), acknowledged: false },
      // Play's rights after the grants, as the store's `reconcile` sends them.
      { type: 'setEntitlements', noAds: false, starter: true },
    );
  if (lastBasketAt === null || now - lastBasketAt >= BASKET_PERIOD_MS)
    out.push({
      type: 'grantPurchase',
      productId: PAYER_BASKET,
      tokenHash: tokenOf(PAYER_BASKET, now),
      acknowledged: false,
    });
  return out;
}

/** Where the pysanky of an action came from (> 0) or went (< 0), for the report's ledger. */
export type PysankyKey =
  | 'calendar'
  | 'daily'
  | 'weekly'
  | 'raids'
  | 'quests'
  | 'stork'
  | 'news'
  | 'achievements'
  | 'ads'
  | 'purchases'
  | ShopSinkId
  | 'other';
export const PYSANKY_SOURCES: readonly PysankyKey[] = [
  'calendar',
  'daily',
  'weekly',
  'raids',
  'quests',
  'stork',
  'news',
  'achievements',
  'ads',
  'purchases',
  'other',
];

/** The ledger key of `action` (a raid's ×2 counts as the raid's: its pysanky are the roll's, not the ad's). */
export function pysankyKey(action: Action): PysankyKey {
  switch (action.type) {
    case 'claimCalendar':
      return 'calendar';
    case 'claimDaily':
    case 'claimDailyBonus':
      return 'daily';
    case 'claimWeekly':
    case 'claimWeeklyChest':
      return 'weekly';
    case 'claimRaid':
    case 'claimAllRaids':
      return 'raids';
    case 'claimQuest':
      return 'quests';
    case 'adReward':
      return action.placement === 'raidDouble' ? 'raids' : action.placement === 'news' ? 'news' : 'ads';
    case 'catchStork':
      return 'stork';
    case 'answerNews':
      return 'news';
    case 'claimAchievement':
      return 'achievements';
    case 'grantPurchase':
      return 'purchases';
    case 'buySink':
      return action.id;
    default:
      return 'other';
  }
}
