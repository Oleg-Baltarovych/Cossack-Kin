// Row hints (plan M4.5 UI-02, Q6–Q8; SPEC §6.1, §12.3, §14): «Найвигідніше» = the bot's score with the wait, and the
// time to a price on the steady income, checked against the real `advance`.
import { describe, expect, it } from 'vitest';
import { FARM } from '../../../src/content/economy.ts';
import { AFFORD } from '../../../src/content/hints.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { BUY_MODES } from '../../../src/content/economy.ts';
import { FARM_BUILDING_IDS, type FarmBuildingId } from '../../../src/content/villages/khortytsia.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import type { BuyMode } from '../../../src/core/economy.ts';
import { affordApprox, bestBuy, shortfall, timeToAfford } from '../../../src/core/hint-selectors.ts';
import { farmIncomeRate, steadyModifiers } from '../../../src/core/modifiers.ts';
import { createRng, next, type Rng } from '../../../src/core/rng.ts';
import { farmRowView } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';

const T0 = 1_763_400_000_000;
const MS = 1000;
/** One step of the game loop (platform `LOOP_HZ` 10): the precision the AC asks of the time. */
const TICK_MS = 100;
const STATES = 50;

/** Uniform draws from the seeded core RNG. */
function draws(seed: number): { int: (max: number) => number; unit: () => number } {
  let rng: Rng = createRng(seed * 104_729);
  const unit = (): number => {
    const [u, r] = next(rng);
    rng = r;
    return u;
  };
  return { int: (max) => Math.floor(unit() * (max + 1)), unit };
}

/**
 * A seeded farm: every beat seen (beats have their own tests), levels 0…max (some at the cap), ducats from nothing
 * to ~10 h of income; `windmill: false` keeps the windmill at 0 (the income does not depend on the wind).
 */
function farm(seed: number, { windmill = true } = {}): GameState {
  const { int, unit } = draws(seed);
  const s = createInitialState({ seed, now: T0 });
  const levels = { ...s.village.levels };
  for (const id of FARM_BUILDING_IDS) levels[id] = int(8) === 0 ? FARM.levelMax : int(FARM.levelMax);
  if (!windmill) levels.windmill = 0;
  const base: GameState = { ...s, story: { seen: [...STORY_BEAT_IDS] }, village: { ...s.village, levels } };
  const income = farmIncomeRate(base, steadyModifiers(base)).toNumber();
  const ducats = income * 36_000 * unit() ** 3;
  return { ...base, currencies: { ...base.currencies, ducats: Big.from(ducats) }, army: { infantry: int(30) } };
}

/** The bot's score of §12.3, written out by hand: (price − ducats)⁺ / income + price / Δincome, steady income. */
function score(s: GameState, id: FarmBuildingId, mode: BuyMode): number {
  const row = farmRowView(s, id, mode);
  if (row.count === 0) return Infinity;
  const income = farmIncomeRate(s, steadyModifiers(s)).toNumber();
  const next: GameState = {
    ...s,
    village: { ...s.village, levels: { ...s.village.levels, [id]: row.level + row.count } },
  };
  const gain = farmIncomeRate(next, steadyModifiers(next)).toNumber() - income;
  const price = row.price.toNumber();
  const short = Math.max(0, price - s.currencies.ducats.toNumber());
  const wait = short === 0 ? 0 : income > 0 ? short / income : Infinity;
  return gain > 0 ? wait + price / gain : Infinity;
}

/** Argmin by brute force over the rows in their order; the first on a tie; null when no row scores. */
function argmin(s: GameState, mode: BuyMode): FarmBuildingId | null {
  let best: FarmBuildingId | null = null;
  let low = Infinity;
  for (const id of FARM_BUILDING_IDS) {
    const x = score(s, id, mode);
    if (x < low) {
      low = x;
      best = id;
    }
  }
  return best;
}

const SAMPLES = Array.from({ length: STATES }, (_, i) => farm(i + 1));

