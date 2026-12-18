// M6-03 (plan M6 §0, AC 1; ADR 026; SPEC §2.6, §3.3, §3.9, §6.3): the pure time functions of the meta — weather,
// season, holiday, stork and deal of the day. Nothing is stored: each is a function of (seed, time[, zone, land]).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOLIDAYS } from '../../../src/content/holidays.ts';
import { landOf, LANDS } from '../../../src/content/lands.ts';
import { SEASON_OF_MONTH, STORK, WEATHER, WEATHER_IDS, type WeatherId } from '../../../src/content/meta.ts';
import {
  dealAt,
  dealOf,
  holidayAt,
  orthodoxEaster,
  seasonAt,
  storkAt,
  storkFlight,
  storkSlot,
  weatherAt,
  weatherChanges,
} from '../../../src/core/systems/meta-time.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';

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

  it('is independent of the wind stream (another salt): the schedules differ between seeds', () => {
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

  it('maps each month by content', () => {
    for (let m = 1; m <= 12; m++) expect(seasonAt(local(0, 2028, m, 15), 0)).toBe(SEASON_OF_MONTH[m - 1]);
  });
});

describe('holidayAt', () => {
  // Orthodox Easter (Julian paschalion → Gregorian date). Independent sources, checked 2026-12-18:
  // - Wikipedia, «List of dates for Easter» (Eastern column, Julian date + 13 days): 2025-04-20, 2026-04-12,
  //   2027-05-02, 2028-04-16, 2029-04-08, 2030-04-28 — https://en.wikipedia.org/wiki/List_of_dates_for_Easter
  // - timeanddate.com, «Orthodox Easter Day»: 2026-04-12, 2027-05-02; «Determining the Easter date»: in 2028
  //   both Easters fall on 16 April — https://www.timeanddate.com/holidays/common/orthodox-easter-day
  it.each([
    [2025, 4, 20],
    [2026, 4, 12],
    [2027, 5, 2],
    [2028, 4, 16],
    [2029, 4, 8],
    [2030, 4, 28],
  ])('Easter %i is %i/%i', (year, month, day) => {
    expect(orthodoxEaster(year)).toEqual({ month, day });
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
  it.each([1, 2, 3])('seed %i: over 10 000 slots every gap is 5–15 min and each flight lies in its slot', (seed) => {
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
        expect(gap).toBeGreaterThanOrEqual(5 * MIN);
        expect(gap).toBeLessThanOrEqual(15 * MIN);
      }
      prevStart = f.start;
    }
  });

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

describe('guard', () => {
  it('meta-time.ts does not import visitors.ts (plan M6-03)', () => {
    const src = readFileSync(new URL('../../../src/core/systems/meta-time.ts', import.meta.url), 'utf8');
    const imports = [...src.matchAll(/^\s*import[^;]*?from\s+['"]([^'"]+)['"]/gms)].map((m) => m[1] ?? '');
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((p) => /visitors(\.ts)?$/.test(p))).toEqual([]);
  });
});
