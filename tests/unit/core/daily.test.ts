// The calendar and the daily/weekly quests (plan M8-05; SPEC §3.9, §3.10; ADR 022). The day and the week come from the
// monotone `maxSeen` in the player's zone and never go back (a clock set back or a zone moved west gives nothing); the
// picks roll over in `advance`/`applyOffline` (the same state whatever the step), each counted from the counter at the
// day's (week's) start; the claims are the lazy `applyDaily` group; pysanky are spent through one path that counts
// `pysankySpent`. Every state a step leaves passes the save gate.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FARM, SICH } from '../../../src/content/economy.ts';
import { landOf } from '../../../src/content/lands.ts';
import { CALENDAR, PYSANKY_MAX, SINKS } from '../../../src/content/monetization.ts';
import { DAILY, WEEKLY, type PoolQuestDef } from '../../../src/content/quests.ts';
import type { Reward } from '../../../src/content/rewards.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { applyAction, type DailyAction } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { calendarView, dailyView, weeklyView } from '../../../src/core/daily-selectors.ts';
import { applyOffline, tick } from '../../../src/core/offline.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { createInitialState, type GameState, type Stats } from '../../../src/core/state.ts';
import { tabMarks } from '../../../src/core/tab-selectors.ts';
import {
  calendarAlerts,
  calendarClaimable,
  periodsClaimable,
  pickPool,
  setsClaimable,
  weekAt,
  weekOfDay,
} from '../../../src/core/systems/daily.ts';
import { applyDaily, poolReplacement } from '../../../src/core/systems/daily-actions.ts';
import { poolNeeds, poolRoom } from '../../../src/core/systems/day-roll.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';
import { bloomed, moved } from './prestige-states.ts';

/**
 * The golden schedule's hash (re-recorded deliberately in M8-05 review: the wind need waits for the windmill at the
 * storm goal's level).
 */
const SCHEDULE_HASH = 'dae89235f9647bcf';

/** 2025-11-17 17:20 UTC — a Monday. */
const T0 = 1_763_400_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const SEEDS = [1, 2, 3];

const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v)) as unknown;
const gate = (s: GameState): string => {
  const r = validateState(json(s));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};

/** Runs a daily action and checks the state it leaves against the save gate. */
function run(s: GameState, action: DailyAction, now: number): ReturnType<typeof applyDaily> {
  const r = applyDaily(s, action, now);
  expect(gate(r.state), action.type).toBe('ok');
  return r;
}
const rejected = (r: ReturnType<typeof applyDaily>): string | null => {
  const e = r.events.find((x) => x.type === 'ActionRejected');
  return e?.type === 'ActionRejected' ? e.reason : null;
};

const defOf = <Id extends string>(pool: readonly PoolQuestDef<Id>[], id: Id): PoolQuestDef<Id> => {
  const d = pool.find((q) => q.id === id);
  if (!d) throw new Error(id);
  return d;
};

/** `stats` with the daily (or weekly) quest `i` finished: its counter `n` past its base. */
function finish(s: GameState, kind: 'daily' | 'weekly', i: 0 | 1 | 2): GameState {
  const { daily, weekly } = s.quests;
  const goal = kind === 'daily' ? defOf(DAILY.pool, daily.ids[i]).goal : defOf(WEEKLY.pool, weekly.ids[i]).goal;
  const base = kind === 'daily' ? daily.base[i] : weekly.base[i];
  const stats: Stats = { ...s.stats, [goal.stat]: Math.max(s.stats[goal.stat], base + goal.n) };
  return { ...s, stats };
}
const PLACES = [0, 1, 2] as const;
const finishAll = (s: GameState, kind: 'daily' | 'weekly'): GameState => PLACES.reduce((x, i) => finish(x, kind, i), s);

/** The pysanky a reward list pays. */
const pysankyOf = (rewards: readonly Reward[]): number =>
  rewards.reduce((n, r) => n + (r.kind === 'pysanky' ? r.n : 0), 0);

/** `s` advanced to `at`. */
const at = (s: GameState, t: number): GameState => advance(s, t).state;

