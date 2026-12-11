// What the «Календар» page and the daily/weekly sections of «Завдання» show (plan M8-05, M8-08; SPEC §3.9, §3.10) —
// lazy, like the actions (`systems/daily-actions.ts`): the start holds only the «Ще» dot. Each view reads the state
// as the next action would see it: a day/week begun with no tick since (a zone moved east) is shown as its fresh set.
import { CALENDAR, SINKS, ADS } from '../content/monetization.ts';
import { DAILY, WEEKLY, type DailyQuestId, type PoolQuestDef, type WeeklyQuestId } from '../content/quests.ts';
import type { Reward } from '../content/rewards.ts';
import type { GameState } from './state.ts';
import { calendarDay, poolDef, type Triple } from './systems/daily.ts';
import { rollPeriods } from './systems/day-roll.ts';

/** A calendar cell: taken this cycle, today's (or the next one to take), or later. */
export type CalendarCellState = 'claimed' | 'next' | 'later';

export interface CalendarView {
  /** From the game's 2nd day (Q11). */
  readonly open: boolean;
  /** Today's step can be taken now. */
  readonly claimable: boolean;
  readonly claimedToday: boolean;
  /** The next step to take, 0…6. */
  readonly step: number;
  readonly cells: readonly { readonly pysanky: number; readonly state: CalendarCellState }[];
}

export function calendarView(state: GameState): CalendarView {
  const s = now(state);
  const [day, open] = calendarDay(s);
  const claimedToday = s.daily.claimedDay >= day;
  const step = s.daily.step;
  return {
    open,
    claimable: open && !claimedToday,
    claimedToday,
    step,
    cells: CALENDAR.pysanky.map((pysanky, k) => ({
      pysanky,
      state: k < step ? 'claimed' : k === step ? 'next' : 'later',
    })),
  };
}

export interface PoolQuestView<Id extends string> {
  readonly id: Id;
  readonly titleKey: string;
  /** Grown since the quest began, capped at the target (a bar never overflows). */
  readonly progress: number;
  readonly target: number;
  readonly done: boolean;
  readonly claimed: boolean;
}

export interface DailyView {
  readonly day: number;
  readonly quests: readonly PoolQuestView<DailyQuestId>[];
  readonly reward: readonly Reward[];
  readonly bonus: { readonly rewards: readonly Reward[]; readonly claimable: boolean; readonly claimed: boolean };
  /** Rerolls left today: by ad (M8-06), for `price` pysanky each. */
  readonly rerolls: { readonly adLeft: number; readonly pysankyLeft: number; readonly price: number };
}

export function dailyView(state: GameState): DailyView {
  const s = now(state);
  const d = s.quests.daily;
  const quests = questsOf(DAILY.pool, d, s);
  const all = d.claimed.every(Boolean);
  return {
    day: d.day,
    quests,
    reward: DAILY.reward,
    bonus: { rewards: DAILY.bonus, claimable: all && !d.bonus, claimed: d.bonus },
    rerolls: {
      adLeft: Math.max(0, ADS.placements.dailyReroll.cap.n - d.rerolls.ad),
      pysankyLeft: Math.max(0, SINKS.reroll.limit.perDay - d.rerolls.pysanky),
      price: SINKS.reroll.limit.price,
    },
  };
}

export interface WeeklyView {
  readonly week: number;
  readonly quests: readonly PoolQuestView<WeeklyQuestId>[];
  readonly chest: {
    readonly rewards: readonly Reward[];
    readonly claimable: boolean;
    readonly claimed: boolean;
    readonly doubled: boolean;
  };
}

export function weeklyView(state: GameState): WeeklyView {
  const s = now(state);
  const w = s.quests.weekly;
  const all = w.claimed.every(Boolean);
  return {
    week: w.week,
    quests: questsOf(WEEKLY.pool, w, s),
    chest: { rewards: WEEKLY.chest, claimable: all && !w.chest, claimed: w.chest, doubled: w.doubled },
  };
}

/** The state as the next action sees it (the day/week rolled at the clock it holds). */
const now = (s: GameState): GameState => rollPeriods(s, s.time.lastSeen, s.time.lastSeen);

function questsOf<Id extends string>(
  pool: readonly PoolQuestDef<Id>[],
  set: { readonly ids: Triple<Id>; readonly base: Triple<number>; readonly claimed: Triple<boolean> },
  s: GameState,
): PoolQuestView<Id>[] {
  return ([0, 1, 2] as const).map((i) => {
    const def = poolDef(pool, set.ids[i]);
    const target = def.goal.n;
    const grown = s.stats[def.goal.stat] - set.base[i];
    return {
      id: def.id,
      titleKey: def.titleKey,
      progress: Math.min(grown, target),
      target,
      done: grown >= target,
      claimed: set.claimed[i],
    };
  });
}
