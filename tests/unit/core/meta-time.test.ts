// M6-03 (plan M6 §0, AC 1; ADR 026; SPEC §2.6, §3.3, §3.9, §6.3): the pure time functions of the meta — weather,
// season, holiday, stork and deal of the day. Nothing is stored: each is a function of (seed, time[, zone, land]).
import { describe, expect, it } from 'vitest';
import { HOLIDAYS } from '../../../src/content/holidays.ts';
import { landOf, LANDS } from '../../../src/content/lands.ts';
import { STORK } from '../../../src/content/meta.ts';
import { WEATHER, WEATHER_IDS, type WeatherId } from '../../../src/content/meta-time.ts';
import { SEASON_OF_MONTH } from '../../../src/content/season.ts';
import {
  dayChanges,
  dealAt,
  dealOf,
  holidayAt,
  localDate,
  orthodoxEaster,
  weatherAt,
  weatherChanges,
} from '../../../src/core/systems/meta-time.ts';
import { seasonAt } from '../../../src/core/systems/season.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';
import { storkAt, storkFlight, storkSlot } from '../../../src/core/systems/stork.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ZONES = [-720, 0, 840] as const;
/** The first instant of local date y-m-d hh:00 in zone `tz` (minutes east of UTC). */
const local = (tz: number, y: number, m: number, d: number, h = 0): number => Date.UTC(y, m - 1, d, h) - tz * MIN;
const T0 = Date.UTC(2026, 11, 18); // golden start: 2026-12-18 00:00 UTC (a slot boundary)
const SLOT_MS = WEATHER.slotSec * 1000;
/** Recorded from the first implementation (M6-03), one row per day of 48 slots; frozen since. */
const GOLDEN_WEATHER: Readonly<Record<1 | 2 | 3, string>> = {
  1: [
    'rrcrrfcfrccccfcccccfcrfccrccfrrcrrcccccrrccccccc',
    'rccccccffccrccfrccrrccccrcrcccrfccrcccccrccccccr',
    'ccccccccfccrccrrrccccccccfrcccrcccfcccrfrcccccfc',
    'rccccfccrffccrcfcrrccfcrrccffrrrcfccccccccccrccc',
    'cccccccrcrfrcrrcccrcrfccrfccrrcccfrrrccccccccfcr',
    'cffccccfccrcrrrccccrrccfccfrcccfccccfcfrcffccccf',
    'rfccccccccccrrrccccccrrccfffccccrcccccccccrfcccf',
  ].join(''),
  2: [
    'cccccfccrfrcrccccrrrcccccccfccrrfrccfccrfrrrffcc',
    'cccccrrccccrcfcfrcrfccrccccrcfccrfrccccrrrcrrfrc',
    'fcffcfrfrccrfrcccrcccrfccrcfcccrrcrcffcfcfccrccf',
    'rrcffcccccccccfcrrcrrccccrcfcrcfcccccrrcccfccrrr',
    'ccccfcccffccfccfcccfrrrcrrrccccccccrcccrcrcccrcc',
    'ccrrcccccrcrrrffccfcfrcfrrccrfccrcrffrrcccrccccc',
    'rccrrfrrrccrcccccccccrfcrccrrfrccccfrfcrrccfffcc',
  ].join(''),
  3: [
    'rcrrrfrcccrccfccccccrcccfrfrcfcccrfcccrrrfcccccc',
    'cccccrcfcrcrcrcccccccfcrccrcrfccfrccffccrccrcrcr',
    'rcrcfcrcccccfcccrfccrcrcccccrcfcrrfcfrccrrrrrrcf',
    'rfcccrccccfccfrccrcrcccrrrcccccrcccfcccrccfcccff',
    'crccccrrcfrfcrrcfcrcrccfcrfccccrccccccfcfccfcrcc',
    'cccrrrccccrfcrccfrccrccccrrcfccrcccrrrfrfffccfcc',
    'cccccfccrrfrrcccccfccfccrcccrrcccrfcrccrcrccrcrc',
  ].join(''),
};