describe('dayAt / weekAt: weeks from Monday in the player zone', () => {
  it('Monday 00:00 local starts a week; Sunday 23:59 belongs to the one before', () => {
    const monday = Math.floor(T0 / DAY) * DAY; // T0 is a Monday (UTC)
    expect(weekAt(monday, 0)).toBe(weekAt(monday - 1, 0) + 1);
    expect(weekAt(monday + 7 * DAY - 1, 0)).toBe(weekAt(monday, 0));
    // Kyiv (+120): local Monday starts 2 h earlier in UTC.
    expect(weekAt(monday - 2 * HOUR, 120)).toBe(weekAt(monday, 0));
    expect(weekAt(monday, 0)).toBe(weekOfDay(dayAt(monday, 0)));
  });
});

describe('golden schedule: 60 days × 3 seeds (the picks are frozen once shipped)', () => {
  it('a fresh land-1 game, a bloomed land-1 game and a land-2 game, advanced a day at a time', () => {
    const lines: string[] = [];
    for (const seed of SEEDS)
      for (const [name, s0] of [
        ['fresh', createInitialState({ seed, now: T0 })],
        ['bloomed', bloomed(seed)],
        ['land2', moved(seed)],
      ] as const) {
        let s = s0;
        for (let d = 0; d < 60; d++) {
          s = at(s, s0.time.lastSeen + d * DAY + MIN);
          const { daily, weekly } = s.quests;
          lines.push(
            `${name} s${String(seed)} d${String(daily.day)} ${daily.ids.join(',')} w${String(weekly.week)} ${weekly.ids.join(',')}`,
          );
          expect(daily.day).toBe(dayAt(s.time.maxSeen, s.settings.tzOffsetMin));
          expect(weekly.week).toBe(weekOfDay(daily.day));
          expect(new Set(daily.ids).size).toBe(3);
          expect(new Set(weekly.ids).size).toBe(3);
        }
        expect(gate(s)).toBe('ok');
      }
    // Pinned (never `vitest -u` it in a refactor — rules/testing.md): a changed hash reshuffles every saved schedule.
    const schedule = lines.join('\n');
    expect(schedule).toMatchSnapshot();
    expect(createHash('sha256').update(schedule).digest('hex').slice(0, 16)).toBe(SCHEDULE_HASH);
  });

  it('a land of the wind never offers the nets; land 2 never the storms; no army — no raids; a low windmill — no storms', () => {
    for (const seed of SEEDS) {
      let fresh = createInitialState({ seed, now: T0 });
      let luh = moved(seed);
      const week0 = luh.quests.weekly.week;
      for (let d = 0; d < 60; d++) {
        fresh = at(fresh, T0 + d * DAY + MIN);
        luh = at(luh, luh.time.lastSeen + DAY);
        for (const id of [...fresh.quests.daily.ids, ...fresh.quests.weekly.ids]) {
          // A fresh game: no army, culture or heroes, and the windmill below the storm goal (storms do not count).
          expect(id).not.toMatch(/nets|hauls|raid|culture|hero|storms/);
        }
        // The week of the move keeps its set (carried); every later one is land 2's own.
        if (luh.quests.weekly.week > week0) expect(luh.quests.weekly.ids).not.toContain('weekly.storms5');
      }
    }
  });
});

describe('the finite gate («є що лишилось»): a goal is offered only while its counter can still grow by n', () => {
  /** Every building of land 1 and every Sich building at its top level: no tier left to reach. */
  function maxed(seed: number): GameState {
    const s = bloomed(seed);
    const levels = Object.fromEntries(landOf('khortytsia').buildingIds.map((id) => [id, FARM.levelMax]));
    const sichLevels = Object.fromEntries(SICH_BUILDING_IDS.map((id) => [id, SICH.levelMax]));
    return { ...s, village: { ...s.village, levels, sichLevels } as GameState['village'] };
  }

  it('poolRoom counts the tiers, culture ranks and hero levels still to take', () => {
    expect(poolRoom(maxed(1)).tiersReached).toBe(0);
    expect(poolRoom(bloomed(1)).tiersReached).toBeGreaterThan(20);
    const fresh = createInitialState({ seed: 1, now: T0 });
    expect(poolRoom(fresh)).toMatchObject({ cultureRanks: 0, heroLevels: 0 });
    // One rank learned of an open node: one fewer left.
    const b = bloomed(1);
    const learned = { ...b, culture: { ...b.culture, 'music.dumy': (b.culture['music.dumy'] ?? 0) + 1 } };
    expect(poolRoom(learned).cultureRanks).toBe((poolRoom(b).cultureRanks ?? 0) - 1);
  });

  it('a culture goal of n ranks is never offered with fewer than n left', () => {
    for (let period = 0; period < 200; period++) {
      const picks = pickPool(WEEKLY.pool, WEEKLY.salt, 2, period, ['wind', 'culture'], { cultureRanks: 4 });
      expect(picks.map((q) => q.id)).not.toContain('weekly.culture5');
    }
  });

  it('pickPool leaves out an entry whose counter has less room than its n', () => {
    for (let period = 0; period < 200; period++) {
      const picks = pickPool(WEEKLY.pool, WEEKLY.salt, 1, period, ['wind'], { tiersReached: 19 });
      expect(picks.map((q) => q.id)).not.toContain('weekly.tiers20');
    }
    const offered = Array.from({ length: 200 }, (_, p) => pickPool(WEEKLY.pool, WEEKLY.salt, 1, p, ['wind'], {}));
    expect(offered.some((t) => t.some((q) => q.id === 'weekly.tiers20'))).toBe(true);
  });

  it('a land with every tier reached never offers «20 тірів» over 60 days', () => {
    for (const seed of SEEDS) {
      let s = maxed(seed);
      const week0 = s.quests.weekly.week;
      for (let d = 1; d <= 60; d++) {
        s = at(s, s.time.lastSeen + DAY);
        // The set the test state began with was picked before the buildings were raised.
        if (s.quests.weekly.week > week0) expect(s.quests.weekly.ids).not.toContain('weekly.tiers20');
      }
    }
  });
});

