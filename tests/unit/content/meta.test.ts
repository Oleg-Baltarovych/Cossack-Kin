// Meta content (plan M6-04; SPEC §2.6, §3.3, §3.9, §4.2, §4.3; ADR 026): achievements append-only with their
// strings, the MVP cap on their pysanky in lands 1–2, the stork's rewards, the weather's bonuses per land, the deal,
// the visitor buffs, the news rewards and the notification rules — and no meta reward from SPEC §4.2's «never» list.
import { describe, expect, it } from 'vitest';
import { HOLIDAY_IDS, HOLIDAYS } from '../../../src/content/holidays.ts';
import { LANDS } from '../../../src/content/lands.ts';
import {
  ACHIEVEMENTS,
  NEWS_REWARDS,
  STORK,
  VISITOR_BUFFS,
  type AchievementCounterKey,
  type AchievementDef,
  type AchievementNameKey,
} from '../../../src/content/meta.ts';
import { VILLAGER_DAY } from '../../../src/content/agents.ts';
import { FAIR_INCOME_MULT } from '../../../src/content/economy.ts';
import {
  DEAL,
  NOTIFY,
  NOTIFY_SOURCES,
  TEMPORARY_MAX,
  WEATHER,
  WEATHER_IDS,
  type WeatherEffects,
} from '../../../src/content/meta-time.ts';
import { ADS } from '../../../src/content/monetization.ts';
import { VISITOR_IDS, VISITOR_SCHEDULE } from '../../../src/content/visitors.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

/** As shipped: a save stores the claimed ids (M6-06) — a later build may only append. */
const SHIPPED_ACHIEVEMENTS = [
  'taps100',
  'taps1000',
  'taps10000',
  'purchases10',
  'purchases100',
  'purchases500',
  'levels50',
  'levels250',
  'levels1000',
  'tiers5',
  'tiers20',
  'tiers50',
  'hires10',
  'hires50',
  'hires200',
  'raids1',
  'raids10',
  'raids50',
  'raids150',
  'relics1',
  'relics3',
  'relics5',
  'culture1',
  'culture10',
  'culture30',
  'heroes1',
  'heroes3',
  'heroLevels5',
  'heroLevels20',
  'storms1',
  'storms10',
  'storms30',
  'hauls1',
  'hauls20',
  'hauls100',
  'resettle1',
  'resettle2',
  'regalia50',
  'regalia200',
  'legacy1',
  'legacy10',
  'calendar7',
  'calendar30',
  'daily10',
  'daily100',
  'storks1',
  'storks25',
  'storks100',
  'news1',
  'news30',
  'visitors1',
  'visitors25',
];

/** The v9 counters M6-06 adds to `stats`; once there, the stats check below covers them too. */
const V9_STATS = ['storks', 'newsAnswered', 'visitorBuffs'];
/** Facts of the state that never shrink: relics found (`relics.length`), heroes who came (`heroes` keys). */
const FACTS = ['relics', 'heroes'];

/**
 * SPEC §4.2 «Не продається ніколи», as what a meta reward could hand out: regalia, building levels, legacy ranks,
 * relics, raid success chance, land or mechanic access, a Bloom skip. Glory minutes are a play reward (news, as the
 * raids' loot), not a sale; a multiplier is allowed only for a while (a buff, a holiday, a weather) — checked apart.
 */
const FORBIDDEN = /regalia|level|legacy|relic|chance|land|mechanic|bloom|permanent/i;

/** Every `kind` string anywhere inside a value. */
function kinds(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(kinds);
  if (typeof value !== 'object' || value === null) return [];
  const own = (value as Record<string, unknown>)['kind'];
  return [...(typeof own === 'string' ? [own] : []), ...Object.values(value).flatMap(kinds)];
}

const meta = AREA_TABLES['meta'];
const guests = AREA_TABLES['guests'];
const list: readonly AchievementDef[] = ACHIEVEMENTS.list;
const whole = (n: number): boolean => Number.isInteger(n) && n > 0;

