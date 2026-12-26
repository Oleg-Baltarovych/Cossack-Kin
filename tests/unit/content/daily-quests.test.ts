// Daily and weekly quest pools (plan M8-03, SPEC §3.10, ADR 022): ids append-only, only `count` goals over monotone
// stats, `requires` gates the build can meet (a system, or the current land's mechanic), every land can draw a full
// day and a full week, rewards scale-free, titles in the lazy `daily` area table (uk + en).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { HOLIDAY_IDS } from '../../../src/content/holidays.ts';
import { LANDS } from '../../../src/content/lands.ts';
import { PACING } from '../../../src/content/pacing.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import {
  BUILD_SYSTEMS,
  DAILY,
  DAILY_QUEST_IDS,
  WEEKLY,
  WEEKLY_QUEST_IDS,
  type PoolQuestDef,
  type StatId,
} from '../../../src/content/quests.ts';
import type { Reward } from '../../../src/content/rewards.ts';
import { createInitialState, type Stats } from '../../../src/core/state.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

/** As shipped: a later build may only append (a stored pick names these ids — plan M8-03 AC). */
const SHIPPED_DAILY = [
  'daily.levels50',
  'daily.levels80',
  'daily.purchases20',
  'daily.purchases25',
  'daily.taps100',
  'daily.tapIncome120',
  'daily.hire5',
  'daily.raids2',
  'daily.raid2',
  'daily.culture2',
  'daily.hero1',
  'daily.nets3',
  'daily.hauls3',
];
const SHIPPED_WEEKLY = [
  'weekly.levels300',
  'weekly.purchases100',
  'weekly.tiers20',
  'weekly.taps1000',
  'weekly.hire25',
  'weekly.raids10',
  'weekly.culture5',
  'weekly.heroes3',
  'weekly.storms5',
  'weekly.hauls20',
];

/** Which gate a stat needs: a raid counter only with raids, a nets counter only in a land of nets, … (plan M8-03). */
const STAT_NEEDS: Readonly<Record<string, string | undefined>> = {
  raidsSent: 'raids',
  raidsDone: 'raids',
  cultureRanks: 'culture',
  heroLevels: 'heroes',
  netsSet: 'nets',
  netsHauled: 'nets',
  storms: 'wind',
  storks: 'storks',
};

const POOLS = [
  ['daily', DAILY, DAILY_QUEST_IDS, SHIPPED_DAILY, 12],
  ['weekly', WEEKLY, WEEKLY_QUEST_IDS, SHIPPED_WEEKLY, 8],
] as const;

const mechanics = LANDS.map((l) => l.mechanic.kind);
const scaleFree = (r: Reward): boolean =>
  r.kind === 'pysanky' ? Number.isInteger(r.n) && r.n > 0 : Number.isFinite(r.minutes) && r.minutes > 0;
const area = AREA_TABLES['daily'];

