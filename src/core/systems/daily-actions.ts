// The calendar and the daily/weekly quest actions — a lazy action group (ADR 020; plan M8-05; SPEC §3.9, §3.10):
// `applyDaily` reduces them through the one action skeleton (`applyWith`). Nothing in the start chunk imports this
// module (import-guard test); the start holds only the roll-over (`day-roll.ts`) and the «Ще» dot (`periodsClaimable`).
// Each action first rolls the day/week once more at the action's time (a zone moved east with no tick since), then
// acts on today's set: a claim needs the goal reached (derived), pays once (`claimed`), the bonus / chest once after
// all three; the calendar one step a day from the game's 2nd day, a missed day never resets it; a reroll for pysanky
// (`SINKS.reroll`) spends through `spendPysanky` and draws by `hash32` (daily.ts) among the entries offered now.
import { ADS, CALENDAR, SINKS } from '../../content/monetization.ts';
import { DAILY, WEEKLY, type DailyQuestId, type PoolNeed, type PoolQuestDef } from '../../content/quests.ts';
import type { Reward } from '../../content/rewards.ts';
import { applyWith, type ActionResult, type DailyAction } from '../actions.ts';
import type { RejectReason } from '../events.ts';
import { hash32 } from '../rng.ts';
import type { GameState } from '../state.ts';
import { calendarDay, offered, poolDef, poolDone, type PoolRoom, type Triple } from './daily.ts';
import { poolNeeds, poolRoom, rollPeriods } from './day-roll.ts';
import { earnPysanky, grantReward, type Granted } from './reward.ts';
import { spendPysanky } from './spend.ts';

type Place = 0 | 1 | 2;
const PLACES = [0, 1, 2] as const;

/** Applies a calendar or daily/weekly quest action at `now` (through `applyWith`). */
export function applyDaily(state: GameState, action: DailyAction, now: number): ActionResult {
  return applyWith(state, now, action.type, (advanced, at) => {
    const s = rollPeriods(advanced, at, at);
    switch (action.type) {
      case 'claimCalendar':
        return claimCalendar(s);
      case 'claimDaily':
        return claimDaily(s, action.i);
      case 'claimDailyBonus':
        return claimDailyBonus(s);
      case 'claimWeekly':
        return claimWeekly(s, action.i);
      case 'claimWeeklyChest':
        return claimWeeklyChest(s);
      case 'rerollDaily':
        return rerollDaily(s, action.i, action.pay);
    }
  });
}

/** `i` as a place in a set of three, or null. */
const place = (i: number): Place | null => (i === 0 || i === 1 || i === 2 ? i : null);

const replaced = <T>(t: Triple<T>, i: Place, v: T): Triple<T> => [
  i === 0 ? v : t[0],
  i === 1 ? v : t[1],
  i === 2 ? v : t[2],
];

/** Credits every reward of `rewards` in turn; pysanky as really credited (`earnPysanky` stops at the gate's bounds). */
export function grantAll(state: GameState, rewards: readonly Reward[]): { state: GameState; granted: Granted[] } {
  let s = state;
  const granted: Granted[] = [];
  for (const r of rewards) {
    const g = grantReward(s, r);
    const held = g.state.currencies.pysanky - s.currencies.pysanky;
    granted.push(g.granted.currency === 'pysanky' ? { currency: 'pysanky', amount: held } : g.granted);
    s = g.state;
  }
  return { state: s, granted };
}

export function claimCalendar(s: GameState): ActionResult | RejectReason {
  const [day, open] = calendarDay(s);
  if (!open) return 'notToday';
  if (s.daily.claimedDay >= day) return 'claimed';
  const step = s.daily.step;
  const pysanky = CALENDAR.pysanky[step];
  // The save gate keeps `step` inside the cycle.
  if (pysanky === undefined) throw new Error(`calendar: no step ${String(step)}`);
  const earned = earnPysanky(s, pysanky);
  return {
    state: {
      ...earned,
      daily: { ...s.daily, step: (step + 1) % CALENDAR.pysanky.length, claimedDay: day },
      stats: { ...earned.stats, calendarClaims: earned.stats.calendarClaims + 1 },
    },
    events: [{ type: 'CalendarClaimed', step, pysanky: earned.currencies.pysanky - s.currencies.pysanky }],
  };
}

function claimDaily(s: GameState, i: number): ActionResult | RejectReason {
  const p = place(i);
  if (p === null) return 'range';
  const d = s.quests.daily;
  if (d.claimed[p]) return 'claimed';
  if (!poolDone(DAILY.pool, d.ids[p], d.base[p], s.stats)) return 'notDone';
  const g = grantAll(s, DAILY.reward);
  return {
    state: {
      ...g.state,
      quests: { ...g.state.quests, daily: { ...d, claimed: replaced(d.claimed, p, true) } },
      stats: { ...g.state.stats, dailyClaims: g.state.stats.dailyClaims + 1 },
    },
    events: [{ type: 'DailyClaimed', i: p, id: d.ids[p], granted: g.granted }],
  };
}

function claimDailyBonus(s: GameState): ActionResult | RejectReason {
  const d = s.quests.daily;
  if (d.bonus) return 'claimed';
  if (!d.claimed.every(Boolean)) return 'notDone';
  const g = grantAll(s, DAILY.bonus);
  return {
    state: { ...g.state, quests: { ...g.state.quests, daily: { ...d, bonus: true } } },
    events: [{ type: 'DailyBonusClaimed', granted: g.granted }],
  };
}