describe('bestBuy (UI-02, Q6/Q7)', () => {
  it('is the argmin of the bot score over every farm row, for every buy mode, on 50 seeded states', () => {
    let named = 0;
    for (const s of SAMPLES) {
      for (const mode of BUY_MODES) {
        const want = argmin(s, mode);
        expect(bestBuy(s, mode), `seed ${String(s.seed)} mode ${String(mode)}`).toBe(want);
        if (want !== null) named += 1;
      }
    }
    // The property is not vacuous: most samples name a row.
    expect(named).toBeGreaterThan(STATES * BUY_MODES.length * 0.8);
  });

  it('counts the wait: with an empty purse early on, the mark is not the pure payback (price / Δincome, Q7)', () => {
    // A few fields and a garden, no ducats: the pure payback names a dear building an hour away; the score buys
    // what comes soon. (Seen with the M4 content; the assertion holds for any content where the two differ.)
    const s0 = farm(1);
    const levels = Object.fromEntries(FARM_BUILDING_IDS.map((id) => [id, 0])) as GameState['village']['levels'];
    const s: GameState = {
      ...s0,
      village: { ...s0.village, levels: { ...levels, field: 5, garden: 1 } },
      currencies: { ...s0.currencies, ducats: Big.ZERO },
    };
    const rich: GameState = { ...s, currencies: { ...s.currencies, ducats: Big.from(Number.MAX_VALUE) } };
    const mark = bestBuy(s, 1);
    expect(mark).toBe(argmin(s, 1));
    expect(mark).not.toBeNull();
    // With the purse full there is no wait: the same score is then the pure payback, and it names another row.
    expect(argmin(rich, 1)).not.toBe(mark);
  });

  it('is null when no row adds income (every building at the cap)', () => {
    const s0 = farm(5);
    const levels = Object.fromEntries(
      FARM_BUILDING_IDS.map((id) => [id, FARM.levelMax]),
    ) as GameState['village']['levels'];
    const s: GameState = { ...s0, village: { ...s0.village, levels } };
    for (const mode of BUY_MODES) expect(bestBuy(s, mode)).toBeNull();
  });

  it('is null in a new game with nothing affordable and no income (no wait can be counted)', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(bestBuy({ ...s, currencies: { ...s.currencies, ducats: Big.ZERO } }, 1)).toBeNull();
  });
});

/** The state `sec` seconds on, through the real `advance` (± one tick). */
const after = (s: GameState, sec: number, dMs: number): GameState => advance(s, T0 + sec * MS + dMs).state;

