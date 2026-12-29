// M6-15 (SPEC §2.6, §9.6): the rows of the day's bonuses in «… — джерела» — weather, the deal, the fair, a holiday and a
// visitor's buff, each only while it runs, with what it adds now and until when. The base with its percents plus the
// rows is the number of the HUD, also under the ceiling of the temporary multipliers.
import { describe, expect, it } from 'vitest';
import { DEAL, TEMPORARY_MAX, WEATHER, type WeatherId } from '../../../src/content/meta-time.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import type { Big } from '../../../src/core/big.ts';
import { hudView } from '../../../src/core/selectors.ts';
import {
  modifierBreakdown,
  sourcesAmount,
  type AmountField,
  type TemporaryRow,
} from '../../../src/core/sources-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { dealAt, holidayAt, weatherAt } from '../../../src/core/systems/meta-time.ts';
import { withOwnLevels } from './land1.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const SLOT = WEATHER.slotSec * 1000;
const ORDINARY = Date.UTC(2026, 10, 17, 12);
const WINTER = Date.UTC(2026, 11, 10, 12);
const POKROVA = Date.UTC(2026, 9, 1, 12);
const KUPALA = Date.UTC(2026, 5, 23, 23);

/** A played land-1 farm with an army at `now`, its zone `tz`. */
function farm(now: number, { seed = 5, tz = 0, fair = 2 } = {}): GameState {
  const s = createInitialState({ seed, now });
  return {
    ...s,
    settings: { ...s.settings, tzOffsetMin: tz },
    story: { seen: [...STORY_BEAT_IDS] },
    army: { infantry: 12 },
    village: {
      ...withOwnLevels(s.village, { field: 40, garden: 35, apiary: 30, windmill: 27, potter: 20, fair }),
      sichLevels: { ...s.village.sichLevels, walls: 6, kurins: 4, maidan: 3 },
    },
    boosts: { fairUntil: 0, visitor: null },
  };
}
const timeOf = (seed: number, w: WeatherId, from: number): number => {
  for (let t = from; t < from + 20 * DAY; t += SLOT) if (weatherAt(seed, t) === w) return t;
  throw new Error(`no ${w}`);
};
const amount = (s: GameState, field: Exclude<AmountField, 'powerMult'>) => {
  const a = sourcesAmount(s, field);
  if (a.unit === 'power') throw new Error('a rate expected');
  return a;
};
const rel = (a: Big, b: Big): number => Math.abs(a.div(b).toNumber() - 1);
/** The rows add up to the HUD's number. */
function expectSum(s: GameState, field: Exclude<AmountField, 'powerMult'>): readonly TemporaryRow[] {
  const a = amount(s, field);
  const hud = hudView(s);
  expect(a.now.eq(field === 'incomeMult' ? hud.ducatsPerSec : hud.gloryPerSec), field).toBe(true);
  const steady = a.without.mul(1 + modifierBreakdown(s, field).sources.reduce((n, x) => n + x.share, 0));
  const total = a.temporary.reduce((sum, r) => sum.add(r.gain), steady);
  expect(rel(total, a.now), field).toBeLessThan(1e-9);
  return a.temporary;
}
const kinds = (rows: readonly TemporaryRow[]): string[] => rows.map((r) => r.kind);

