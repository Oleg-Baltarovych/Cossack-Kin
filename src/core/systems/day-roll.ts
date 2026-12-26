// The day and the week of the daily/weekly quests roll over in time (plan M8-05; SPEC §3.9, §3.10; ADR 022) — the one
// part of them in the start chunk (`advance`, `applyOffline`); the claims and views are lazy (daily-actions.ts,
// daily-selectors.ts). The day is `max(stored, dayAt(maxSeen, zone))`, the week `max(stored, weekOf(day))`: `maxSeen`
// never goes back and a zone moved west never lowers a stored day, so a clock set back gives no new day.
// A new day (week) takes a fresh set (`freshDaily` / `freshWeekly`) among the entries the game can do now (`poolNeeds`,
// as the chores) and whose counter still has room (`poolRoom`: tiers, culture ranks, hero levels), each counted from the counter at the day's (week's)
// start: the counters move only by actions, except the storms (time) — the storms weathered in this step after the
// boundary are taken off the base, so a 0.1 s tick, one `advance` and `applyOffline` leave the same base.
import { FARM, SICH } from '../../content/economy.ts';
import { landOf } from '../../content/lands.ts';
import { CULTURE_NODES, maxRankByLand } from '../../content/culture.ts';
import { HEROES } from '../../content/heroes.ts';
import { BUILD_SYSTEMS, type PoolNeed, type SystemId } from '../../content/quests.ts';
import { SICH_BUILDINGS } from '../../content/sich.ts';
import { levelOf } from '../levels.ts';
import { cultureNodeOpen, heroLevel, sichUnlocked } from '../modifiers.ts';
import type { GameState, Stats } from '../state.ts';
import { learnableNode, levellableHero } from './culture.ts';
import { freshDaily, freshWeekly, weekOfDay, weekStartDay, type PoolRoom } from './daily.ts';
import { holidayAt } from './meta-time.ts';
import { dayAt } from './quests.ts';
import { raidReady } from './raids.ts';
import { isWindLand, stormsSurvivedDuring } from './village-mechanics/wind.ts';

const MS_PER_MIN = 60_000;
const MS_PER_DAY = 86_400_000;
const FARM_MILESTONES = FARM.milestones.map((m) => m.level);

/**
 * The systems a chore (or a pool quest) may need that this game can do now (plan M3-07 review): the build's, raids only
 * once the army can start the lowest tier, culture while a rank can be learned, heroes while one who came has a level
 * left (M4-08; glory aside — the player saves up) — there is no skip for a chore, so none is offered that the player
 * cannot begin.
 */
export function choreSystems(s: GameState): readonly SystemId[] {
  return BUILD_SYSTEMS.filter((x) => systemReady(s, x));
}

function systemReady(s: GameState, x: SystemId): boolean {
  switch (x) {
    case 'raids':
      return raidReady(s);
    case 'culture':
      return learnableNode(s) !== null;
    case 'heroes':
      return levellableHero(s) !== null;
    // The stork flies all day; a stork quest only once the player has met one (M6-08, SPEC §2.4 S2 — a game
    // without a catch picks its days as before).
    case 'storks':
      return s.stats.storks > 0;
  }
}

/**
 * What a pool quest may need that the game has now: its ready systems and its land's mechanic — the wind only once the
 * windmill stands at the storm goal's level (below it `stormsSurvivedDuring` counts no storm; review M8-05) — and the
 * holiday at `maxSeen` (M6-07: Easter's rows; a holiday no row needs moves no pick).
 */
export function poolNeeds(s: GameState): readonly PoolNeed[] {
  const land = landOf(s.village.id);
  const calm = isWindLand(land) && levelOf(s.village, land.mechanic.building) < land.bloomGoal.windmillLevel;
  // `maxSeen`: the clock the rolled day comes from (`dayAt(maxSeen)`), so the pick sees that day's holiday.
  const holiday = holidayAt(s.time.maxSeen, s.settings.tzOffsetMin);
  return [...choreSystems(s), ...(calm ? [] : [land.mechanic.kind]), ...(holiday === null ? [] : [holiday])];
}

/**
 * The finite counters' room (review M8-03, plan M8-05 «є що лишилось»): the tiers the land's buildings and its unlocked
 * Sich can still reach, the ranks the open culture nodes still allow in this land, the levels the heroes who came can
 * still take.
 */
export function poolRoom(s: GameState): PoolRoom {
  const land = landOf(s.village.id).id;
  // The milestones above a level: the tiers it can still reach.
  const above = (milestones: readonly number[], level: number): number => milestones.filter((m) => m > level).length;
  let tiers = 0;
  let ranks = 0;
  let levels = 0;
  for (const id of landOf(land).buildingIds) tiers += above(FARM_MILESTONES, levelOf(s.village, id));
  for (const b of SICH_BUILDINGS) if (sichUnlocked(b, s)) tiers += above(SICH.milestones, s.village.sichLevels[b.id]);
  for (const n of CULTURE_NODES)
    if (cultureNodeOpen(n, s)) ranks += Math.max(0, maxRankByLand(n, land) - (s.culture[n.id] ?? 0));
  for (const h of HEROES) if (heroLevel(h.id, s) > 0) levels += h.levelMax - heroLevel(h.id, s);
  return { tiersReached: tiers, cultureRanks: ranks, heroLevels: levels };
}

/**
 * The counters at the local day `day`'s start, for a step that integrated (`from`, `end`]: the storms weathered in it
 * after the boundary are not the period's start.
 */
function statsAt(s: GameState, day: number, from: number, end: number): Stats {
  const land = landOf(s.village.id);
  const start = Math.max(from, day * MS_PER_DAY - s.settings.tzOffsetMin * MS_PER_MIN);
  if (!isWindLand(land) || start >= end) return s.stats;
  const mill = levelOf(s.village, land.mechanic.building);
  return { ...s.stats, storms: s.stats.storms - stormsSurvivedDuring(s.seed, start, end, mill, land) };
}

/**
 * The quests of a new day / week, if one began (a state with none is returned as it is). `from`/`end`: the time this
 * step integrated (none: equal).
 */
export function rollPeriods(s: GameState, from: number, end: number): GameState {
  const { daily, weekly } = s.quests;
  const day = Math.max(daily.day, dayAt(s.time.maxSeen, s.settings.tzOffsetMin));
  const week = Math.max(weekly.week, weekOfDay(day));
  if (day === daily.day && week === weekly.week) return s;
  const needs = poolNeeds(s);
  const room = poolRoom(s);
  return {
    ...s,
    quests: {
      ...s.quests,
      daily: day === daily.day ? daily : freshDaily(s.seed, statsAt(s, day, from, end), day, needs, room),
      weekly:
        week === weekly.week
          ? weekly
          : freshWeekly(s.seed, statsAt(s, weekStartDay(week), from, end), week, needs, room),
    },
  };
}