describe('weatherAt', () => {
  const letter: Record<WeatherId, string> = { clear: 'c', rain: 'r', fog: 'f' };
  const week = (seed: number): string =>
    Array.from({ length: (7 * DAY) / SLOT_MS }, (_, i) => letter[weatherAt(seed, T0 + i * SLOT_MS)]).join('');

  // Golden (frozen once shipped — a schedule a seed made must stay): one letter per 30-min slot, 7 days from T0.
  it.each([
    [1, GOLDEN_WEATHER[1]],
    [2, GOLDEN_WEATHER[2]],
    [3, GOLDEN_WEATHER[3]],
  ])('seed %i: the 7-day schedule is pinned', (seed, golden) => {
    expect(week(seed)).toBe(golden);
  });

  it('is constant inside a slot', () => {
    for (let i = 0; i < 200; i++) {
      const start = T0 + i * SLOT_MS;
      expect(weatherAt(1, start + SLOT_MS - 1)).toBe(weatherAt(1, start));
      expect(weatherAt(1, start + SLOT_MS / 2)).toBe(weatherAt(1, start));
    }
  });

  it.each([1, 2, 3])('seed %i: over 60 days every state takes its weight ±2 %%', (seed) => {
    const slots = (60 * DAY) / SLOT_MS;
    const counts: Record<WeatherId, number> = { clear: 0, rain: 0, fog: 0 };
    for (let i = 0; i < slots; i++) counts[weatherAt(seed, T0 + i * SLOT_MS)] += 1;
    const total = WEATHER_IDS.reduce((s, id) => s + WEATHER.weights[id], 0);
    for (const id of WEATHER_IDS) expect(Math.abs(counts[id] / slots - WEATHER.weights[id] / total)).toBeLessThan(0.02);
  });

  it.each([1, 2, 3])('seed %i: over a year every share is within 4σ of its weight (a band off by 5 shows)', (seed) => {
    const slots = (365 * DAY) / SLOT_MS;
    const counts: Record<WeatherId, number> = { clear: 0, rain: 0, fog: 0 };
    for (let i = 0; i < slots; i++) counts[weatherAt(seed, T0 + i * SLOT_MS)] += 1;
    const total = WEATHER_IDS.reduce((s, id) => s + WEATHER.weights[id], 0);
    for (const id of WEATHER_IDS) {
      const p = WEATHER.weights[id] / total;
      const sigma = Math.sqrt((p * (1 - p)) / slots);
      expect(Math.abs(counts[id] / slots - p), id).toBeLessThan(4 * sigma);
    }
  });

  it('merges equal neighbours: changes are real, on slot bounds, never closer than one slot', () => {
    for (const seed of [1, 2, 3]) {
      const changes = weatherChanges(seed, T0, T0 + 7 * DAY);
      expect(changes.length).toBeGreaterThan(0);
      let prev = T0;
      for (const b of changes) {
        expect(b % SLOT_MS).toBe(0);
        expect(b - prev).toBeGreaterThanOrEqual(SLOT_MS);
        expect(weatherAt(seed, b)).not.toBe(weatherAt(seed, b - 1));
        prev = b;
      }
      // Every slot bound not listed is no change (merged).
      const set = new Set(changes);
      for (let b = T0 + SLOT_MS; b <= T0 + 7 * DAY; b += SLOT_MS)
        if (!set.has(b)) expect(weatherAt(seed, b)).toBe(weatherAt(seed, b - 1));
    }
  });

  it('reproduces weatherAt from the weather at `from` plus its changes, at every later slot', () => {
    for (const seed of [1, 2, 3]) {
      const from = T0 + 7 * MIN; // unaligned
      const to = from + 3 * DAY;
      const changes = weatherChanges(seed, from, to);
      let k = 0;
      let w = weatherAt(seed, from);
      for (let t = from; t <= to; t += 5 * MIN) {
        while (k < changes.length && (changes[k] ?? Infinity) <= t) {
          w = weatherAt(seed, changes[k] ?? t);
          k += 1;
        }
        expect(weatherAt(seed, t)).toBe(w);
      }
    }
  });

  it('is the half-open (from, to]: a change at `from` itself is not reported, one at `to` is', () => {
    const seed = 1;
    const all = weatherChanges(seed, T0, T0 + 7 * DAY);
    const [b0, b1] = all;
    if (b0 === undefined || b1 === undefined) throw new Error('the golden week has changes');
    // `from` exactly on a change: not listed; `to` exactly on the next one: listed.
    expect(weatherChanges(seed, b0, b1)).toEqual([b1]);
    // An unaligned `from` inside the slot before b0: b0 is listed, nothing earlier (the slot `from` is in is not a change).
    expect(weatherChanges(seed, b0 - SLOT_MS / 3, b0)).toEqual([b0]);
    expect(weatherChanges(seed, b0 - SLOT_MS / 3, b0 - 1)).toEqual([]);
  });

  it('depends on the seed: the schedules differ between seeds', () => {
    expect(week(1)).not.toBe(week(2));
  });
});

