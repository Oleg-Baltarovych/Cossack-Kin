// The meta's time functions (SPEC §2.6, §3.3, §3.9, §6.3; plan M6 §0, M6-03; ADR 026). Nothing here is stored or
// rolled from the RNG cursor: each is a pure function of (seed, time[, zone, land]), so online ticks and offline read
// the same schedule, and a reload changes nothing.
//   weatherAt — 30-min slots, each slot's weather by its hash under the content salt; equal neighbours merge.
//   seasonAt  — the local month (`tzOffsetMin`, minutes east of UTC) → season by content.
//   holidayAt — fixed local spans from content (the new church calendar of the OCU/UGCC) and Easter by the Julian
//               paschalion converted to the Gregorian date.
//   storkAt   — 10-min slots, one flight per slot, wholly inside the slot's first `spanSec`.
//   dealOf    — one building of the land per local day (rendezvous pick: stable as content grows).
// Must not import `systems/visitors.ts` (plan M6-03 guard; M6-08 adds the visitor buff there, reading these).
// Calendar arithmetic is Howard Hinnant's days↔civil algorithm and Meeus's Julian Easter: their constants are the
// algorithms' own, not balance numbers. Times are milliseconds (epoch), like `now` everywhere in the core.
import { HOLIDAY_IDS, HOLIDAYS, type HolidayId, type MonthDayHour } from '../../content/holidays.ts';
import { landOf, type BuildingIdOf, type VillageId } from '../../content/lands.ts';
import {
  DEAL,
  SEASON_OF_MONTH,
  STORK,
  WEATHER,
  WEATHER_IDS,
  type Season,
  type WeatherId,
} from '../../content/meta-time.ts';
import { hash32, hashUnit, pickStable } from '../rng.ts';
import { dayAt } from './quests.ts';

const MS_PER_SEC = 1000;
const MS_PER_MIN = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

// ---- Calendar (proleptic Gregorian, days since 1970-01-01) ----

