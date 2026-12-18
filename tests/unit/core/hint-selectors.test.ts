// Row hints (plan M4.5 UI-02, Q6–Q8; SPEC §6.1, §12.3, §14): «Найвигідніше» = the bot's score with the wait, and the
// time to a price on the steady income, checked against the real `advance`.
import { describe, expect, it } from 'vitest';
import { BUY_MODES, FARM } from '../../../src/content/economy.ts';
import { AFFORD } from '../../../src/content/hints.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { WEATHER } from '../../../src/content/meta-time.ts';
import {
  KHORTYTSIA,
  KHORTYTSIA_BUILDING_IDS,
  type KhortytsiaBuildingId,
} from '../../../src/content/villages/khortytsia.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import type { BuyMode } from '../../../src/core/economy.ts';
import {
  affordApprox,
  bestBuy,
  buyScore,
  nearestShort,
  shortfall,
  timeToAfford,
} from '../../../src/core/hint-selectors.ts';
import { collectModifiers, farmIncomeRate, steadyModifiers } from '../../../src/core/modifiers.ts';
import { createRng, next, type Rng } from '../../../src/core/rng.ts';
import { farmRowView, sichRowView, visibleSichIds } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { withOwnLevels } from './land1.ts';
import { land1, type Land1Village } from './land1.ts';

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

/** Land 1's buildings whose income the time moves (content: food, the clear weather's building, the fair). */
const TIME_MOVED: readonly KhortytsiaBuildingId[] = KHORTYTSIA.buildings
  .filter(
    (b) =>
      b.kharchPerLevel !== undefined ||
      b.id === WEATHER.effects.khortytsia.clear.building ||
      b.id === KHORTYTSIA.fairBuilding,
  )
  .map((b) => b.id);

/**
 * A seeded farm: every beat seen (beats have their own tests), levels 0…max (some at the cap), ducats from nothing
 * to ~10 h of income; `steady: true` keeps every building the time moves at 0 — the windmill (wind), the food buildings
 * and the apiary (weather), the fair (the deal of the day; M6-07) — so the income does not depend on the time.
 */
function farm(seed: number, { steady = false } = {}): GameState {
  const { int, unit } = draws(seed);
  const s = createInitialState({ seed, now: T0 });
  const levels = { ...land1(s.village).levels };
  for (const id of KHORTYTSIA_BUILDING_IDS) levels[id] = int(8) === 0 ? FARM.levelMax : int(FARM.levelMax);
  if (steady) for (const id of TIME_MOVED) levels[id] = 0;
  const base: GameState = { ...s, story: { seen: [...STORY_BEAT_IDS] }, village: { ...land1(s.village), levels } };
  const income = farmIncomeRate(base, steadyModifiers(base)).toNumber();
  const ducats = income * 36_000 * unit() ** 3;
  return { ...base, currencies: { ...base.currencies, ducats: Big.from(ducats) }, army: { infantry: int(30) } };
}

/**
 * The score of one row as the selection must see it: the mode's offer of the row view (count, price), the steady
 * income and the steady Δincome of those levels; the arithmetic is `buyScore`, pinned by hand values below.
 */
function score(s: GameState, id: KhortytsiaBuildingId, mode: BuyMode): number {
  const row = farmRowView(s, id, mode);
  if (row.count === 0) return Infinity;
  const income = farmIncomeRate(s, steadyModifiers(s)).toNumber();
  const next: GameState = {
    ...s,
    village: withOwnLevels(s.village, { [id]: row.level + row.count }),
  };
  const gain = farmIncomeRate(next, steadyModifiers(next)).toNumber() - income;
  return buyScore(row.price.toNumber(), gain, s.currencies.ducats.toNumber(), income);
}

/** Argmin by brute force over the rows in their order; the first on a tie; null when no row scores. */
function argmin(s: GameState, mode: BuyMode): KhortytsiaBuildingId | null {
  let best: KhortytsiaBuildingId | null = null;
  let low = Infinity;
  for (const id of KHORTYTSIA_BUILDING_IDS) {
    const x = score(s, id, mode);
    if (x < low) {
      low = x;
      best = id;
    }
  }
  return best;
}

