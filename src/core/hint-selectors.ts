// Row hints (SPEC §6.1 «Підказки рядків», §12.3, §14 M4.5; plan M4.5 §0, Q6–Q8, UI-02): «Найвигідніше» and «Бракує N
// · ≈ час». Pure reads of the state at its own clock, on the steady income (`steadyModifiers`: no wind of the moment),
// so the mark and the time do not flicker with the wind and match what the offline return pays (online = offline).
// `bestBuy` is the balance bot's own choice (tools/lib/balance/sim.ts calls it): the mark shows the play the balance
// report measures. No new state: everything is derived.
import { FARM, SICH } from '../content/economy.ts';
import { SICH_BUILDINGS, type SichBuildingId } from '../content/sich.ts';
import { AFFORD } from '../content/hints.ts';
import { landOf, type BuildingId } from '../content/lands.ts';
import { Big } from './big.ts';
import { offer, type BuyMode, type Offer } from './economy.ts';
import { levelOf, withLevel } from './levels.ts';
import {
  collectModifiers,
  costMultOf,
  farmIncomeRate,
  sichUnlocked,
  steadyModifiers,
  weatherTouches,
} from './modifiers.ts';
import type { GameState } from './state.ts';
import { isWindLand } from './systems/village-mechanics/wind.ts';
import { gloryRate } from './systems/army.ts';

export type AffordCurrency = 'ducats' | 'glory';

/** The steady rate of `currency` per second (ducats: the farm; glory: the army's passive glory). */
function steadyRate(state: GameState, currency: AffordCurrency): Big {
  const mods = steadyModifiers(state);
  return currency === 'ducats' ? farmIncomeRate(state, mods) : gloryRate(state, mods);
}

/**
 * The bot score of §12.3 for one offer, in seconds: the wait for its price plus its payback,
 * `(price − purse)⁺ / income + price / gain`. Infinity when it adds no income, or when it is out of reach with no
 * income to wait on. Plain `number`, as the bot always ranked (a price past a double scores Infinity, never NaN).
 */
export function buyScore(price: number, gain: number, purse: number, income: number): number {
  if (!(gain > 0)) return Infinity;
  // `price <= purse` first: Infinity − Infinity would be NaN, and NaN never compares.
  const short = price <= purse ? 0 : price - purse;
  const wait = short === 0 ? 0 : income > 0 ? short / income : Infinity;
  return wait + price / gain;
}

/** The offer under the «Найвигідніше» mark: its row, and the mode's own count, price and affordability (`offer`). */
export interface BestOffer extends Offer {
  readonly id: BuildingId;
}

/**
 * The farm offer the «Найвигідніше» mark sits on for the picker's `mode` (Q6, Q7): the least `buyScore` over the mode's
 * offers (the row's own count and price), on the steady income. The first row in order wins a tie; null when no row
 * scores — every building at the cap (no Δincome), or nothing affordable with no income to wait on. The balance bot
 * presses on it (`bestOffer(s, 1)`): its report is byte-identical to the formula it ran before.
 */
export function bestOffer(state: GameState, mode: BuyMode): BestOffer | null {
  const village = landOf(state.village.id);
  const mods = steadyModifiers(state);
  const income = farmIncomeRate(state, mods).toNumber();
  const ducats = state.currencies.ducats;
  const purse = ducats.toNumber();
  let best: BestOffer | null = null;
  let bestScore = Infinity;
  for (const b of village.buildings) {
    const level = levelOf(state.village, b.id);
    const o = offer(b, level, FARM.levelMax, ducats, village.scale, mode, mods.costMult);
    if (o.count === 0) continue;
    const next: GameState = {
      ...state,
      village: withLevel(state.village, b.id, level + o.count),
    };
    // The levels' own modifiers: a farm level can move a field (farm effects, a branch that opens).
    const gain = farmIncomeRate(next, steadyModifiers(next)).toNumber() - income;
    const score = buyScore(o.price.toNumber(), gain, purse, income);
    if (score < bestScore) {
      bestScore = score;
      best = { id: b.id, ...o };
    }
  }
  return best;
}

