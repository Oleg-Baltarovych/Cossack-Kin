// Daily and weekly quests — the picks (SPEC §3.10, §3.9; plan M8 §0, M8-04; ADR 022). Save v7 stores 3 dailies of a
// local day and 3 weeklies of a week (from Monday), each with the counter it began at (`base`); completion is derived
// like the chores (`stats[stat] − base ≥ n`). A new game, the v6 → v7 migration and the roll-over (`day-roll.ts`, in
// `advance`) take a fresh set; the claims are the lazy `daily-actions.ts`, the views `daily-selectors.ts` (M8-05).
//   pick: `hash32(hash32(hash32(seed, salt), period), k)` modulo the entries still offered, k = 0, 1, 2 — three
//         distinct entries among those whose `requires` is met (`needs`: the systems the game can do and its land's
//         mechanic) and whose counter still has room for `n` (`room`: tiers, culture ranks, hero levels left).
//         A reroll takes k = 3 + rerolls used that day, among the entries offered and not held.
//         FROZEN ONCE SHIPPED (a schedule a seed made must stay): pinned by the golden test (daily.test.ts).
import { NEWS_DRAW } from '../../content/meta-time.ts';
import { CALENDAR, DAILY, WEEKLY, type PoolNeed, type PoolQuestDef, type StatId } from '../../content/quests.ts';
import { hash32 } from '../rng.ts';
import type { DailyQuestsState, GameState, Stats, WeeklyQuestsState } from '../state.ts';
import { dayAt, dayStart } from './quests.ts';

/** Three of a kind: the save shape stores exactly `DAILY.count` = `WEEKLY.count` = 3 (content test). */
export type Triple<T> = readonly [T, T, T];

/** 1970-01-01, local day 0, was a Thursday (`Date#getUTCDay` numbering: Sunday 0). A calendar fact, not a number to tune. */
const EPOCH_WEEKDAY = 4;
const DAYS_PER_WEEK = 7;
const WEEK_SHIFT = (EPOCH_WEEKDAY - WEEKLY.weekStartsOn + DAYS_PER_WEEK) % DAYS_PER_WEEK;

/** The week of local day `day`: weeks start on `WEEKLY.weekStartsOn`; week 0 holds day 0. */
export function weekOfDay(day: number): number {
  return Math.floor((day + WEEK_SHIFT) / DAYS_PER_WEEK);
}

/** The first local day of `week` (its Monday). */
export function weekStartDay(week: number): number {
  return week * DAYS_PER_WEEK - WEEK_SHIFT;
}

/** The week of the instant `ms` in the zone `tzOffsetMin` (weeks from `WEEKLY.weekStartsOn`, SPEC §3.10). */
export function weekAt(ms: number, tzOffsetMin: number): number {
  return weekOfDay(dayAt(ms, tzOffsetMin));
}

/**
 * How far a finite counter can still grow in this game (plan M8-05 «є що лишилось»; `poolRoom`: tiers, culture ranks
 * and hero levels left). A counter not named has no end.
 */
export type PoolRoom = Partial<Record<StatId, number>>;

/** Whether `q` may be offered: its need is met and its counter can still grow by its `n`. */
export function offered(q: PoolQuestDef, needs: readonly PoolNeed[], room: PoolRoom): boolean {
  return (q.requires === undefined || needs.includes(q.requires)) && (room[q.goal.stat] ?? Infinity) >= q.goal.n;
}

/**
 * Three distinct entries of `pool` among those offered (`needs`, `room`), picked by `hash32` of the seed, `salt` and
 * `period`.
 */
export function pickPool<Id extends string>(
  pool: readonly PoolQuestDef<Id>[],
  salt: number,
  seed: number,
  period: number,
  needs: readonly PoolNeed[],
  room: PoolRoom = {},
): Triple<PoolQuestDef<Id>> {
  const left = pool.filter((q) => offered(q, needs, room));
  const h = hash32(hash32(seed, salt), period);
  const take = (k: number): PoolQuestDef<Id> => {
    const [q] = left.splice(hash32(h, k) % Math.max(1, left.length), 1);
    // Every land can draw a full set with no gate met (content test `daily-quests.test.ts`).
    if (q === undefined) throw new Error('quest pool: fewer than 3 offered');
    return q;
  };
  const a = take(0);
  const b = take(1);
  return [a, b, take(2)];
}

/** The ids of `picks` and the counters they begin at. */
export function begin<Id extends string>(
  picks: Triple<PoolQuestDef<Id>>,
  stats: Stats,
): { readonly ids: Triple<Id>; readonly base: Triple<number> } {
  const [a, b, c] = picks;
  return {
    ids: [a.id, b.id, c.id],
    base: [stats[a.goal.stat], stats[b.goal.stat], stats[c.goal.stat]],
  };
}