describe('calendarAlerts: «Щоденна нагорода чекає» (SPEC §3.9; the source M6 switches on, M8-16)', () => {
  /** The start of local day `d` in the zone `tz` (minutes east of UTC). */
  const startOf = (d: number, tz: number): number => d * DAY - tz * MIN;

  it('a new game: the start of the day the calendar opens (game day 2), in the player zone', () => {
    for (const tz of [0, 120, -300]) {
      const s0 = createInitialState({ seed: 1, now: T0 });
      const s = applyAction(s0, { type: 'setSettings', tzOffsetMin: tz }, T0).state;
      const day = dayAt(T0, tz);
      expect(calendarAlerts(s), `tz ${String(tz)}`).toEqual([{ at: startOf(day + CALENDAR.opensOnGameDay - 1, tz) }]);
    }
  });

  it('the calendar open: the start of tomorrow, whether today is taken or not (a step stands until taken)', () => {
    const open = at(createInitialState({ seed: 1, now: T0 }), T0 + DAY);
    const today = open.quests.daily.day;
    expect(calendarClaimable(open)).toBe(true);
    expect(calendarAlerts(open)).toEqual([{ at: startOf(today + 1, 0) }]);
    const taken = run(open, { type: 'claimCalendar' }, T0 + DAY).state;
    expect(calendarAlerts(taken)).toEqual([{ at: startOf(today + 1, 0) }]);
    expect(calendarAlerts(taken)[0]?.at).toBeGreaterThan(T0 + DAY);
  });
});

describe('the calendar (SPEC §3.9, Q11): 7 steps, a missed day never resets, from game day 2', () => {
  it('is shut on the first day of the game and opens on the second', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(rejected(run(s, { type: 'claimCalendar' }, T0 + MIN))).toBe('notToday');
    expect(calendarView(s).open).toBe(false);
    const next = at(s, T0 + DAY);
    expect(calendarView(next)).toMatchObject({ open: true, claimable: true, step: 0 });
    const r = run(next, { type: 'claimCalendar' }, T0 + DAY);
    expect(rejected(r)).toBeNull();
    expect(r.state.currencies.pysanky).toBe(CALENDAR.pysanky[0]);
    expect(r.state.stats.pysankyEarned).toBe(CALENDAR.pysanky[0]);
    expect(r.state.stats.calendarClaims).toBe(1);
    expect(r.events).toContainEqual({ type: 'CalendarClaimed', step: 0, pysanky: CALENDAR.pysanky[0] });
    expect(rejected(run(r.state, { type: 'claimCalendar' }, T0 + DAY + HOUR))).toBe('claimed');
  });

  it('a skipped day keeps the step; seven claims pay the whole cycle and start it again', () => {
    let s = createInitialState({ seed: 2, now: T0 });
    let t = T0;
    const paid: number[] = [];
    for (let k = 0; k < 8; k++) {
      t += (k % 3 === 0 ? 3 : 1) * DAY; // some days are skipped
      const r = run(s, { type: 'claimCalendar' }, t);
      expect(rejected(r)).toBeNull();
      paid.push(r.state.currencies.pysanky - s.currencies.pysanky);
      s = r.state;
    }
    expect(paid).toEqual([...CALENDAR.pysanky, CALENDAR.pysanky[0]]);
    expect(s.daily.step).toBe(1);
  });

  it('a clock set back or a zone moved west gives no new day', () => {
    const s0 = at(createInitialState({ seed: 3, now: T0 }), T0 + DAY);
    const claimed = run(s0, { type: 'claimCalendar' }, T0 + DAY).state;
    // Clock back a whole day: the action runs at lastSeen, the day stays.
    expect(rejected(run(claimed, { type: 'claimCalendar' }, T0 - DAY))).toBe('claimed');
    expect(applyOffline(claimed, T0 - DAY).state.quests).toEqual(claimed.quests);
    // The zone 12 h west, then 14 h east: still the same day for the calendar.
    const west = applyAction(claimed, { type: 'setSettings', tzOffsetMin: -720 }, T0 + DAY).state;
    expect(rejected(run(west, { type: 'claimCalendar' }, T0 + DAY))).toBe('claimed');
    expect(west.quests.daily).toEqual(claimed.quests.daily);
    const back = applyAction(west, { type: 'setSettings', tzOffsetMin: 0 }, T0 + DAY).state;
    expect(rejected(run(back, { type: 'claimCalendar' }, T0 + DAY))).toBe('claimed');
  });
});