function claimWeekly(s: GameState, i: number): ActionResult | RejectReason {
  const p = place(i);
  if (p === null) return 'range';
  const w = s.quests.weekly;
  if (w.claimed[p]) return 'claimed';
  if (!poolDone(WEEKLY.pool, w.ids[p], w.base[p], s.stats)) return 'notDone';
  return {
    state: {
      ...s,
      quests: { ...s.quests, weekly: { ...w, claimed: replaced(w.claimed, p, true) } },
      stats: { ...s.stats, weeklyClaims: s.stats.weeklyClaims + 1 },
    },
    events: [{ type: 'WeeklyClaimed', i: p, id: w.ids[p] }],
  };
}

export function claimWeeklyChest(s: GameState): ActionResult | RejectReason {
  const w = s.quests.weekly;
  if (w.chest) return 'claimed';
  if (!w.claimed.every(Boolean)) return 'notDone';
  const g = grantAll(s, WEEKLY.chest);
  return {
    state: { ...g.state, quests: { ...g.state.quests, weekly: { ...w, chest: true } } },
    events: [{ type: 'WeeklyChestOpened', granted: g.granted }],
  };
}

/**
 * An entry to put in place of a held one: `hash32(hash32(hash32(seed, salt), period), k)` among the entries of `pool`
 * offered now (`needs`, `room`) and not `held`; null when none is left.
 */
export function poolReplacement<Id extends string>(
  pool: readonly PoolQuestDef<Id>[],
  salt: number,
  seed: number,
  period: number,
  held: readonly Id[],
  k: number,
  needs: readonly PoolNeed[],
  room: PoolRoom,
): PoolQuestDef<Id> | null {
  const left = pool.filter((q) => offered(q, needs, room) && !held.includes(q.id));
  return left[hash32(hash32(hash32(seed, salt), period), k) % Math.max(1, left.length)] ?? null;
}

/** The entry a reroll brings in today: `k` = 3 + the rerolls used today. */
export function rerollPick(s: GameState): PoolQuestDef<DailyQuestId> | null {
  const d = s.quests.daily;
  const k = DAILY.count + d.rerolls.ad + d.rerolls.pysanky;
  return poolReplacement(DAILY.pool, DAILY.salt, s.seed, d.day, d.ids, k, poolNeeds(s), poolRoom(s));
}

/**
 * After a move (review M8-05; called by `resettle`): each unclaimed daily/weekly the new land cannot offer (its
 * mechanic, a system, no room left — e.g. «Пережий 5 бур» in a land of nets) gives way to one it can, counted from the
 * counters now (`k` = 3 + its place, the same hash stream as the picks). Claimed quests and the rest stay as they were.
 */
export function refitPeriods(s: GameState): GameState {
  const needs = poolNeeds(s);
  const room = poolRoom(s);
  const refit = <Id extends string>(
    set: { readonly ids: Triple<Id>; readonly base: Triple<number>; readonly claimed: Triple<boolean> },
    pool: readonly PoolQuestDef<Id>[],
    salt: number,
    period: number,
  ): { ids: Triple<Id>; base: Triple<number> } => {
    let { ids, base } = set;
    for (const i of PLACES) {
      if (set.claimed[i] || offered(poolDef(pool, ids[i]), needs, room)) continue;
      const next = poolReplacement(pool, salt, s.seed, period, ids, DAILY.count + i, needs, room);
      if (next === null) continue;
      ids = replaced(ids, i, next.id);
      base = replaced(base, i, s.stats[next.goal.stat]);
    }
    return { ids, base };
  };
  const { daily, weekly } = s.quests;
  return {
    ...s,
    quests: {
      ...s.quests,
      daily: { ...daily, ...refit(daily, DAILY.pool, DAILY.salt, daily.day) },
      weekly: { ...weekly, ...refit(weekly, WEEKLY.pool, WEEKLY.salt, weekly.week) },
    },
  };
}

/**
 * Swaps daily quest `i` for `rerollPick`: paid with pysanky (`SINKS.reroll`, through `spendPysanky`) or by the ad
 * placement `dailyReroll` (M8-06: its own cap `rerolls.ad`, nothing spent; `applyAds` counts the ad).
 */
export function rerollDaily(s: GameState, i: number, pay: 'pysanky' | 'ad'): ActionResult | RejectReason {
  const p = place(i);
  if (p === null) return 'range';
  const d = s.quests.daily;
  if (d.claimed[p]) return 'claimed';
  // Done but not claimed: a reroll would throw the reward away.
  if (poolDone(DAILY.pool, d.ids[p], d.base[p], s.stats)) return 'done';
  const limit = SINKS.reroll.limit;
  if (d.rerolls[pay] >= (pay === 'ad' ? ADS.placements.dailyReroll.cap.n : limit.perDay)) return 'cap';
  const next = rerollPick(s);
  // Unreachable: the daily pool holds more than three entries that need nothing (test `poolReplacement`).
  if (next === null) throw new Error('daily reroll: no entry left');
  const paid = pay === 'ad' ? s : spendPysanky(s, limit.price);
  if (paid === null) return 'pysanky';
  const daily = {
    ...d,
    ids: replaced(d.ids, p, next.id),
    base: replaced(d.base, p, paid.stats[next.goal.stat]),
    rerolls: { ...d.rerolls, [pay]: d.rerolls[pay] + 1 },
  };
  return {
    state: { ...paid, quests: { ...paid.quests, daily } },
    events: [{ type: 'DailyRerolled', i: p, from: d.ids[p], to: next.id }],
  };
}