const SAMPLES = Array.from({ length: STATES }, (_, i) => farm(i + 1));

describe('buyScore: the bot score of §12.3 by hand (Q7)', () => {
  // Row A: price 100, +1/s (pays back in 100 s). Row B: price 1000, +20/s (pays back in 50 s). Income 10/s.
  const A = { price: 100, gain: 1 };
  const B = { price: 1000, gain: 20 };
  const INCOME = 10;

  it('an empty purse: the wait decides — A (10 + 100 = 110 s) beats B (100 + 50 = 150 s)', () => {
    expect(buyScore(A.price, A.gain, 0, INCOME)).toBe(110);
    expect(buyScore(B.price, B.gain, 0, INCOME)).toBe(150);
  });

  it('a full purse: no wait, the payback decides — B (50 s) beats A (100 s)', () => {
    expect(buyScore(A.price, A.gain, 5000, INCOME)).toBe(100);
    expect(buyScore(B.price, B.gain, 5000, INCOME)).toBe(50);
  });

  it('part of the price in the purse: only the rest is waited for', () => {
    expect(buyScore(B.price, B.gain, 400, INCOME)).toBe(60 + 50);
  });

  it('Infinity when it adds nothing, or is out of reach with no income; never NaN', () => {
    expect(buyScore(A.price, 0, 0, INCOME)).toBe(Infinity);
    expect(buyScore(A.price, A.gain, 0, 0)).toBe(Infinity);
    expect(buyScore(A.price, A.gain, A.price, 0)).toBe(A.price / A.gain);
    expect(buyScore(Infinity, 1, Infinity, INCOME)).toBe(Infinity);
    expect(buyScore(Infinity, 1, 0, INCOME)).toBe(Infinity);
  });
});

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

  it('the row price is the same with and without the wind (costMult has no wind term)', () => {
    for (const s of SAMPLES)
      for (const at of [T0, T0 + 3_600_000, T0 + 86_400_000])
        expect(collectModifiers(s, at).costMult).toBe(steadyModifiers(s).costMult);
  });

  it('is null when no row adds income (every building at the cap)', () => {
    const s0 = farm(5);
    const levels = Object.fromEntries(
      KHORTYTSIA_BUILDING_IDS.map((id) => [id, FARM.levelMax]),
    ) as Land1Village['levels'];
    const s: GameState = { ...s0, village: { ...land1(s0.village), levels } };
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
      const s = farm(i, { steady: true });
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

  it('ducats with a windmill, a food building, the apiary or the fair standing is an estimate («≈»): the time moves the real time', () => {
    const s = farm(4, { steady: true });
    const milled: GameState = { ...s, village: withOwnLevels(s.village, { windmill: 3 }) };
    expect(affordApprox(milled, 'ducats')).toBe(true);
    expect(affordApprox(s, 'ducats')).toBe(false);
    // M6-07: a building the weather or the deal moves makes it an estimate too.
    for (const id of TIME_MOVED)
      expect(affordApprox({ ...s, village: withOwnLevels(s.village, { [id]: 1 }) }, 'ducats'), id).toBe(true);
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
      for (const id of KHORTYTSIA_BUILDING_IDS) {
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
    const s0 = farm(6, { steady: true });
    const s: GameState = { ...s0, currencies: { ...s0.currencies, ducats: Big.ZERO } };
    const rate = farmIncomeRate(s, steadyModifiers(s));
    const quick = rate.mul(AFFORD.roundSec / 3);
    expect(shortfall(s, quick, 'ducats', true).affordInSec).toBe(AFFORD.roundSec);
    // Under one round step the row says «< 1 хв» (UI-10 review), never «≈ 1 хв».
    expect(shortfall(s, quick, 'ducats', true).affordUnder).toBe(true);
    expect(shortfall(s, rate.mul(AFFORD.roundSec * 2), 'ducats', true).affordUnder).toBe(false);
    const slow = rate.mul(AFFORD.maxShowSec + AFFORD.roundSec);
    const f = shortfall(s, slow, 'ducats', true);
    expect(f.affordInSec).toBeNull();
    expect(f.shortBy?.eq(slow)).toBe(true);
  });

  it('a whole number of minutes stays that number, float noise of price / rate included', () => {
    let noisy = 0;
    for (let i = 1; i <= STATES; i += 1) {
      const s = farm(i, { steady: true });
      const rate = farmIncomeRate(s, steadyModifiers(s));
      if (rate.isZero()) continue;
      for (let k = 1; k <= 5; k += 1) {
        const price = s.currencies.ducats.add(rate.mul(AFFORD.roundSec * k));
        const t = timeToAfford(s, price, 'ducats');
        if (t !== null && t !== AFFORD.roundSec * k) noisy += 1;
        expect(shortfall(s, price, 'ducats', true).affordInSec, `seed ${String(i)} ×${String(k)}`).toBe(
          AFFORD.roundSec * k,
        );
      }
    }
    // The case is real: some of these divisions do not come out exact.
    expect(noisy).toBeGreaterThan(0);
  });

  it('a windmill standing: ducats are an estimate («≈»), glory never', () => {
    const s0 = farm(4, { steady: true });
    const s: GameState = { ...s0, village: withOwnLevels(s0.village, { windmill: 3 }) };
    const ducats = shortfall(s, s.currencies.ducats.add(farmIncomeRate(s, steadyModifiers(s)).mul(90)), 'ducats', true);
    expect(ducats.affordApprox).toBe(true);
    expect(ducats.affordInSec).not.toBeNull();
    const glory = shortfall(s, s.currencies.glory.add(1), 'glory', true);
    expect(glory.affordApprox).toBe(false);
  });

  it('a purse that already covers the price has no shortfall, whatever the caller says', () => {
    const s = farm(2);
    const f = shortfall(s, s.currencies.ducats, 'ducats', true);
    expect(f.shortBy).toBeNull();
    expect(f.affordInSec).toBeNull();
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

describe('nearestShort: the one row of each list that says «Бракує N · час» (UI-10 review, Q8)', () => {
  it('is the first row in display order the row views block for the money alone, on 50 seeded states and every mode', () => {
    let farmSeen = 0;
    let sichSeen = 0;
    for (let i = 1; i <= STATES; i += 1) {
      const s0 = farm(i);
      const s: GameState = {
        ...s0,
        currencies: { ...s0.currencies, glory: Big.from(i * 7) },
        village: { ...land1(s0.village), sichLevels: { ...s0.village.sichLevels, kurins: i % 4, maidan: i % 3 } },
      };
      for (const mode of BUY_MODES) {
        const want = {
          farm: KHORTYTSIA_BUILDING_IDS.find((id) => farmRowView(s, id, mode).blocked === 'ducats') ?? null,
          sich: visibleSichIds(s).find((id) => sichRowView(s, id, mode).blocked === 'glory') ?? null,
        };
        expect(nearestShort(s, mode, 'farm'), `farm, seed ${String(i)} ${String(mode)}`).toBe(want.farm);
        expect(nearestShort(s, mode, 'sich'), `sich, seed ${String(i)} ${String(mode)}`).toBe(want.sich);
        if (want.farm !== null) farmSeen += 1;
        if (want.sich !== null) sichSeen += 1;
      }
    }
    expect(farmSeen).toBeGreaterThan(0);
    expect(sichSeen).toBeGreaterThan(0);
  });

  it('none when every row is in reach or at the cap', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    const rich: GameState = { ...s, currencies: { ...s.currencies, ducats: Big.from(1e300), glory: Big.from(1e300) } };
    expect([nearestShort(rich, 1, 'farm'), nearestShort(rich, 1, 'sich')]).toEqual([null, null]);
  });
});
