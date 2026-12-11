// The calendar and the daily/weekly quest actions — a lazy action group (ADR 020; plan M8-05; SPEC §3.9, §3.10):
// `applyDaily` reduces them through the one action skeleton (`applyWith`). Nothing in the start chunk imports this
// module (import-guard test); the start holds only the roll-over (`day-roll.ts`) and the «Ще» dot (`periodsClaimable`).
// Each action first rolls the day/week once more at the action's time (a zone moved east with no tick since), then
// acts on today's set: a claim needs the goal reached (derived), pays once (`claimed`), the bonus / chest once after
// all three; the calendar one step a day from the game's 2nd day, a missed day never resets it; a reroll for pysanky
// (`SINKS.reroll`) spends through `spendPysanky` and draws by `hash32` (daily.ts) among the entries offered now.
import { CALENDAR, SINKS } from '../../content/monetization.ts';
import { DAILY, WEEKLY, type DailyQuestId, type PoolQuestDef } from '../../content/quests.ts';
import type { Reward } from '../../content/rewards.ts';
import { applyWith, type ActionResult, type DailyAction } from '../actions.ts';
import type { RejectReason } from '../events.ts';
import { hash32 } from '../rng.ts';
import type { GameState } from '../state.ts';
import { calendarDay, offered, poolDone, type Triple } from './daily.ts';
import { poolNeeds, poolRoom, rollPeriods } from './day-roll.ts';
import { earnPysanky, grantReward, type Granted } from './reward.ts';
import { spendPysanky } from './spend.ts';

type Place = 0 | 1 | 2;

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
        return rerollDaily(s, action.i);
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

/** Credits every reward of `rewards` in turn. */
function grantAll(state: GameState, rewards: readonly Reward[]): { state: GameState; granted: Granted[] } {
  let s = state;
  const granted: Granted[] = [];
  for (const r of rewards) {
    const g = grantReward(s, r);
    s = g.state;
    granted.push(g.granted);
  }
  return { state: s, granted };
}

function claimCalendar(s: GameState): ActionResult | RejectReason {
  const [day, open] = calendarDay(s);
  if (!open) return 'notToday';
  if (s.daily.claimedDay >= day) return 'claimed';
  const step = s.daily.step;
  const earned = earnPysanky(s, CALENDAR.pysanky[step] ?? 0);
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

function claimWeeklyChest(s: GameState): ActionResult | RejectReason {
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
 * The entry that replaces daily `i`: `hash32(h, 3 + rerolls used today)` among the entries offered now (`poolNeeds`,
 * `poolRoom`) and not in the set; null when none is left.
 */
export function rerollPick(s: GameState): PoolQuestDef<DailyQuestId> | null {
  const d = s.quests.daily;
  const needs = poolNeeds(s);
  const room = poolRoom(s);
  const left = DAILY.pool.filter((q) => offered(q, needs, room) && !d.ids.includes(q.id));
  const k = DAILY.count + d.rerolls.ad + d.rerolls.pysanky;
  return left[hash32(hash32(hash32(s.seed, DAILY.salt), d.day), k) % Math.max(1, left.length)] ?? null;
}

function rerollDaily(s: GameState, i: number): ActionResult | RejectReason {
  const p = place(i);
  if (p === null) return 'range';
  const d = s.quests.daily;
  if (d.claimed[p]) return 'claimed';
  const limit = SINKS.reroll.limit;
  if (d.rerolls.pysanky >= limit.perDay) return 'cap';
  const next = rerollPick(s);
  // The pool always holds more than three entries any game can do (content test).
  if (next === null) return 'range';
  const paid = spendPysanky(s, limit.price);
  if (paid === null) return 'pysanky';
  const daily = {
    ...d,
    ids: replaced(d.ids, p, next.id),
    base: replaced(d.base, p, paid.stats[next.goal.stat]),
    rerolls: { ...d.rerolls, pysanky: d.rerolls.pysanky + 1 },
  };
  return {
    state: { ...paid, quests: { ...paid.quests, daily } },
    events: [{ type: 'DailyRerolled', i: p, from: d.ids[p], to: next.id }],
  };
}
