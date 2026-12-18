// Holidays (SPEC §3.9; plan M6 §0, Q1; ADR 026): the new church calendar of the OCU and UGCC (from 1 September 2023:
// Christmas 25.12, Kupala 24.06, Pokrova 01.10); Easter by the Julian paschalion, converted to the Gregorian date.
// Every boundary is in the player's local time (`settings.tzOffsetMin`). M6-03 holds the dates `holidayAt` reads;
// M6-04 the effects (Q1; read from M6-07 on) and the banner names (the lazy `meta` area). The effects are temporary
// multipliers outside `steadyModifiers` (ADR 026): missing a holiday takes nothing away.

export type HolidayId = 'koliada' | 'easter' | 'kupala' | 'pokrova';

/** A local moment of the year: month 1–12, day 1–31, hour 0–23. */
export interface MonthDayHour {
  readonly month: number;
  readonly day: number;
  readonly hour: number;
}

/**
 * When a holiday is: `fixed` — from `from` (inclusive) to `to` (exclusive), local; `to` before `from` in the year
 * wraps over New Year. `easter` — `days` local days from Easter Sunday (the Julian paschalion).
 */
export type HolidayDates =
  | { readonly kind: 'fixed'; readonly from: MonthDayHour; readonly to: MonthDayHour }
  | { readonly kind: 'easter'; readonly days: number };

/**
 * What a holiday changes (Q1): pysanky earned in play × `mult` (not purchases, not «Дарунок»); glory gain × `mult`;
 * or the daily pool's rows that need this holiday (`requires`, quests.ts) may be picked — the pool is read at start,
 * so Easter's 3 rows join it with M6-07, which wires the need (M6-04 start budget: 0 B).
 */
export type HolidayEffect =
  | { readonly kind: 'pysankyMult'; readonly mult: number }
  | { readonly kind: 'gloryMult'; readonly mult: number }
  | { readonly kind: 'dailyRows' };

export interface HolidayDef {
  readonly dates: HolidayDates;
  readonly effect: HolidayEffect;
  /** The holiday banner's name (lazy `meta` area). */
  readonly nameKey: string;
}

/** In the order `holidayAt` checks them (the spans never overlap — content test in M6-04). */
export const HOLIDAY_IDS: readonly HolidayId[] = ['koliada', 'easter', 'kupala', 'pokrova'];

export const HOLIDAYS: Readonly<Record<HolidayId, HolidayDef>> = {
  /** Святвечір 24.12 – Водохреще 06.01 inclusive: ×2 pysanky earned in play. */
  koliada: {
    dates: { kind: 'fixed', from: { month: 12, day: 24, hour: 0 }, to: { month: 1, day: 7, hour: 0 } },
    effect: { kind: 'pysankyMult', mult: 2 },
    nameKey: 'holiday.koliada.name',
  },
  /** Easter Sunday and the week after it (7 days): the 3 Easter rows of the daily pool (M6-07). */
  easter: { dates: { kind: 'easter', days: 7 }, effect: { kind: 'dailyRows' }, nameKey: 'holiday.easter.name' },
  /** The night 23 → 24.06 (dusk to dawn; hours — hypothesis): glory × 1.5. */
  kupala: {
    dates: { kind: 'fixed', from: { month: 6, day: 23, hour: 21 }, to: { month: 6, day: 24, hour: 5 } },
    effect: { kind: 'gloryMult', mult: 1.5 },
    nameKey: 'holiday.kupala.name',
  },
  /** Покрова, the Cossack feast: the whole local day 01.10, glory × 2. */
  pokrova: {
    dates: { kind: 'fixed', from: { month: 10, day: 1, hour: 0 }, to: { month: 10, day: 2, hour: 0 } },
    effect: { kind: 'gloryMult', mult: 2 },
    nameKey: 'holiday.pokrova.name',
  },
};