describe('timeToAfford (UI-02, Q8)', () => {
  it('ducats without a windmill: `advance` reaches the price at that time, ± one tick', () => {
    let checked = 0;
    for (let i = 1; i <= STATES; i += 1) {
      const s = farm(i, { windmill: false });
      if (farmIncomeRate(s, steadyModifiers(s)).isZero()) continue;
      const price = s.currencies.ducats.add(farmIncomeRate(s, steadyModifiers(s)).mul(1 + (i % 7) * 97.3));
      const t = timeToAfford(s, price, 'ducats');
      expect(t).not.toBeNull();
      if (t === null) continue;
      expect(after(s, t, TICK_MS).currencies.ducats.gte(price), `seed ${String(i)}`).toBe(true);
      expect(after(s, t, -TICK_MS).currencies.ducats.lt(price), `seed ${String(i)}`).toBe(true);
      expect(affordApprox(s, 'ducats')).toBe(false);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(STATES * 0.8);
  });

  it('glory: the same contract on `gloryRate`', () => {
    let checked = 0;
    for (let i = 1; i <= STATES; i += 1) {
      const s = farm(i);
      const rate = gloryRate(s, steadyModifiers(s));
      if (rate.isZero()) continue;
      const price = s.currencies.glory.add(rate.mul(5 + (i % 5) * 311.7));
      const t = timeToAfford(s, price, 'glory');
      expect(t).not.toBeNull();
      if (t === null) continue;
      expect(after(s, t, TICK_MS).currencies.glory.gte(price)).toBe(true);
      expect(after(s, t, -TICK_MS).currencies.glory.lt(price)).toBe(true);
      // Glory has no wind in it.
      expect(affordApprox(s, 'glory')).toBe(false);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(STATES * 0.5);
  });

  it('is 0 when the purse already covers the price, null when the income is 0', () => {
    const s = farm(2);
    expect(timeToAfford(s, s.currencies.ducats, 'ducats')).toBe(0);
    const fresh = createInitialState({ seed: 1, now: T0 });
    expect(timeToAfford(fresh, fresh.currencies.ducats.add(1), 'ducats')).toBeNull();
    expect(timeToAfford(fresh, Big.from(1), 'glory')).toBeNull();
    expect(timeToAfford(fresh, Big.ZERO, 'glory')).toBe(0);
  });

  it('ducats with a windmill standing is an estimate («≈»): the wind moves the real time', () => {
    const s = farm(4, { windmill: false });
    const milled: GameState = { ...s, village: { ...s.village, levels: { ...s.village.levels, windmill: 3 } } };
    expect(affordApprox(milled, 'ducats')).toBe(true);
    expect(affordApprox(s, 'ducats')).toBe(false);
  });
});

/** What a row shows for a shortfall: the time rounded up to the minute, none past the cap. */
function shownSec(t: number | null): number | null {
  if (t === null || t > AFFORD.maxShowSec) return null;
  return Math.ceil(t / AFFORD.roundSec) * AFFORD.roundSec;
}

describe('shortfall: the «Бракує N · ≈ час» fields of a row out of reach (UI-02 → UI-10)', () => {
  it('farm offers: shortBy = price − ducats and the shown time when out of reach, nothing when in reach', () => {
    let short = 0;
    let reach = 0;
    for (const s of SAMPLES) {
      for (const id of FARM_BUILDING_IDS) {
        const r = farmRowView(s, id, 10);
        if (r.count === 0) continue;
        const f = shortfall(s, r.price, 'ducats', r.blocked === 'ducats');
        expect(f.affordApprox).toBe(affordApprox(s, 'ducats'));
        if (r.blocked === 'ducats') {
          short += 1;
          expect(f.shortBy?.eq(r.price.sub(s.currencies.ducats))).toBe(true);
          expect(f.affordInSec).toBe(shownSec(timeToAfford(s, r.price, 'ducats')));
        } else {
          reach += 1;
          expect(f.shortBy).toBeNull();
          expect(f.affordInSec).toBeNull();
        }
      }
    }
    expect(short).toBeGreaterThan(0);
    expect(reach).toBeGreaterThan(0);
  });

  it('a short wait is shown rounded up to the minute; a wait past the cap shows the shortfall alone', () => {
    const s0 = farm(6, { windmill: false });
    const s: GameState = { ...s0, currencies: { ...s0.currencies, ducats: Big.ZERO } };
    const rate = farmIncomeRate(s, steadyModifiers(s));
    const quick = rate.mul(AFFORD.roundSec / 3);
    expect(shortfall(s, quick, 'ducats', true).affordInSec).toBe(AFFORD.roundSec);
    const slow = rate.mul(AFFORD.maxShowSec + AFFORD.roundSec);
    const f = shortfall(s, slow, 'ducats', true);
    expect(f.affordInSec).toBeNull();
    expect(f.shortBy?.eq(slow)).toBe(true);
    // A whole number of minutes stays that number (rounded up, not one more).
    const exact = rate.mul(AFFORD.roundSec * 3);
    expect(shortfall(s, exact, 'ducats', true).affordInSec).toBe(AFFORD.roundSec * 3);
  });

  it('glory (Sich, culture, heroes): the same fields on gloryRate, never an estimate', () => {
    const s = farm(9);
    const rate = gloryRate(s, steadyModifiers(s));
    expect(rate.gt(0)).toBe(true);
    const price = s.currencies.glory.add(rate.mul(AFFORD.roundSec * 2));
    const f = shortfall(s, price, 'glory', true);
    expect(f.shortBy?.eq(price.sub(s.currencies.glory))).toBe(true);
    expect(f.affordInSec).toBe(shownSec(timeToAfford(s, price, 'glory')));
    expect(f.affordApprox).toBe(false);
  });

  it('no income: the shortfall alone, no time', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    const f = shortfall(s, s.currencies.ducats.add(5), 'ducats', true);
    expect(f.shortBy?.eq(5)).toBe(true);
    expect(f.affordInSec).toBeNull();
  });
});