describe('achievements (Q8, Q10; SPEC §3.9)', () => {
  it('at least 50; ids unique and shipped ids only appended to', () => {
    expect(list.length).toBeGreaterThanOrEqual(50);
    const ids = list.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, SHIPPED_ACHIEVEMENTS.length)).toEqual(SHIPPED_ACHIEVEMENTS);
  });

  it('each counts a monotone stat of the save (or a v9 one, or a state fact) to a whole n, steps rising per counter', () => {
    const stats = Object.keys(createInitialState({ seed: 1, now: 1_000 }).stats);
    const last = new Map<string, number>();
    for (const a of list) {
      if (!V9_STATS.includes(a.counter) && !FACTS.includes(a.counter)) expect(stats, a.id).toContain(a.counter);
      expect(whole(a.n), a.id).toBe(true);
      expect(a.n, a.id).toBeGreaterThan(last.get(a.counter) ?? 0);
      last.set(a.counter, a.n);
      expect(whole(a.land), a.id).toBe(true);
    }
  });

  it('a reward is pysanky only, whole, within the content bounds; nothing else in a row', () => {
    for (const a of list) {
      expect(Object.keys(a).sort(), a.id).toEqual(['counter', 'id', 'land', 'n', 'pysanky']);
      expect(Number.isInteger(a.pysanky), a.id).toBe(true);
      expect(a.pysanky, a.id).toBeGreaterThanOrEqual(ACHIEVEMENTS.pysanky.min);
      expect(a.pysanky, a.id).toBeLessThanOrEqual(ACHIEVEMENTS.pysanky.max);
    }
  });

  it('Σ pysanky of the achievements within reach in lands 1–2 ≤ mvpCap (Q10: the first lever when free pysanky/day pass 25)', () => {
    const mvp = list.filter((a) => a.land <= 2).reduce((sum, a) => sum + a.pysanky, 0);
    expect(mvp).toBeGreaterThan(0);
    expect(mvp).toBeLessThanOrEqual(ACHIEVEMENTS.mvpCap);
  });

  it('names and counter lines are in the lazy meta table in uk and en, not in the start table', () => {
    const keys: readonly (AchievementNameKey | AchievementCounterKey)[] = [
      ...ACHIEVEMENTS.list.map((a): AchievementNameKey => `achievement.${a.id}.name`),
      ...[...new Set(ACHIEVEMENTS.list.map((a) => a.counter))].map(
        (c): AchievementCounterKey => `achievement.counter.${c}`,
      ),
    ];
    for (const k of keys) {
      expect(meta?.uk, k).toHaveProperty([k]);
      expect(meta?.en, k).toHaveProperty([k]);
      expect(MAIN_TABLES.uk, k).not.toHaveProperty([k]);
    }
  });
});

describe('the stork, the deal and the weather (Q3, Q4, Q7; SPEC §3.3, §2.6)', () => {
  it('a catch pays income or, now and then, 1 pysanka; the ad tops up an income catch to more, within a window', () => {
    expect(STORK.pysankaChance).toBeGreaterThan(0);
    expect(STORK.pysankaChance).toBeLessThan(1);
    expect(whole(STORK.incomeSec)).toBe(true);
    expect(STORK.adIncomeSec).toBeGreaterThan(STORK.incomeSec);
    expect(whole(STORK.adWindowSec)).toBe(true);
  });

  it('the deal of the day is a bonus', () => {
    expect(DEAL.mult).toBeGreaterThan(1);
  });

  it('every land has its weather bonuses: bonuses only, on its own buildings, food ones where it has them', () => {
    expect(Object.keys(WEATHER.effects).sort()).toEqual(LANDS.map((l) => l.id).sort());
    for (const land of LANDS) {
      const effects: WeatherEffects = WEATHER.effects[land.id];
      for (const w of Object.keys(effects)) expect(WEATHER_IDS, land.id).toContain(w);
      for (const e of WEATHER_IDS.flatMap((w) => effects[w] ?? [])) {
        expect(e.mult, land.id).toBeGreaterThan(1);
        const ids: readonly string[] = land.buildingIds;
        if (e.to === 'building') expect(ids, land.id).toContain(e.building);
        else
          expect(
            land.buildings.some((b) => b.kharchPerLevel !== undefined),
            land.id,
          ).toBe(true);
      }
    }
  });
});