describe('daily quests (SPEC §3.10): DAILY.reward each, DAILY.bonus for all three', () => {
  it('a claim needs the goal; it pays once; the bonus after all three, once', () => {
    const s = createInitialState({ seed: 4, now: T0 });
    expect(rejected(run(s, { type: 'claimDaily', i: 0 }, T0))).toBe('notDone');
    expect(rejected(run(s, { type: 'claimDaily', i: 3 }, T0))).toBe('range');
    const done = finishAll(s, 'daily');
    let x = done;
    for (const i of PLACES) {
      expect(rejected(run(x, { type: 'claimDailyBonus' }, T0))).toBe('notDone');
      const r = run(x, { type: 'claimDaily', i }, T0);
      expect(rejected(r)).toBeNull();
      expect(r.state.currencies.pysanky - x.currencies.pysanky).toBe(pysankyOf(DAILY.reward));
      // Pysanky only (owner 2026-12-13): the reward holds no glory or income.
      expect(rejected(run(r.state, { type: 'claimDaily', i }, T0))).toBe('claimed');
      x = r.state;
    }
    expect(x.stats.dailyClaims).toBe(3);
    const b = run(x, { type: 'claimDailyBonus' }, T0);
    expect(b.state.currencies.pysanky - x.currencies.pysanky).toBe(pysankyOf(DAILY.bonus));
    expect(rejected(run(b.state, { type: 'claimDailyBonus' }, T0))).toBe('claimed');
    expect(dailyView(b.state)).toMatchObject({ bonus: { claimed: true, claimable: false } });
  });

  it('the next day brings 3 new quests counted from then; yesterday’s claims and rerolls are gone', () => {
    const s = finishAll(createInitialState({ seed: 5, now: T0 }), 'daily');
    const claimed = run(s, { type: 'claimDaily', i: 0 }, T0).state;
    const next = at(claimed, T0 + DAY);
    expect(next.quests.daily.day).toBe(claimed.quests.daily.day + 1);
    expect(next.quests.daily.claimed).toEqual([false, false, false]);
    expect(next.quests.daily.bonus).toBe(false);
    expect(next.quests.daily.rerolls).toEqual({ ad: 0, pysanky: 0 });
    expect(dailyView(next).quests.every((q) => q.progress === 0)).toBe(true);
  });

  it('a reroll for pysanky: one spend path (held = earned − spent), a new quest, the cap, never a claimed one', () => {
    const price = SINKS.reroll.limit.price;
    const s0 = createInitialState({ seed: 6, now: T0 });
    expect(rejected(run(s0, { type: 'rerollDaily', i: 0, pay: 'pysanky' }, T0))).toBe('pysanky');
    const rich: GameState = {
      ...s0,
      currencies: { ...s0.currencies, pysanky: 3 * SINKS.reroll.limit.price },
      stats: { ...s0.stats, pysankyEarned: 3 * SINKS.reroll.limit.price },
    };
    let x = rich;
    for (let k = 0; k < SINKS.reroll.limit.perDay; k++) {
      const r = run(x, { type: 'rerollDaily', i: 1, pay: 'pysanky' }, T0);
      expect(rejected(r)).toBeNull();
      const ids = r.state.quests.daily.ids;
      expect(ids[1]).not.toBe(x.quests.daily.ids[1]);
      expect(new Set(ids).size).toBe(3);
      expect(r.state.currencies.pysanky).toBe(x.currencies.pysanky - price);
      expect(r.state.stats.pysankySpent).toBe(x.stats.pysankySpent + price);
      expect(r.state.currencies.pysanky).toBe(r.state.stats.pysankyEarned - r.state.stats.pysankySpent);
      x = r.state;
    }
    expect(rejected(run(x, { type: 'rerollDaily', i: 0, pay: 'pysanky' }, T0))).toBe('cap');
    const claimed = run(finish(rich, 'daily', 2), { type: 'claimDaily', i: 2 }, T0).state;
    expect(rejected(run(claimed, { type: 'rerollDaily', i: 2, pay: 'pysanky' }, T0))).toBe('claimed');
  });
});

