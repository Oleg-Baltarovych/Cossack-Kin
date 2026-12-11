// Daily and weekly quests — the picks (SPEC §3.10, §3.9; plan M8 §0, M8-04; ADR 022). Save v7 stores 3 dailies of a
// local day and 3 weeklies of a week (from Monday), each with the counter it began at (`base`); completion is derived
// like the chores (`stats[stat] − base ≥ n`). M8-04 needs a fresh set for a new game and for the v6 → v7 migration;
// the claims, the day roll-over and the views come with M8-05, which builds on these picks.
//   pick: `hash32(hash32(hash32(seed, salt), period), k)` modulo the entries still offered, k = 0, 1, 2 — three
//         distinct entries among those whose `requires` is met (`needs`: the systems the game can do and its land's
//         mechanic). FROZEN ONCE SHIPPED (a schedule a seed made must stay): pinned by the M8-05 golden test.
import { DAILY, WEEKLY, type PoolNeed, type PoolQuestDef } from '../../content/quests.ts';
import { hash32 } from '../rng.ts';
import type { DailyQuestsState, Stats, WeeklyQuestsState } from '../state.ts';

/** Three of a kind: the save shape stores exactly `DAILY.count` = `WEEKLY.count` = 3 (content test). */
export type Triple<T> = readonly [T, T, T];

/** 1970-01-01, local day 0, was a Thursday (`Date#getUTCDay` numbering: Sunday 0). A calendar fact, not a number to tune. */
const EPOCH_WEEKDAY = 4;
const DAYS_PER_WEEK = 7;

/** The week of local day `day`: weeks start on `WEEKLY.weekStartsOn`; week 0 holds day 0. */
export function weekOfDay(day: number): number {
  const shift = (EPOCH_WEEKDAY - WEEKLY.weekStartsOn + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  return Math.floor((day + shift) / DAYS_PER_WEEK);
}

/** Three distinct entries of `pool` among those `needs` allow, picked by `hash32` of the seed, `salt` and `period`. */
export function pickPool<Id extends string>(
  pool: readonly PoolQuestDef<Id>[],
  salt: number,
  seed: number,
  period: number,
  needs: readonly PoolNeed[],
): Triple<PoolQuestDef<Id>> {
  const left = pool.filter((q) => q.requires === undefined || needs.includes(q.requires));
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
export function freshDaily(seed: number, stats: Stats, day: number, needs: readonly PoolNeed[]): DailyQuestsState {
  return {
    day,
    ...begin(pickPool(DAILY.pool, DAILY.salt, seed, day, needs), stats),
    claimed: [false, false, false],
    bonus: false,
    rerolls: { ad: 0, pysanky: 0 },
  };
}

/** A fresh weekly set of `week` (nothing claimed, the chest shut). */
export function freshWeekly(seed: number, stats: Stats, week: number, needs: readonly PoolNeed[]): WeeklyQuestsState {
  return {
    week,
    ...begin(pickPool(WEEKLY.pool, WEEKLY.salt, seed, week, needs), stats),
    claimed: [false, false, false],
    chest: false,
    doubled: false,
  };
}