describe('the day’s rows of a rate', () => {
  it('income: rain, the deal, the fair and the potter at once, in this order, with their ends; the sum is the HUD’s', () => {
    const now = timeOf(5, 'rain', ORDINARY) + 7 * MIN;
    const s: GameState = {
      ...farm(now),
      boosts: { fairUntil: now + 3 * MIN, visitor: { id: 'hanchar', until: now + 20 * MIN, doubled: false } },
    };
    const [rain, deal, fair, potter] = expectSum(s, 'incomeMult');
    expect(rain).toMatchObject({ kind: 'weather', id: 'rain', snow: false, percent: 8, idle: false });
    expect(deal).toMatchObject({ kind: 'deal', building: dealAt(5, now, 0, 'khortytsia'), percent: 10 });
    expect(deal?.until).toBe(Math.ceil(now / DAY) * DAY);
    expect(fair).toMatchObject({ kind: 'fair', percent: 100, until: now + 3 * MIN });
    // The fair already gives the most (TEMPORARY_MAX.income): the potter's buff runs, adds nothing and says so.
    expect(TEMPORARY_MAX.income).toBe(2);
    expect(potter).toMatchObject({ kind: 'visitor', id: 'hanchar', percent: 10, idle: true, until: now + 20 * MIN });
    expect(potter?.gain.isZero()).toBe(true);
    // The weather's end: the first slot of another weather.
    const until = rain?.until ?? 0;
    expect(until % SLOT).toBe(0);
    expect(weatherAt(5, until)).not.toBe('rain');
    expect(weatherAt(5, until - 1)).toBe('rain');
  });

  it('the potter without a fair gives his 10 %', () => {
    const s: GameState = {
      ...farm(ORDINARY),
      boosts: { fairUntil: 0, visitor: { id: 'hanchar', until: ORDINARY + MIN, doubled: false } },
    };
    const row = expectSum(s, 'incomeMult').find((r) => r.kind === 'visitor');
    expect(row).toMatchObject({ percent: 10, idle: false });
    expect(row?.gain.gt(0)).toBe(true);
  });

  it('only while each runs: no fair once over, no deal without the fair building, fog and a weather that lifts nothing', () => {
    const fog = timeOf(5, 'fog', ORDINARY);
    const over: GameState = {
      ...farm(fog, { fair: 0 }),
      boosts: { fairUntil: fog, visitor: { id: 'hanchar', until: fog, doubled: false } },
    };
    expect(expectSum(over, 'incomeMult')).toEqual([]);
    const clear = timeOf(5, 'clear', ORDINARY);
    const s = farm(clear, { fair: 0 });
    expect(kinds(expectSum(s, 'incomeMult'))).toEqual(['weather']);
    const noBees: GameState = { ...s, village: withOwnLevels(s.village, { field: 40, apiary: 0 }) };
    expect(expectSum(noBees, 'incomeMult')).toEqual([]);
  });

  it('a deal on a building that does not stand yet is no row', () => {
    const now = timeOf(5, 'fog', ORDINARY);
    const s = farm(now);
    const deal = dealAt(5, now, 0, 'khortytsia');
    const without: GameState = {
      ...s,
      village: withOwnLevels(s.village, { field: 40, garden: 35, fair: 2, [deal]: deal === 'fair' ? 2 : 0 }),
    };
    expect(kinds(expectSum(without, 'incomeMult'))).toEqual(deal === 'fair' ? ['deal'] : []);
  });

  it('winter rain is snow', () => {
    const now = timeOf(5, 'rain', WINTER);
    expect(expectSum(farm(now), 'incomeMult')[0]).toMatchObject({ kind: 'weather', id: 'rain', snow: true });
  });

  it('glory: the holiday to its local end, the kobzar idle under Pokrova and cut on Kupala; no row of the weather', () => {
    const kobzar = (at: number, tz = 0): GameState => ({
      ...farm(at, { tz }),
      boosts: { fairUntil: 0, visitor: { id: 'kobzar', until: at + MIN, doubled: false } },
    });
    const [pokrova, idle] = expectSum(kobzar(POKROVA, 120), 'gloryMult');
    expect(pokrova).toMatchObject({ kind: 'holiday', id: 'pokrova', percent: 100, until: Date.UTC(2026, 9, 1, 22) });
    expect(idle).toMatchObject({ kind: 'visitor', id: 'kobzar', idle: true, percent: 25 });
    // Kupala × 1.5 leaves room for the whole × 1.25 (1.875 ≤ 2).
    const [kupala, whole] = expectSum(kobzar(KUPALA), 'gloryMult');
    expect(kupala).toMatchObject({ kind: 'holiday', id: 'kupala', percent: 50, until: Date.UTC(2026, 5, 24, 5) });
    expect(whole).toMatchObject({ kind: 'visitor', idle: false, percent: 25 });
    expect(kinds(expectSum(kobzar(ORDINARY), 'gloryMult'))).toEqual(['visitor']);
  });

  it('a holiday that moves no glory or income is no row (Koliada); the power has none', () => {
    const at = Date.UTC(2026, 11, 26, 12);
    expect(holidayAt(at, 0)).toBe('koliada');
    expect(expectSum(farm(at), 'gloryMult')).toEqual([]);
    expect(kinds(expectSum(farm(at), 'incomeMult'))).not.toContain('holiday');
    expect(sourcesAmount(farm(at), 'powerMult')).not.toHaveProperty('temporary');
    expect(DEAL.mult).toBe(1.1);
  });
});