describe('weekly quests (SPEC §3.10): ticked off one by one, the chest after all three', () => {
  it('a weekly claim pays nothing itself; the chest pays WEEKLY.chest (pysanky only), once', () => {
    const s = finishAll(createInitialState({ seed: 7, now: T0 }), 'weekly');
    let x = s;
    for (const i of PLACES) {
      expect(rejected(run(x, { type: 'claimWeeklyChest' }, T0))).toBe('notDone');
      const r = run(x, { type: 'claimWeekly', i }, T0);
      // Nothing of its own (a story beat the raised counters meet may pay — not the quest).
      expect(r.state.currencies.pysanky).toBe(x.currencies.pysanky);
      expect(r.events).toContainEqual({ type: 'WeeklyClaimed', i, id: x.quests.weekly.ids[i] });
      expect(rejected(run(r.state, { type: 'claimWeekly', i }, T0))).toBe('claimed');
      x = r.state;
    }
    expect(x.stats.weeklyClaims).toBe(3);
    const c = run(x, { type: 'claimWeeklyChest' }, T0);
    expect(c.state.currencies.pysanky - x.currencies.pysanky).toBe(pysankyOf(WEEKLY.chest));
    expect(rejected(run(c.state, { type: 'claimWeeklyChest' }, T0))).toBe('claimed');
    expect(weeklyView(c.state).chest).toMatchObject({ claimed: true, claimable: false });
    // Next Monday: a new week, the chest shut again.
    const monday = Math.floor(T0 / DAY) * DAY + 7 * DAY;
    const next = at(c.state, monday + MIN);
    expect(next.quests.weekly.week).toBe(c.state.quests.weekly.week + 1);
    expect(next.quests.weekly.chest).toBe(false);
  });

  it('a weekly unclaimed on Sunday cannot be claimed on Monday (the week is gone)', () => {
    const s = finish(createInitialState({ seed: 8, now: T0 }), 'weekly', 0);
    const monday = Math.floor(T0 / DAY) * DAY + 7 * DAY;
    expect(rejected(run(s, { type: 'claimWeekly', i: 0 }, monday + MIN))).toBe('notDone');
  });

  it('resettling mid-week keeps the picks, the bases and the claims', () => {
    for (const seed of SEEDS) {
      const s = finish(bloomed(seed), 'weekly', 0);
      const ticked = run(s, { type: 'claimWeekly', i: 0 }, s.time.lastSeen).state;
      const r = applyAny(ticked, { type: 'resettle' }, ticked.time.lastSeen);
      expect(r.state.village.id).toBe('velykyi-luh');
      expect(r.state.quests.weekly).toEqual(ticked.quests.weekly);
      expect(r.state.quests.daily).toEqual(ticked.quests.daily);
      expect(weeklyView(r.state).quests.map((q) => q.progress)).toEqual(
        weeklyView(ticked).quests.map((q) => q.progress),
      );
    }
  });
});

