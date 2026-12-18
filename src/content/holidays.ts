// Holidays (SPEC §3.9; plan M6 §0, Q1; ADR 026): the new church calendar of the OCU and UGCC (from 1 September 2023:
// Christmas 25.12, Kupala 24.06, Pokrova 01.10); Easter by the Julian paschalion, converted to the Gregorian date.
// Every boundary is in the player's local time (`settings.tzOffsetMin`). M6-03 holds the dates `holidayAt` reads;
// the effects (×2 pysanky, glory ×1.5 / ×2, Easter quests) are appended here by M6-04.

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

/** In the order `holidayAt` checks them (the spans never overlap — content test in M6-04). */
export const HOLIDAY_IDS: readonly HolidayId[] = ['koliada', 'easter', 'kupala', 'pokrova'];

export const HOLIDAYS: Readonly<Record<HolidayId, { readonly dates: HolidayDates }>> = {
  /** Святвечір 24.12 – Водохреще 06.01 inclusive. */
  koliada: { dates: { kind: 'fixed', from: { month: 12, day: 24, hour: 0 }, to: { month: 1, day: 7, hour: 0 } } },
  /** Easter Sunday and the week after it (7 days). */
  easter: { dates: { kind: 'easter', days: 7 } },
  /** The night 23 → 24.06 (dusk to dawn; hours — hypothesis). */
  kupala: { dates: { kind: 'fixed', from: { month: 6, day: 23, hour: 21 }, to: { month: 6, day: 24, hour: 5 } } },
  /** Покрова: the whole local day 01.10. */
  pokrova: { dates: { kind: 'fixed', from: { month: 10, day: 1, hour: 0 }, to: { month: 10, day: 2, hour: 0 } } },
};
