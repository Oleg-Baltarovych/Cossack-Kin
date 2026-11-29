// Row hints (SPEC §6.1 «Підказки рядків», §12.3, §14 M4.5; plan M4.5 §0, Q6–Q8, UI-02): «Найвигідніше» and «Бракує N
// · ≈ час». Pure reads of the state at its own clock, on the steady income (`steadyModifiers`: no wind of the moment),
// so the mark and the time do not flicker with the wind and match what the offline return pays (online = offline).
// `bestBuy` is the balance bot's own choice (tools/lib/balance/sim.ts calls it): the mark shows the play the balance
// report measures. No new state: everything is derived.
import { FARM } from '../content/economy.ts';
import { AFFORD } from '../content/hints.ts';
import type { FarmBuildingId } from '../content/villages/khortytsia.ts';
import { Big } from './big.ts';
import { offer, type BuyMode } from './economy.ts';
import { farmIncomeRate, steadyModifiers, villageOf, WIND_BUILDING } from './modifiers.ts';
import type { GameState } from './state.ts';
import { gloryRate } from './systems/army.ts';

export type AffordCurrency = 'ducats' | 'glory';

/** The steady rate of `currency` per second (ducats: the farm; glory: the army's passive glory). */
function steadyRate(state: GameState, currency: AffordCurrency): Big {
  const mods = steadyModifiers(state);
  return currency === 'ducats' ? farmIncomeRate(state, mods) : gloryRate(state, mods);
}

/**
 * The farm row the «Найвигідніше» mark sits on for the picker's `mode` (Q6, Q7): the least bot score of §12.3,
 * `(price − ducats)⁺ / income + price / Δincome`, over the mode's offer (`offer`, the row's own count and price), on
 * the steady income. The first row in order wins a tie; null when no row scores — every building at the cap (no
 * Δincome), or nothing affordable with no income to wait on. The score is a time in seconds, kept in `number` as the
 * bot always ranked (a price past a double scores Infinity and is never the mark; the bot's report is byte-identical).
 */
export function bestBuy(state: GameState, mode: BuyMode): FarmBuildingId | null {
  const village = villageOf(state);
  const mods = steadyModifiers(state);
  const income = farmIncomeRate(state, mods).toNumber();
  const ducats = state.currencies.ducats;
  const purse = ducats.toNumber();
  let best: FarmBuildingId | null = null;
  let bestScore = Infinity;
  for (const b of village.buildings) {
    const level = state.village.levels[b.id];
    const o = offer(b, level, FARM.levelMax, ducats, village.scale, mode, mods.costMult);
    if (o.count === 0) continue;
    const next: GameState = {
      ...state,
      village: { ...state.village, levels: { ...state.village.levels, [b.id]: level + o.count } },
    };
    // The levels' own modifiers: a farm level can move a field (farm effects, a branch that opens).
    const gain = farmIncomeRate(next, steadyModifiers(next)).toNumber() - income;
    const price = o.price.toNumber();
    const short = Math.max(0, price - purse);
    const wait = short === 0 ? 0 : income > 0 ? short / income : Infinity;
    // Past a double the score is Infinity (no NaN from Infinity − x): such an offer is never the mark.
    const score = gain > 0 ? wait + price / gain : Infinity;
    if (score < bestScore) {
      bestScore = score;
      best = b.id;
    }
  }
  return best;
}

/**
 * Seconds until `price` in `currency` is in the purse on the steady income (analytic, no step loop): 0 when it already
 * is, null when the rate is 0 (it never comes by waiting). Exact for glory and for ducats without a windmill — `advance`
 * reaches the price at that moment, ± one tick; with a windmill standing it is an estimate (`affordApprox`). Online
 * only: an absence longer than the offline cap counts less (the cap is `applyOffline`'s, not this hint's).
 */
export function timeToAfford(state: GameState, price: Big, currency: AffordCurrency): number | null {
  const short = price.sub(state.currencies[currency]);
  if (short.lte(0)) return 0;
  const rate = steadyRate(state, currency);
  if (rate.lte(0)) return null;
  return short.div(rate).toNumber();
}

/** The time of `currency` depends on the wind (a windmill stands: its income is the breeze's, the real one varies). */
export function affordApprox(state: GameState, currency: AffordCurrency): boolean {
  return currency === 'ducats' && state.village.levels[WIND_BUILDING] > 0;
}

/** What a row shows for an offer out of reach (UI-10, Q8): how much is missing and the time to it, ≈ when windy. */
export interface Shortfall {
  /** Missing amount; null when the offer is in reach, at the cap or closed by a condition. */
  readonly shortBy: Big | null;
  /**
   * Seconds to the price on the steady income, rounded up to `AFFORD.roundSec`; null with no shortfall, no income, or
   * past `AFFORD.maxShowSec` (the row then says «Бракує N» alone).
   */
  readonly affordInSec: number | null;
  /** The time is an estimate («≈»): a windmill stands. */
  readonly affordApprox: boolean;
}

/** The row fields for `price` in `currency`; `short` = the row's button is off for the money alone. */
export function shortfall(state: GameState, price: Big, currency: AffordCurrency, short: boolean): Shortfall {
  const approx = affordApprox(state, currency);
  if (!short) return { shortBy: null, affordInSec: null, affordApprox: approx };
  const t = timeToAfford(state, price, currency);
  return {
    shortBy: price.sub(state.currencies[currency]),
    affordInSec: t === null || t > AFFORD.maxShowSec ? null : Math.ceil(t / AFFORD.roundSec) * AFFORD.roundSec,
    affordApprox: approx,
  };
}