describe('time alone grants nothing: ticks = advance = applyOffline', () => {
  /** What the daily systems hold (income and the return report differ by design). */
  const view = (s: GameState): unknown => ({
    quests: { daily: s.quests.daily, weekly: s.quests.weekly },
    calendar: s.daily,
    pysanky: s.currencies.pysanky,
    earned: s.stats.pysankyEarned,
  });

  it('across Sunday → Monday midnight, also with storms after midnight (the week counts them from Monday)', () => {
    const monday = Math.floor(T0 / DAY) * DAY + 7 * DAY;
    let stormy = 0;
    for (let seed = 1; seed <= 12; seed++) {
      // A windy game (storms count) 2 h before midnight; 6 h (under the offline cap) to 04:00.
      const b = bloomed(seed);
      const s: GameState = { ...b, time: { ...b.time, lastSeen: monday - 2 * HOUR, maxSeen: monday - 2 * HOUR } };
      const end = monday + 4 * HOUR;
      let ticked = s;
      for (let t = s.time.lastSeen + 10_000; t <= end; t += 10_000) ticked = tick(ticked, t).state;
      const once = advance(s, end).state;
      const away = applyOffline(s, end).state;
      expect(view(ticked), `seed ${String(seed)}`).toEqual(view(once));
      expect(view(away), `seed ${String(seed)}`).toEqual(view(once));
      expect(once.quests.weekly.week).toBe(s.quests.weekly.week + 1);
      for (const st of [ticked, once, away]) expect(gate(st)).toBe('ok');
      if (once.stats.storms > s.stats.storms) stormy += 1;
    }
    expect(stormy).toBeGreaterThan(0); // not vacuous
  });

  it('the new week counts exactly the storms weathered since Monday 00:00', () => {
    let seen = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (let w = 1; w <= 8; w++) {
        const monday = Math.floor(T0 / DAY) * DAY + 7 * w * DAY;
        const b = bloomed(seed);
        const s: GameState = { ...b, time: { ...b.time, lastSeen: monday - 2 * HOUR, maxSeen: monday - 2 * HOUR } };
        const atMidnight = advance(s, monday).state;
        const later = advance(s, monday + 6 * HOUR).state;
        const k = later.quests.weekly.ids.indexOf('weekly.storms5');
        if (k < 0) continue;
        expect(later.quests.weekly.base[k]).toBe(atMidnight.stats.storms);
        if (later.stats.storms > atMidnight.stats.storms) seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(0); // not vacuous: storms after midnight with «Пережий 5 бур» picked
  });

  it('days pass with nothing claimed: no pysanky, the calendar where it was', () => {
    const s = createInitialState({ seed: 9, now: T0 });
    const later = advance(s, T0 + 30 * DAY).state;
    expect(later.currencies.pysanky).toBe(0);
    expect(later.daily).toEqual(s.daily);
  });
});

describe('tabMarks.more: the calendar or a daily/weekly to claim lights «Ще» (sheet down)', () => {
  it('lights on game day 2 for the calendar and goes out after the claim', () => {
    const s = at(createInitialState({ seed: 10, now: T0 }), T0 + DAY);
    expect(tabMarks(s, true).more).toBe(true);
    expect(tabMarks(s, false).more).toBe(false);
    const r = run(s, { type: 'claimCalendar' }, T0 + DAY);
    expect(tabMarks(r.state, true).more).toBe(false);
  });

  it('lights for a finished daily, the bonus, a finished weekly and the chest (periodsClaimable)', () => {
    const s = createInitialState({ seed: 11, now: T0 });
    expect(periodsClaimable(s)).toBe(false);
    expect(periodsClaimable(finish(s, 'daily', 1))).toBe(true);
    expect(periodsClaimable(finish(s, 'weekly', 2))).toBe(true);
    let x = finishAll(s, 'daily');
    for (const i of PLACES) x = run(x, { type: 'claimDaily', i }, T0).state;
    expect(periodsClaimable(x)).toBe(true); // the bonus waits
    x = run(x, { type: 'claimDailyBonus' }, T0).state;
    expect(periodsClaimable(x)).toBe(false);
    let w = finishAll(s, 'weekly');
    for (const i of PLACES) w = run(w, { type: 'claimWeekly', i }, T0).state;
    expect(periodsClaimable(w)).toBe(true); // the chest waits
    // The chest taken: only the dailies the weekly counters also finished are left (all of them claimed here).
    let after = run(w, { type: 'claimWeeklyChest' }, T0).state;
    for (const i of PLACES)
      if (dailyView(after).quests[i]?.done) after = run(after, { type: 'claimDaily', i }, T0).state;
    if (after.quests.daily.claimed.every(Boolean)) after = run(after, { type: 'claimDailyBonus' }, T0).state;
    expect(periodsClaimable(after)).toBe(false);
  });
});

describe('the «Ще» menu entries’ dots (M8-08): the calendar apart from the daily/weekly sets', () => {
  it('calendarClaimable only for the calendar, setsClaimable only for the sets; the tab dot is either', () => {
    const s = createInitialState({ seed: 13, now: T0 });
    const day2 = at(s, T0 + DAY);
    expect([calendarClaimable(day2), setsClaimable(day2), periodsClaimable(day2)]).toEqual([true, false, true]);
    const taken = run(day2, { type: 'claimCalendar' }, T0 + DAY).state;
    expect(calendarClaimable(taken)).toBe(false);
    const done = finish(taken, 'daily', 0);
    expect([calendarClaimable(done), setsClaimable(done), periodsClaimable(done)]).toEqual([false, true, true]);
    expect(calendarClaimable(s)).toBe(false); // day 1: the calendar is closed (Q11)
  });
});

describe('views (lazy): what the pages show', () => {
  it('calendarView: seven cells, today’s step, the next opening day', () => {
    const s = createInitialState({ seed: 12, now: T0 });
    const v = calendarView(s);
    expect(v.cells.map((c) => c.pysanky)).toEqual([...CALENDAR.pysanky]);
    expect(v).toMatchObject({ open: false, claimable: false, step: 0 });
    const r = run(at(s, T0 + DAY), { type: 'claimCalendar' }, T0 + DAY);
    expect(calendarView(r.state)).toMatchObject({ open: true, claimable: false, claimedToday: true, step: 1 });
    expect(calendarView(r.state).cells.map((c) => c.state)).toEqual([
      'claimed',
      'next',
      'later',
      'later',
      'later',
      'later',
      'later',
    ]);
  });

  it('dailyView / weeklyView: progress, target, rerolls left, and a stale day shown as the new one', () => {
    const s = finish(createInitialState({ seed: 13, now: T0 }), 'daily', 0);
    const v = dailyView(s);
    expect(v.quests[0]).toMatchObject({ done: true, claimed: false });
    expect(v.quests[0]?.progress).toBe(v.quests[0]?.target);
    expect(v.rerolls).toMatchObject({ pysankyLeft: SINKS.reroll.limit.perDay, price: SINKS.reroll.limit.price });
    // The zone moved east past midnight with no tick since: the view already shows the new day's quests.
    const east: GameState = { ...s, settings: { ...s.settings, tzOffsetMin: 14 * 60 } };
    const shown = dailyView(east);
    expect(shown.day).toBe(dayAt(s.time.maxSeen, 14 * 60));
    expect(shown.quests.every((q) => !q.claimed && q.progress === 0)).toBe(true);
    expect(weeklyView(s).quests).toHaveLength(WEEKLY.count);
  });
});

describe('review M8-05: needs, resettle refit, reroll refusals', () => {
  it('the wind need waits for the windmill at the storm goal (storms below it never count)', () => {
    const fresh = createInitialState({ seed: 1, now: T0 });
    expect(poolNeeds(fresh)).not.toContain('wind');
    const goal = landOf('khortytsia').bloomGoal;
    const b = bloomed(1);
    expect(poolNeeds(b)).toContain('wind');
    const low = { ...b, village: { ...b.village, levels: { ...b.village.levels, windmill: goal.windmillLevel - 1 } } };
    expect(poolNeeds(low as GameState)).not.toContain('wind');
  });

  it('a move replaces each unclaimed quest the new land cannot offer; claimed ones stay', () => {
    for (const seed of SEEDS) {
      const b = bloomed(seed);
      const weekly = {
        ...b.quests.weekly,
        ids: ['weekly.storms5', 'weekly.levels300', 'weekly.hire25'] as const,
        base: [b.stats.storms, b.stats.levelsBought, b.stats.hires] as const,
        claimed: [false, false, false] as const,
      };
      // «Пережий 5 бур» (unclaimed, land 1 only) and a claimed «300 рівнів».
      let s: GameState = { ...b, quests: { ...b.quests, weekly } };
      s = finish(s, 'weekly', 1);
      s = run(s, { type: 'claimWeekly', i: 1 }, s.time.lastSeen).state;
      const r = applyAny(s, { type: 'resettle' }, s.time.lastSeen);
      expect(r.state.village.id).toBe('velykyi-luh');
      const w = r.state.quests.weekly;
      expect(w.ids[0]).not.toBe('weekly.storms5');
      expect(new Set(w.ids).size).toBe(3);
      expect(w.base[0]).toBe(r.state.stats[defOf(WEEKLY.pool, w.ids[0]).goal.stat]);
      expect([w.ids[1], w.base[1], w.claimed[1]]).toEqual([s.quests.weekly.ids[1], s.quests.weekly.base[1], true]);
      expect([w.ids[2], w.base[2]]).toEqual([s.quests.weekly.ids[2], s.quests.weekly.base[2]]);
      expect(gate(r.state)).toBe('ok');
    }
  });

  it('a reroll refuses a quest already done (claim it instead)', () => {
    const s0 = createInitialState({ seed: 14, now: T0 });
    const rich: GameState = {
      ...s0,
      currencies: { ...s0.currencies, pysanky: SINKS.reroll.limit.price },
      stats: { ...s0.stats, pysankyEarned: SINKS.reroll.limit.price },
    };
    expect(rejected(run(finish(rich, 'daily', 0), { type: 'rerollDaily', i: 0, pay: 'pysanky' }, T0))).toBe('done');
  });

  it('poolReplacement: none when every offered entry is held', () => {
    const all = DAILY.pool.map((q) => q.id);
    expect(
      poolReplacement(DAILY.pool, DAILY.salt, 1, 0, all, 3, ['raids', 'culture', 'heroes', 'wind', 'nets'], {}),
    ).toBe(null);
    expect(poolReplacement(DAILY.pool, DAILY.salt, 1, 0, all.slice(0, 3), 3, [], {})).not.toBeNull();
    // So a reroll always finds one: more than three dailies need nothing.
    expect(DAILY.pool.filter((q) => q.requires === undefined).length).toBeGreaterThan(DAILY.count);
  });

  it('a claim reports the pysanky really credited (the held bound clamps)', () => {
    const s0 = finish(createInitialState({ seed: 15, now: T0 }), 'daily', 0);
    const full: GameState = {
      ...s0,
      currencies: { ...s0.currencies, pysanky: PYSANKY_MAX },
      stats: { ...s0.stats, pysankyEarned: PYSANKY_MAX },
    };
    const e = run(full, { type: 'claimDaily', i: 0 }, T0).events.find((x) => x.type === 'DailyClaimed');
    expect(e?.type === 'DailyClaimed' && e.granted.find((g) => g.currency === 'pysanky')?.amount).toBe(0);
  });

  it('an absence past the offline cap across midnight: the new day of maxSeen, bases from the counters kept', () => {
    const monday = Math.floor(T0 / DAY) * DAY + 7 * DAY;
    for (const seed of SEEDS) {
      const b = bloomed(seed);
      const s: GameState = { ...b, time: { ...b.time, lastSeen: monday - 4 * HOUR, maxSeen: monday - 4 * HOUR } };
      const r = applyOffline(s, monday + 20 * HOUR).state;
      expect(r.quests.daily.day).toBe(dayAt(monday + 20 * HOUR, 0));
      expect(r.quests.weekly.week).toBe(s.quests.weekly.week + 1);
      // The counted window ends before 20:00 Monday: storms past it never counted, none taken off the base.
      const k = r.quests.weekly.ids.indexOf('weekly.storms5');
      if (k >= 0) expect(r.quests.weekly.base[k]).toBeLessThanOrEqual(r.stats.storms);
      expect(gate(r)).toBe('ok');
    }
  });

  it('a zone moved east starts the week in the lazy path; the storms of the step after the boundary come off', () => {
    let seen = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (let w = 1; w <= 6; w++) {
        const monday = Math.floor(T0 / DAY) * DAY + 7 * w * DAY;
        const b = bloomed(seed);
        // Sunday 23:00 UTC; the zone becomes +120: local Monday began at 22:00 UTC, before this step.
        const sunday: GameState = { ...b, time: { ...b.time, lastSeen: monday - DAY, maxSeen: monday - DAY } };
        const s0 = advance(sunday, monday - HOUR).state;
        const s = applyAction(s0, { type: 'setSettings', tzOffsetMin: 120 }, monday - HOUR).state;
        expect(s.quests.weekly.week).toBe(s0.quests.weekly.week);
        const end = monday + 3 * HOUR;
        const r = applyDaily(s, { type: 'claimWeeklyChest' }, end);
        const k = r.state.quests.weekly.ids.indexOf('weekly.storms5');
        expect(r.state.quests.weekly.week).toBe(s.quests.weekly.week + 1);
        if (k < 0) continue;
        // The step integrated (Sunday 23:00, Monday 03:00]: all of it is in the new week.
        expect(r.state.quests.weekly.base[k]).toBe(s.stats.storms);
        if (r.state.stats.storms > s.stats.storms) seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
