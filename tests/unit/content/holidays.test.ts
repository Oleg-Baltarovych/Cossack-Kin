// Holiday dates (SPEC §3.9; plan M6-03 review): ids agree with the table, moments are valid, spans never overlap.
import { describe, expect, it } from 'vitest';
import {
  HOLIDAY_IDS,
  HOLIDAYS,
  type HolidayId,
  type HolidayNameKey,
  type MonthDayHour,
} from '../../../src/content/holidays.ts';
import { orthodoxEaster } from '../../../src/core/systems/meta-time.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (year: number, m: MonthDayHour): number => Date.UTC(year, m.month - 1, m.day, m.hour);
const before = (a: MonthDayHour, b: MonthDayHour): boolean => at(2001, a) < at(2001, b);

/** The local spans [start, end) of `id` that begin in `year` (ms of a UTC-as-local clock). */
function span(id: HolidayId, year: number): readonly [number, number] {
  const d = HOLIDAYS[id].dates;
  if (d.kind === 'easter') {
    const e = orthodoxEaster(year);
    const start = Date.UTC(year, e.month - 1, e.day);
    return [start, start + d.days * DAY];
  }
  return [at(year, d.from), at(before(d.to, d.from) ? year + 1 : year, d.to)];
}

describe('HOLIDAYS', () => {
  it('HOLIDAY_IDS lists every key once', () => {
    expect(new Set(HOLIDAY_IDS).size).toBe(HOLIDAY_IDS.length);
    expect([...HOLIDAY_IDS].sort()).toEqual(Object.keys(HOLIDAYS).sort());
  });

  it('every fixed moment is a real date and hour (checked in a leap year)', () => {
    for (const id of HOLIDAY_IDS) {
      const d = HOLIDAYS[id].dates;
      if (d.kind === 'easter') {
        expect(Number.isInteger(d.days) && d.days >= 1, id).toBe(true);
        continue;
      }
      for (const m of [d.from, d.to]) {
        expect(Number.isInteger(m.month) && m.month >= 1 && m.month <= 12, id).toBe(true);
        expect(Number.isInteger(m.hour) && m.hour >= 0 && m.hour <= 23, id).toBe(true);
        const t = new Date(at(2028, m));
        expect([t.getUTCMonth() + 1, t.getUTCDate()], id).toEqual([m.month, m.day]);
      }
      expect(d.from, id).not.toEqual(d.to);
    }
  });

  it('no two holidays overlap in 2000–2100 (holidayAt returns the first match)', () => {
    for (let year = 2000; year <= 2100; year++) {
      const spans = HOLIDAY_IDS.flatMap((id) => [span(id, year - 1), span(id, year)].map((s) => ({ id, s })));
      for (const a of spans)
        for (const b of spans)
          if (a.id !== b.id) expect(a.s[1] <= b.s[0] || b.s[1] <= a.s[0], `${String(year)} ${a.id}/${b.id}`).toBe(true);
    }
  });

  it('every effect is a bonus (Q1: ×N > 1 or pool rows); the banner name is in the lazy guests table (uk, en)', () => {
    const guests = AREA_TABLES['guests'];
    for (const id of HOLIDAY_IDS) {
      const { effect } = HOLIDAYS[id];
      if (effect.kind !== 'dailyRows') expect(effect.mult, id).toBeGreaterThan(1);
      const nameKey: HolidayNameKey = `holiday.${id}.name`;
      expect(guests?.uk, id).toHaveProperty([nameKey]);
      expect(guests?.en, id).toHaveProperty([nameKey]);
      expect(MAIN_TABLES.uk, id).not.toHaveProperty([nameKey]);
    }
  });

  it('every pysanky multiplier is a whole number ≥ 1 (pysanky are counted in units)', () => {
    for (const id of HOLIDAY_IDS) {
      const e = HOLIDAYS[id].effect;
      if (e.kind !== 'pysankyMult') continue;
      expect(Number.isInteger(e.mult), id).toBe(true);
      expect(e.mult, id).toBeGreaterThanOrEqual(1);
    }
    expect(HOLIDAY_IDS.some((id) => HOLIDAYS[id].effect.kind === 'pysankyMult')).toBe(true);
  });
});