describe('seasonAt', () => {
  const boundaries: readonly [month: number, before: string, after: string][] = [
    [1, 'winter', 'winter'],
    [3, 'winter', 'spring'],
    [6, 'spring', 'summer'],
    [9, 'summer', 'autumn'],
    [12, 'autumn', 'winter'],
  ];
  it.each(ZONES)('zone %i: the season turns at local midnight of the 1st', (tz) => {
    for (const [month, before, after] of boundaries) {
      const at = local(tz, 2027, month, 1);
      expect(seasonAt(at - 1, tz)).toBe(before);
      expect(seasonAt(at, tz)).toBe(after);
    }
  });

  it('reads the local month, not the UTC one', () => {
    const utcMarch1 = Date.UTC(2027, 2, 1, 6); // 06:00 UTC on 1 March
    expect(seasonAt(utcMarch1, 0)).toBe('spring');
    expect(seasonAt(utcMarch1, -720)).toBe('winter'); // 18:00 on 28 February
    expect(seasonAt(Date.UTC(2027, 1, 28, 12), 840)).toBe('spring'); // 02:00 on 1 March
  });

  it.each(ZONES)('zone %i: localDate matches Date for every day 1960–2110, at 00:00 and 23:59:59.999', (tz) => {
    // Pins the leap rules: 2000 is a leap year, 2100 is not.
    const first = Date.UTC(1960, 0, 1) / DAY;
    const last = Date.UTC(2110, 11, 31) / DAY;
    for (let day = first; day <= last; day++) {
      for (const t of [day * DAY - tz * MIN, (day + 1) * DAY - 1 - tz * MIN]) {
        const d = new Date(t + tz * MIN);
        const got = localDate(t, tz);
        if (got.year !== d.getUTCFullYear() || got.month !== d.getUTCMonth() + 1 || got.day !== d.getUTCDate())
          expect(got).toEqual({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
      }
    }
  });

  it('maps each month by content', () => {
    for (let m = 1; m <= 12; m++) expect(seasonAt(local(0, 2028, m, 15), 0)).toBe(SEASON_OF_MONTH[m - 1]);
  });
});

describe('holidayAt', () => {
  // Orthodox Easter (Julian paschalion → Gregorian date). Independent sources, checked 2026-12-18:
  // - timeanddate.com, «Orthodox Easter Day» (table 2021–2031): 2025-04-20, 2026-04-12, 2027-05-02, 2028-04-16,
  //   2029-04-08, 2030-04-28 — https://www.timeanddate.com/holidays/us/orthodox-easter-day
  // - Wikipedia, «Easter», table «Easter dates 2015–2030», column Julian Easter (Gregorian dates): the same six.
  // - Wikipedia, «List of dates for Easter», Julian table: variant 1 (Julian 22 March) latest 2010 → 4 April 2010;
  //   variant 28* (Julian 18 April, leap years) latest 2016, next 2100 → 1 May 2016 (+13) and 2 May 2100 (+14: the
  //   Julian–Gregorian gap grows on 1 March 2100) — https://en.wikipedia.org/wiki/List_of_dates_for_Easter
  it.each([
    [2010, 4, 4],
    [2016, 5, 1],
    [2100, 5, 2],
    [2025, 4, 20],
    [2026, 4, 12],
    [2027, 5, 2],
    [2028, 4, 16],
    [2029, 4, 8],
    [2030, 4, 28],
  ])('Easter %i is %i/%i', (year, month, day) => {
    expect(orthodoxEaster(year)).toEqual({ month, day });
  });

  it('every Easter 1900–2199 is a Sunday between 4 April and 8 May (Julian 22 March – 25 April)', () => {
    for (let year = 1900; year < 2200; year++) {
      const { month, day } = orthodoxEaster(year);
      const t = Date.UTC(year, month - 1, day);
      expect(new Date(t).getUTCDay(), String(year)).toBe(0);
      const gap = Math.floor(year / 100) - Math.floor(year / 400) - 2;
      expect(t, String(year)).toBeGreaterThanOrEqual(Date.UTC(year, 2, 22) + gap * DAY);
      expect(t, String(year)).toBeLessThanOrEqual(Date.UTC(year, 3, 25) + gap * DAY);
    }
  });

  it.each(ZONES)('zone %i: Easter lasts its content days from the local Sunday', (tz) => {
    const sunday = local(tz, 2026, 4, 12);
    const days = HOLIDAYS.easter.dates.kind === 'easter' ? HOLIDAYS.easter.dates.days : 0;
    expect(holidayAt(sunday - 1, tz)).toBeNull();
    expect(holidayAt(sunday, tz)).toBe('easter');
    expect(holidayAt(sunday + days * DAY - 1, tz)).toBe('easter');
    expect(holidayAt(sunday + days * DAY, tz)).toBeNull();
  });

  it.each(ZONES)('zone %i: Коляда runs 24.12–06.01 across New Year', (tz) => {
    expect(holidayAt(local(tz, 2026, 12, 24) - 1, tz)).toBeNull();
    expect(holidayAt(local(tz, 2026, 12, 24), tz)).toBe('koliada');
    expect(holidayAt(local(tz, 2026, 12, 31, 23), tz)).toBe('koliada');
    expect(holidayAt(local(tz, 2027, 1, 1), tz)).toBe('koliada');
    expect(holidayAt(local(tz, 2027, 1, 7) - 1, tz)).toBe('koliada');
    expect(holidayAt(local(tz, 2027, 1, 7), tz)).toBeNull();
  });

  it.each(ZONES)('zone %i: Купала is the night 23→24.06 in local time', (tz) => {
    const k = HOLIDAYS.kupala.dates;
    if (k.kind !== 'fixed') throw new Error('kupala must be a fixed span');
    const from = local(tz, 2027, k.from.month, k.from.day, k.from.hour);
    const to = local(tz, 2027, k.to.month, k.to.day, k.to.hour);
    expect(k.from).toMatchObject({ month: 6, day: 23 });
    expect(k.to).toMatchObject({ month: 6, day: 24 });
    expect(holidayAt(local(tz, 2027, 6, 23, 12), tz)).toBeNull(); // the day before the night
    expect(holidayAt(from - 1, tz)).toBeNull();
    expect(holidayAt(from, tz)).toBe('kupala');
    expect(holidayAt(local(tz, 2027, 6, 24, 0), tz)).toBe('kupala'); // midnight inside the night
    expect(holidayAt(to - 1, tz)).toBe('kupala');
    expect(holidayAt(to, tz)).toBeNull();
    expect(holidayAt(local(tz, 2027, 6, 24, 12), tz)).toBeNull();
  });

  it.each(ZONES)('zone %i: Покрова is the whole local day 01.10', (tz) => {
    expect(holidayAt(local(tz, 2027, 10, 1) - 1, tz)).toBeNull();
    expect(holidayAt(local(tz, 2027, 10, 1), tz)).toBe('pokrova');
    expect(holidayAt(local(tz, 2027, 10, 2) - 1, tz)).toBe('pokrova');
    expect(holidayAt(local(tz, 2027, 10, 2), tz)).toBeNull();
  });

  it('is the same instant → different holiday by zone (local dates)', () => {
    const t = Date.UTC(2027, 8, 30, 14); // 30.09 14:00 UTC = 01.10 04:00 at +840
    expect(holidayAt(t, 0)).toBeNull();
    expect(holidayAt(t, 840)).toBe('pokrova');
  });

  it('an ordinary day is no holiday', () => {
    expect(holidayAt(local(0, 2027, 8, 10, 12), 0)).toBeNull();
  });
});

describe('storkAt', () => {
  const SLOT = STORK.slotSec * 1000;
  // Start-to-start gaps are slotSec ± (spanSec − flightSec); SPEC §3.3 asks for 5–15 min.
  const LEEWAY = (STORK.spanSec - STORK.flightSec) * 1000;
  it('the content keeps the gaps inside SPEC §3.3 «раз на 5–15 хв»', () => {
    expect(SLOT - LEEWAY).toBeGreaterThanOrEqual(5 * MIN);
    expect(SLOT + LEEWAY).toBeLessThanOrEqual(15 * MIN);
  });

  it.each([1, 2, 3])(
    'seed %i: over 10 000 slots every gap is slotSec ± leeway and each flight lies in its slot',
    (seed) => {
      const first = storkSlot(T0);
      let prevStart: number | null = null;
      for (let slot = first; slot < first + 10_000; slot++) {
        const f = storkFlight(seed, slot);
        expect(f.slot).toBe(slot);
        expect(f.end - f.start).toBe(STORK.flightSec * 1000);
        expect(f.start).toBeGreaterThanOrEqual(slot * SLOT);
        expect(f.end).toBeLessThanOrEqual(slot * SLOT + STORK.spanSec * 1000);
        if (prevStart !== null) {
          const gap = f.start - prevStart;
          expect(gap).toBeGreaterThanOrEqual(SLOT - LEEWAY);
          expect(gap).toBeLessThanOrEqual(SLOT + LEEWAY);
        }
        prevStart = f.start;
      }
    },
  );

  it('is the flight in the air at t, else null', () => {
    const f = storkFlight(1, storkSlot(T0));
    expect(storkAt(1, f.start - 1)).toBeNull();
    expect(storkAt(1, f.start)).toEqual(f);
    expect(storkAt(1, f.end - 1)).toEqual(f);
    expect(storkAt(1, f.end)).toBeNull();
  });

  it('is deterministic and differs by seed', () => {
    const slot = storkSlot(T0);
    expect(storkFlight(7, slot)).toEqual(storkFlight(7, slot));
    const starts = (seed: number): number[] => Array.from({ length: 50 }, (_, i) => storkFlight(seed, slot + i).start);
    expect(starts(1)).not.toEqual(starts(2));
  });
});

describe('dealOf', () => {
  it('is one building of the current land, the same for the whole local day', () => {
    for (const land of LANDS) {
      for (const tz of ZONES) {
        const day = dayAt(T0, tz);
        const deal = dealOf(1, day, land.id);
        expect(land.buildingIds).toContain(deal);
        const start = day * DAY - tz * MIN;
        for (let t = start; t < start + DAY; t += 17 * MIN) expect(dealAt(1, t, tz, land.id)).toBe(deal);
        expect(dealAt(1, start + DAY - 1, tz, land.id)).toBe(deal);
      }
    }
  });

  it('is deterministic and varies over days and seeds', () => {
    const land = landOf('khortytsia');
    const day = dayAt(T0, 0);
    expect(dealOf(3, day, land.id)).toBe(dealOf(3, day, land.id));
    const month = (seed: number): string[] => Array.from({ length: 30 }, (_, i) => dealOf(seed, day + i, land.id));
    expect(new Set(month(1)).size).toBeGreaterThan(1);
    expect(month(1)).not.toEqual(month(2));
  });
});

describe('dayChanges (M6-07: the breakpoints of the deal and the holidays)', () => {
  /** The reference: every local hour boundary where the holiday changes or a local day begins. */
  function scan(from: number, to: number, tz: number): number[] {
    const out: number[] = [];
    let prev = holidayAt(from, tz);
    for (let b = (Math.floor((from + tz * MIN) / HOUR) + 1) * HOUR - tz * MIN; b <= to; b += HOUR) {
      const next = holidayAt(b, tz);
      if (next !== prev || dayAt(b, tz) !== dayAt(b - 1, tz)) out.push(b);
      prev = next;
    }
    return out;
  }

  it('equals the hour-by-hour scan over 2025–2027, in four zones, from the content spans', () => {
    for (const tz of [-720, 0, 330, 840]) {
      // Ten-day windows at odd offsets cover every holiday edge, the Easter week and New Year's wrap.
      for (let from = Date.UTC(2025, 0, 1) + 7 * MIN; from < Date.UTC(2027, 11, 31); from += 9 * DAY) {
        const to = from + 10 * DAY;
        expect(dayChanges(from, to, tz), `${String(tz)} ${new Date(from).toISOString()}`).toEqual(scan(from, to, tz));
      }
    }
  });

  it('is (from, to]: a boundary at `from` is not a change, one at `to` is', () => {
    const midnight = Date.UTC(2026, 9, 1); // Pokrova begins
    expect(dayChanges(midnight, midnight + HOUR, 0)).toEqual([]);
    expect(dayChanges(midnight - HOUR, midnight, 0)).toEqual([midnight]);
  });
});