/** A local calendar date: month 1–12, day 1–31. */
export interface CivilDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Days since 1970-01-01 of a Gregorian date (Hinnant, `days_from_civil`). */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The Gregorian date of a day since 1970-01-01 (Hinnant, `civil_from_days`). */
function civilFromDays(days: number): CivilDate {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

/** Local ms since the epoch: `t` shifted into the zone (a local day starts at a multiple of a day). */
const localMs = (t: number, tzOffsetMin: number): number => t + tzOffsetMin * MS_PER_MIN;

/** The local date of `t` in the zone. */
export function localDate(t: number, tzOffsetMin: number): CivilDate {
  return civilFromDays(Math.floor(localMs(t, tzOffsetMin) / MS_PER_DAY));
}

// ---- Season ----

/** The season of `t` by its local month (only the look reads it, SPEC §6.3). */
export function seasonAt(t: number, tzOffsetMin: number): Season {
  const season = SEASON_OF_MONTH[localDate(t, tzOffsetMin).month - 1];
  if (!season) throw new Error('season: a month outside 1–12');
  return season;
}

// ---- Holidays ----

/**
 * Easter Sunday by the Julian paschalion (Meeus, Julian computus) as a Gregorian month/day. The Julian → Gregorian
 * gap is ⌊Y/100⌋ − ⌊Y/400⌋ − 2 days (13 in 1900–2099, 14 in 2100–2199), valid for any Easter (always after February).
 * Verified (meta-time.test.ts) against independent dates for 2010, 2016, 2025–2030 and 2100, and as a Sunday in
 * the Julian 22 March – 25 April window for every year 1900–2199.
 */
export function orthodoxEaster(year: number): { readonly month: number; readonly day: number } {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const julianMonth = Math.floor((d + e + 114) / 31);
  const julianDay = ((d + e + 114) % 31) + 1;
  const gap = Math.floor(year / 100) - Math.floor(year / 400) - 2;
  const g = civilFromDays(daysFromCivil(year, julianMonth, julianDay) + gap);
  return { month: g.month, day: g.day };
}

/** Local ms of a moment of `year`. */
const momentMs = (year: number, m: MonthDayHour): number =>
  daysFromCivil(year, m.month, m.day) * MS_PER_DAY + m.hour * MS_PER_HOUR;

const before = (a: MonthDayHour, b: MonthDayHour): boolean =>
  a.month !== b.month ? a.month < b.month : a.day !== b.day ? a.day < b.day : a.hour < b.hour;

/** Whether local ms `local` (in local year `year`) falls in the holiday `id`. */
function inHoliday(id: HolidayId, local: number, year: number): boolean {
  const dates = HOLIDAYS[id].dates;
  if (dates.kind === 'easter') {
    // Recomputed per call: ~20 integer ops, and callers sample holidays at day boundaries — no cache needed.
    const e = orthodoxEaster(year);
    const start = daysFromCivil(year, e.month, e.day) * MS_PER_DAY;
    return local >= start && local < start + dates.days * MS_PER_DAY;
  }
  const wraps = before(dates.to, dates.from);
  // A span that wraps over New Year may have begun last year.
  for (const y of wraps ? [year - 1, year] : [year]) {
    const start = momentMs(y, dates.from);
    const end = momentMs(wraps ? y + 1 : y, dates.to);
    if (local >= start && local < end) return true;
  }
  return false;
}

/** The holiday at `t` by the player's local date and hour, or null on an ordinary day. */
export function holidayAt(t: number, tzOffsetMin: number): HolidayId | null {
  const local = localMs(t, tzOffsetMin);
  const year = civilFromDays(Math.floor(local / MS_PER_DAY)).year;
  return HOLIDAY_IDS.find((id) => inHoliday(id, local, year)) ?? null;
}

/**
 * Every time in (from, to] a local day begins (the deal of the day changes) or the holiday changes, in order — the
 * `advance` breakpoints of the day's multipliers (M6-07). Holidays begin and end on whole local hours, so the scan
 * walks local hours: linear in `to − from`, like `weatherChanges` (callers pass a capped span).
 */
export function dayChanges(from: number, to: number, tzOffsetMin: number): number[] {
  const out: number[] = [];
  const shift = tzOffsetMin * MS_PER_MIN;
  let prev = holidayAt(from, tzOffsetMin);
  for (let b = (Math.floor((from + shift) / MS_PER_HOUR) + 1) * MS_PER_HOUR - shift; b <= to; b += MS_PER_HOUR) {
    const next = holidayAt(b, tzOffsetMin);
    if (next !== prev || (b + shift) % MS_PER_DAY === 0) out.push(b);
    prev = next;
  }
  return out;
}

// ---- Weather ----

const WEATHER_SLOT_MS = WEATHER.slotSec * MS_PER_SEC;
const WEATHER_TOTAL = WEATHER_IDS.reduce((s, id) => s + WEATHER.weights[id], 0);

/** The weather of slot `slot`: the content band whose cumulative weight covers the slot's hash. */
function slotWeather(seed: number, slot: number): WeatherId {
  let x = hashUnit(hash32(seed, WEATHER.salt), slot) * WEATHER_TOTAL;
  for (const id of WEATHER_IDS) {
    if (x < WEATHER.weights[id]) return id;
    x -= WEATHER.weights[id];
  }
  // Float rounding can leave x a hair above the last band: it belongs to the last state.
  return WEATHER_IDS[WEATHER_IDS.length - 1] ?? 'clear';
}

/** The weather at time `t`. */
export function weatherAt(seed: number, t: number): WeatherId {
  return slotWeather(seed, Math.floor(t / WEATHER_SLOT_MS));
}

/**
 * Every time in (from, to] the weather changes (equal neighbouring slots merged), in order. Its cost is linear in
 * `to − from` (one hash per slot): callers pass a capped span (an `advance` segment, an offline cap), never an open one.
 */
export function weatherChanges(seed: number, from: number, to: number): number[] {
  const out: number[] = [];
  let slot = Math.floor(from / WEATHER_SLOT_MS) + 1;
  let prev = slotWeather(seed, slot - 1);
  for (let b = slot * WEATHER_SLOT_MS; b <= to; b += WEATHER_SLOT_MS, slot += 1) {
    const next = slotWeather(seed, slot);
    if (next !== prev) out.push(b);
    prev = next;
  }
  return out;
}

// ---- Stork ----

/** A stork's flight: its slot, from `start` (inclusive) to `end` (exclusive), ms. */
export interface StorkFlight {
  readonly slot: number;
  readonly start: number;
  readonly end: number;
}

const STORK_SLOT_MS = STORK.slotSec * MS_PER_SEC;

/** The stork slot time `t` falls in. */
export const storkSlot = (t: number): number => Math.floor(t / STORK_SLOT_MS);

/** The flight of slot `slot`: it starts on a whole second and ends within the slot's first `spanSec`. */
export function storkFlight(seed: number, slot: number): StorkFlight {
  const leeway = STORK.spanSec - STORK.flightSec;
  const offsetSec = Math.floor(hashUnit(hash32(seed, STORK.salt), slot) * (leeway + 1));
  const start = slot * STORK_SLOT_MS + offsetSec * MS_PER_SEC;
  return { slot, start, end: start + STORK.flightSec * MS_PER_SEC };
}

/** The stork in the air at `t`, or null between flights. */
export function storkAt(seed: number, t: number): StorkFlight | null {
  const f = storkFlight(seed, storkSlot(t));
  return t >= f.start && t < f.end ? f : null;
}

// ---- Deal of the day ----

/** The deal of local day `day` in `land`: one of the land's buildings, fixed for the day. */
export function dealOf<L extends VillageId>(seed: number, day: number, land: L): BuildingIdOf<L> {
  const ids: readonly BuildingIdOf<L>[] = landOf(land).buildingIds;
  const id = ids[pickStable(hash32(seed, DEAL.salt), day, ids.length)];
  if (id === undefined) throw new Error(`deal: land ${land} has no buildings`);
  return id;
}

/** The deal at time `t` in the zone: the deal of its local day. */
export function dealAt<L extends VillageId>(seed: number, t: number, tzOffsetMin: number, land: L): BuildingIdOf<L> {
  return dealOf(seed, dayAt(t, tzOffsetMin), land);
}