describe('visitor buffs and news rewards (Q5, Q6; SPEC §2.6)', () => {
  it('every visitor has one buff: small, temporary; the line is in the lazy guests table (uk, en)', () => {
    expect(Object.keys(VISITOR_BUFFS.buffs).sort()).toEqual([...VISITOR_IDS].sort());
    expect(whole(VISITOR_BUFFS.durationSec)).toBe(true);
    for (const id of VISITOR_IDS) {
      const b = VISITOR_BUFFS.buffs[id];
      if (b.kind === 'glory' || b.kind === 'income') expect(b.mult, id).toBeGreaterThan(1);
      else if (b.kind === 'now') expect(b.reward.minutes, id).toBeGreaterThan(0);
      else {
        expect(b.cut, id).toBeGreaterThan(0);
        expect(b.cut, id).toBeLessThan(1);
      }
      expect(guests?.uk, id).toHaveProperty([`visitor.${id}.buff`]);
      expect(guests?.en, id).toHaveProperty([`visitor.${id}.buff`]);
    }
  });

  it("the visitors keep the villagers' hours (render and core read one day: review M6-08)", () => {
    expect(VISITOR_SCHEDULE.hours).toEqual({ from: VILLAGER_DAY.from, until: VILLAGER_DAY.until });
  });

  it("the fair day and every holiday multiplier alone stay within their TEMPORARY_MAX (the visitor clamp's room)", () => {
    expect(FAIR_INCOME_MULT).toBeLessThanOrEqual(TEMPORARY_MAX.income);
    for (const id of HOLIDAY_IDS) {
      const e = HOLIDAYS[id].effect;
      if (e.kind === 'gloryMult') expect(e.mult, id).toBeLessThanOrEqual(TEMPORARY_MAX.glory);
      else if (e.kind === 'pysankyMult') expect(e.mult, id).toBeLessThanOrEqual(TEMPORARY_MAX.pysanky);
    }
  });

  it('a news reward is minutes of income or glory, 1 pysanka, or a visitor buff that lasts (not an instant one)', () => {
    for (const [id, r] of Object.entries(NEWS_REWARDS)) {
      if (r.kind === 'buff') expect(VISITOR_BUFFS.buffs[r.visitor].kind, id).not.toBe('now');
      else if (r.kind === 'pysanky') expect(r.n, id).toBe(1);
      else expect(r.minutes, id).toBeGreaterThan(0);
    }
  });
});

describe('notifications (Q9; SPEC §3.9, ADR 027)', () => {
  it('quiet hours are local hours, a cap a day, every source ranked once', () => {
    for (const h of [NOTIFY.quietStart, NOTIFY.quietEnd]) expect(Number.isInteger(h) && h >= 0 && h <= 23).toBe(true);
    // The planner reads the quiet hours as one night across midnight.
    expect(NOTIFY.quietStart).toBeGreaterThan(NOTIFY.quietEnd);
    expect(NOTIFY.storeShare).toBeGreaterThan(0);
    expect(NOTIFY.storeShare).toBeLessThan(1);
    expect(whole(NOTIFY.perDay)).toBe(true);
    // A permutation of the sources: each ranked exactly once.
    expect([...NOTIFY.priority].sort()).toEqual([...NOTIFY_SOURCES].sort());
    expect(new Set(NOTIFY.priority).size).toBe(NOTIFY_SOURCES.length);
  });
});

describe('no meta reward from SPEC §4.2 «never» (AC 7)', () => {
  const rewards = {
    NEWS_REWARDS,
    buffs: VISITOR_BUFFS.buffs,
    holidays: HOLIDAY_IDS.map((h) => HOLIDAYS[h].effect),
    ads: [ADS.placements.stork.reward, ADS.placements.news.reward, ADS.placements.visitor.reward],
  };

  it('every reward kind of the stork, the news, the buffs, the holidays and their ads is allowed', () => {
    expect(kinds(rewards).filter((k) => FORBIDDEN.test(k))).toEqual([]);
  });

  it('a buff multiplier only for a while: a buff ends within a day (holiday spans: holidays.test.ts)', () => {
    expect(VISITOR_BUFFS.durationSec).toBeLessThan(24 * 3600);
  });

  it('the scan sees a forbidden kind (guard against a scan that finds nothing)', () => {
    expect(kinds({ a: [{ kind: 'relic' }] }).filter((k) => FORBIDDEN.test(k))).toEqual(['relic']);
    expect(kinds(rewards).length).toBeGreaterThan(Object.keys(NEWS_REWARDS).length);
  });
});