/** The row of `bestOffer` (the mark of SPEC §6.1). */
export function bestBuy(state: GameState, mode: BuyMode): BuildingId | null {
  return bestOffer(state, mode)?.id ?? null;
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

/**
 * The time of `currency` is an estimate: the ducats of a standing building the time moves — the windmill (the wind), a
 * building some weather lifts, the fair building (the deal of the day lifts one of the buildings; M6-07). The time is
 * measured on the steady income; the real one varies.
 */
export function affordApprox(state: GameState, currency: AffordCurrency): boolean {
  const land = landOf(state.village.id);
  const moved = (id: BuildingId): boolean =>
    id === land.fairBuilding || weatherTouches(land, id) || (isWindLand(land) && id === land.mechanic.building);
  return currency === 'ducats' && land.buildingIds.some((id) => levelOf(state.village, id) > 0 && moved(id));
}

/**
 * Slack, in units of `AFFORD.roundSec`, before rounding up: `price / rate` of an exact 3 minutes can come out as
 * 180.00000000000003 s, and a bare ceil would show 4. Far below a tick (0.1 s / 60 s ≈ 2e-3).
 */
const ROUND_SLACK = 1e-9;

/** `sec` rounded up to whole `AFFORD.roundSec` (at least one: a wait under a minute shows «≈ 1 хв»). */
function shownSec(sec: number): number {
  return Math.max(1, Math.ceil(sec / AFFORD.roundSec - ROUND_SLACK)) * AFFORD.roundSec;
}

/** What a row shows for an offer out of reach (UI-10, Q8): how much is missing and the time to it, ≈ when it varies. */
export interface Shortfall {
  /** Missing amount; null when the offer is in reach, at the cap or closed by a condition. */
  readonly shortBy: Big | null;
  /**
   * Seconds to the price on the steady income, rounded up to `AFFORD.roundSec`; null with no shortfall, no income, or
   * past `AFFORD.maxShowSec` (the row then says «Бракує N» alone).
   */
  readonly affordInSec: number | null;
  /** The time is an estimate («≈»): a building the wind, the weather or the deal moves stands (`affordApprox`). */
  readonly affordApprox: boolean;
  /** The price comes in under one `AFFORD.roundSec` (the row says «< 1 хв», not «≈ 1 хв»). */
  readonly affordUnder: boolean;
}

/** The row fields for `price` in `currency`; `short` = the row's button is off for the money alone. */
export function shortfall(state: GameState, price: Big, currency: AffordCurrency, short: boolean): Shortfall {
  const approx = affordApprox(state, currency);
  const missing = price.sub(state.currencies[currency]);
  if (!short || missing.lte(0)) return { shortBy: null, affordInSec: null, affordApprox: approx, affordUnder: false };
  const t = timeToAfford(state, price, currency);
  return {
    shortBy: missing,
    affordInSec: t === null || t > AFFORD.maxShowSec ? null : shownSec(t),
    affordApprox: approx,
    affordUnder: t !== null && t < AFFORD.roundSec,
  };
}

/** The lists with a nearest row: the farm (ducats) and the Sich buildings (glory). */
export type ShortList = 'farm' | 'sich';

/**
 * The one row of `list` that says «Бракує N · час» (Q8, M4-16a): the first in display order whose button is off for
 * the money alone — the farm's ducats, the Sich's glory — by the offers the row views make (`offer`, the same costMult);
 * null when none is. One pass with the modifiers folded at most once (a list reads it every tick; a row view per row
 * would fold them per row).
 */
export function nearestShort(state: GameState, mode: BuyMode, list: 'farm'): BuildingId | null;
export function nearestShort(state: GameState, mode: BuyMode, list: 'sich'): SichBuildingId | null;
export function nearestShort(state: GameState, mode: BuyMode, list: ShortList): BuildingId | SichBuildingId | null {
  const village = landOf(state.village.id);
  if (list === 'farm') {
    const mods = collectModifiers(state, state.time.lastSeen);
    return (
      village.buildings.find((b) => {
        const o = offer(
          b,
          levelOf(state.village, b.id),
          FARM.levelMax,
          state.currencies.ducats,
          village.scale,
          mode,
          costMultOf(mods, b.id),
        );
        return o.count > 0 && !o.affordable;
      })?.id ?? null
    );
  }
  return (
    SICH_BUILDINGS.find((b) => {
      if (b.unlock.kind === 'land' && village.number < b.unlock.land) return false;
      const o = offer(
        b,
        state.village.sichLevels[b.id],
        SICH.levelMax,
        state.currencies.glory,
        village.gloryScale,
        mode,
        1,
      );
      return o.count > 0 && !o.affordable && sichUnlocked(b, state);
    })?.id ?? null
  );
}