/** A fresh daily set of local `day` (nothing claimed, no reroll used). */
export function freshDaily(
  seed: number,
  stats: Stats,
  day: number,
  needs: readonly PoolNeed[],
  room?: PoolRoom,
): DailyQuestsState {
  return {
    day,
    ...begin(pickPool(DAILY.pool, DAILY.salt, seed, day, needs, room), stats),
    claimed: [false, false, false],
    bonus: false,
    rerolls: { ad: 0, pysanky: 0 },
  };
}

/** A fresh weekly set of `week` (nothing claimed, the chest shut). */
export function freshWeekly(
  seed: number,
  stats: Stats,
  week: number,
  needs: readonly PoolNeed[],
  room?: PoolRoom,
): WeeklyQuestsState {
  return {
    week,
    ...begin(pickPool(WEEKLY.pool, WEEKLY.salt, seed, week, needs, room), stats),
    claimed: [false, false, false],
    chest: false,
    doubled: false,
  };
}

/** The pool entry `id` (every stored id is in its pool: the save gate refuses an unknown one). */
export function poolDef<Id extends string>(pool: readonly PoolQuestDef<Id>[], id: Id): PoolQuestDef<Id> {
  const def = pool.find((q) => q.id === id);
  if (!def) throw new Error(`quest pool: no ${id}`);
  return def;
}

/** Whether the quest `id`, begun at counter `base`, has reached its goal. */
export function poolDone<Id extends string>(
  pool: readonly PoolQuestDef<Id>[],
  id: Id,
  base: number,
  stats: Stats,
): boolean {
  const goal = poolDef(pool, id).goal;
  return stats[goal.stat] - base >= goal.n;
}

/**
 * Today (the daily set's day: `advance` rolls it over on the first tick of a day, the lazy actions and views first
 * roll it once more) and whether the calendar is open on it — from the game's `CALENDAR.opensOnGameDay` (Q11).
 */
export function calendarDay(s: Pick<GameState, 'time' | 'settings' | 'quests'>): readonly [day: number, open: boolean] {
  const day = s.quests.daily.day;
  return [day, day - dayAt(s.time.created, s.settings.tzOffsetMin) + 1 >= CALENDAR.opensOnGameDay];
}

/**
 * The local day the waiting news opened, or will open (M6-09, Q5): the day after the last answer, not before the
 * game's `NEWS_DRAW.opensOnGameDay`. Fixed while the news waits (the first one: unless the time zone changes).
 */
export const newsOpens = (s: GameState): number =>
  Math.max(s.news.day + 1, dayAt(s.time.created, s.settings.tzOffsetMin) + NEWS_DRAW.opensOnGameDay - 1);

/** A news waits for its answer (the «Ще» dot, once M6-15 brings its window). */
export const newsWaiting = (s: GameState): boolean => s.quests.daily.day >= newsOpens(s);

const PLACES = [0, 1, 2] as const;

/** A finished quest not claimed, or (all three claimed) the all-three reward / chest not taken. */
function setReady<Id extends string>(
  set: { readonly ids: Triple<Id>; readonly base: Triple<number>; readonly claimed: Triple<boolean> },
  pool: readonly PoolQuestDef<Id>[],
  taken: boolean,
  stats: Stats,
): boolean {
  return set.claimed.every(Boolean)
    ? !taken
    : PLACES.some((i) => !set.claimed[i] && poolDone(pool, set.ids[i], set.base[i], stats));
}

/** The calendar open and not taken today (the «Календар» entry's dot). */
export function calendarClaimable(s: GameState): boolean {
  const [day, open] = calendarDay(s);
  return open && s.daily.claimedDay < day;
}

/**
 * «Щоденна нагорода чекає» (SPEC §3.9): the start of the first local day after today with a calendar step to take —
 * the day the calendar opens, or tomorrow (a step stands until taken, so every day after has one). The timer of the
 * notification source `ui/dailyAlert.ts` (off until M6). The calendar cycles for good, so there is always a next step.
 */
export function calendarAlerts(s: GameState): readonly { readonly at: number }[] {
  const tz = s.settings.tzOffsetMin;
  const opens = dayAt(s.time.created, tz) + CALENDAR.opensOnGameDay - 1;
  return [{ at: dayStart(Math.max(s.quests.daily.day + 1, opens), tz) }];
}

/** A finished daily or weekly quest not claimed, or the all-three reward / the chest ready (the «Завдання» entry's dot). */
export function setsClaimable(s: GameState): boolean {
  const { daily: d, weekly: w } = s.quests;
  return setReady(d, DAILY.pool, d.bonus, s.stats) || setReady(w, WEEKLY.pool, w.chest, s.stats);
}

/**
 * Something on the calendar or among the daily/weekly quests to take now (the «Ще» dot, `tabMarks.more`). Reads the
 * sets as the last tick left them (a new day's roll-over comes with the next tick).
 */
export const periodsClaimable = (s: GameState): boolean => calendarClaimable(s) || setsClaimable(s);