describe.each(POOLS)('%s quest pool (M8-03)', (kind, config, ids, shipped, min) => {
  const pool: readonly PoolQuestDef[] = config.pool;

  it(`has at least ${String(min)} quests, ids unique and in the order of their id list; shipped ids only appended to`, () => {
    expect(pool.length).toBeGreaterThanOrEqual(min);
    expect(pool.map((q) => q.id)).toEqual([...ids]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, shipped.length)).toEqual(shipped);
    for (const id of ids) expect(id.startsWith(`${kind}.`), id).toBe(true);
  });

  it('every goal.stat is a real field of the saved `Stats` (M8-04: the v7 counters joined `StatId`)', () => {
    expectTypeOf<StatId>().toExtend<keyof Stats>();
    const stats = Object.keys(createInitialState({ seed: 1, now: 1_000 }).stats);
    for (const q of pool) expect(stats, q.id).toContain(q.goal.stat);
  });

  it('every goal counts a monotone stat by a positive whole n', () => {
    for (const q of pool) {
      expect(q.goal.kind, q.id).toBe('count');
      expect(Number.isInteger(q.goal.n) && q.goal.n > 0, q.id).toBe(true);
    }
  });

  it("a gate is one the build can meet (a build system, some land's mechanic or a holiday); a gated stat carries its gate", () => {
    const holidays: readonly (string | undefined)[] = HOLIDAY_IDS;
    const meetable: readonly string[] = [...BUILD_SYSTEMS, ...mechanics, ...HOLIDAY_IDS];
    for (const q of pool) {
      if (q.requires !== undefined) expect(meetable, q.id).toContain(q.requires);
      // A holiday row (Easter, M6-07) counts a stat any day can grow: the holiday is its only gate.
      if (holidays.includes(q.requires)) expect(STAT_NEEDS[q.goal.stat], q.id).toBeUndefined();
      else expect(q.requires, q.id).toBe(STAT_NEEDS[q.goal.stat]);
    }
  });

  it.each(LANDS.map((l) => [l.id, l.mechanic.kind] as const))(
    'in %s, at least `count` quests need nothing that land lacks (no gate, or its own mechanic)',
    (_land, mechanic) => {
      const open = pool.filter((q) => q.requires === undefined || q.requires === mechanic);
      expect(open.length).toBeGreaterThanOrEqual(config.count);
    },
  );

  it('at least `count` quests need no gate at all (a new game in any land can draw a full set)', () => {
    expect(pool.filter((q) => q.requires === undefined).length).toBeGreaterThanOrEqual(config.count);
  });

  it('titles are `quest.<id>.title`, in the lazy daily table in uk and en, not in the start table', () => {
    for (const q of pool) {
      expect(q.titleKey).toBe(`quest.${q.id}.title`);
      expect(area?.uk, q.titleKey).toHaveProperty([q.titleKey]);
      expect(area?.en, q.titleKey).toHaveProperty([q.titleKey]);
      expect(MAIN_TABLES.uk, q.titleKey).not.toHaveProperty([q.titleKey]);
    }
  });
});

describe('daily goals fit a day of the free pace (M8-03 review, SPEC §2.3)', () => {
  const daily: readonly PoolQuestDef[] = DAILY.pool;

  it('a raid goal fits the free raid slots (the raid action gate is 2 × slots a session — Q6)', () => {
    for (const q of daily.filter((d) => d.requires === 'raids'))
      expect(q.goal.n, q.id).toBeLessThanOrEqual(RAIDS.slots);
  });

  it('a purchase goal fits the economy actions of a day at the most of the session corridor', () => {
    const perDay = PACING.sessionActions.max * PACING.sessionsPerDay;
    for (const q of daily.filter((d) => d.goal.stat === 'purchases'))
      expect(q.goal.n, q.id).toBeLessThanOrEqual(perDay);
  });
});

describe('daily and weekly rewards (M8-03, SPEC §3.10, plan Q17)', () => {
  it('three a day and three a week; daily and weekly ids never meet', () => {
    expect(DAILY.count).toBe(3);
    expect(WEEKLY.count).toBe(3);
    const daily: readonly string[] = DAILY_QUEST_IDS;
    expect(WEEKLY_QUEST_IDS.filter((id) => daily.includes(id))).toEqual([]);
  });

  it('each daily, the all-three bonus and the weekly chest pay pysanky only (owner 2026-12-13: glory or income pushed the free pace over the corridor, M8-09)', () => {
    for (const rewards of [DAILY.reward, DAILY.bonus, WEEKLY.chest]) {
      expect(rewards.length).toBeGreaterThan(0);
      expect(rewards.every(scaleFree)).toBe(true);
      const kinds: readonly string[] = rewards.map((r) => r.kind);
      expect(kinds.every((k) => k === 'pysanky')).toBe(true);
    }
  });

  it('the week starts on a weekday 0–6 (Monday = 1); the pick salts differ', () => {
    const day: number = WEEKLY.weekStartsOn;
    expect(Number.isInteger(day) && day >= 0 && day <= 6).toBe(true);
    expect(DAILY.salt).not.toBe(WEEKLY.salt);
  });
});
