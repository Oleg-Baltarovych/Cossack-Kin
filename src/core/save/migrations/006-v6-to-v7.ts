// Save v6 → v7 (plan M8-04, §0; SPEC §9.3, §9.5; ADR 022). The calendar, the daily/weekly quests, the ad caps, the fair,
// the shop and the purchases come in:
//   daily                    = { step 0, claimedDay −1, doubledDay −1 } — the calendar from its first step
//   quests.daily / .weekly   = fresh for the day / week of `maxSeen` in the save's zone, picked among the entries that
//                              need nothing but the land's own mechanic (a v6 game's systems are not re-derived here;
//                              the next day picks with everything the game can do — M8-05), each counted from now
//   ads, shop, purchases     = empty (day −1: none yet); boosts.fairUntil = 0 (no fair)
//   raids                    = every roll on the road or back keeps its success and loot; `hurries` 0
//   stats.pysankyEarned      = the pysanky held (so held = earned − spent holds), pysankySpent 0
//   stats.tiersReached       = the tiers the village and the lands left behind stand at (milestones passed: every one was
//                              reached by a buy) — a start count for the weekly «tiers» goals (the gate sets no floor)
//   stats.storms             = the storms the land of the wind has weathered (a land-2 game: 0 — land 1's count went
//                              with the land); adsRewarded and the claim counters 0
// Coupled to live content on purpose, like 002: the picks read today's pools and the tiers today's milestones — both
// append-only/fixed, and whatever they give is checked by validateState after the chain.
// It reads the raw payload: a malformed one throws, and `migrate` turns that into a refused save.
import { LANDS } from '../../../content/lands.ts';
import { tiersOf } from '../../economy.ts';
import type { Stats } from '../../state.ts';
import { freshDaily, freshWeekly, weekOfDay } from '../../systems/daily.ts';
import { dayAt } from '../../systems/quests.ts';
import type { Migration } from '../migrate.ts';

type Obj = Record<string, unknown>;

function obj(value: unknown, what: string): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`v6: ${what}`);
  // Checked just above: a non-null, non-array object; its keys are read as unknown.
  return value as Obj;
}

function num(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`v6: ${what}`);
  return value;
}

function arr(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`v6: ${what}`);
  return value;
}

/** The numbers of a levels record or list (a land's own ids — validateState checks them after the chain). */
const levelsOf = (value: unknown, what: string): number[] =>
  (Array.isArray(value) ? value : Object.values(obj(value, what))).map((l: unknown) => num(l, what));

/** The v6 counters, each a number (pinned: the v6 shape). */
const V6_STATS = [
  'taps',
  'purchases',
  'levelsBought',
  'hires',
  'tapIncomeSec',
  'raidsSent',
  'raidsDone',
  'raidsWon',
  'cultureRanks',
  'heroLevels',
  'resettles',
  'regaliaEarned',
  'legacyRanks',
  'netsSet',
  'netsHauled',
] as const;

/** Every roll on the road or back gets `hurries: 0`; nothing else of it changes. */
function withHurries(slot: unknown, i: number): unknown {
  const s = obj(slot, `raids.slots.${String(i)}`);
  if (s['kind'] === 'idle') return s;
  return { ...s, raid: { ...obj(s['raid'], `raids.slots.${String(i)}.raid`), hurries: 0 } };
}

export const V6_TO_V7: Migration = {
  from: 6,
  to: 7,
  run(raw) {
    const root = obj(raw, 'root');
    if (root['version'] !== 6) throw new Error('v6: version');
    const seed = num(root['seed'], 'seed');
    const maxSeen = num(obj(root['time'], 'time')['maxSeen'], 'time.maxSeen');
    const tz = num(obj(root['settings'], 'settings')['tzOffsetMin'], 'settings.tzOffsetMin');
    const pysanky = num(obj(root['currencies'], 'currencies')['pysanky'], 'currencies.pysanky');
    const village = obj(root['village'], 'village');
    const land = LANDS.find((l) => l.id === village['id']);
    if (land === undefined) throw new Error('v6: village.id');
    const mechanic = obj(village['mechanic'], 'village.mechanic');
    const left = arr(root['completedVillages'], 'completedVillages').map((c, i) =>
      obj(c, `completedVillages.${String(i)}`),
    );
    const tiersReached =
      tiersOf(levelsOf(village['levels'], 'levels'), levelsOf(village['sichLevels'], 'sichLevels')) +
      left.reduce((a, c) => a + tiersOf(levelsOf(c['levels'], 'levels'), levelsOf(c['sichLevels'], 'sichLevels')), 0);
    const old = obj(root['stats'], 'stats');
    const v6 = Object.fromEntries(V6_STATS.map((k) => [k, num(old[k], `stats.${k}`)]));
    // The v7 counters (v9's came later, migration 008).
    const stats: Omit<Stats, 'storks' | 'newsAnswered' | 'visitorBuffs' | 'achievementsClaimed'> = {
      // One entry per V6_STATS key (num throws otherwise): the record is complete.
      ...(v6 as Record<(typeof V6_STATS)[number], number>),
      pysankyEarned: pysanky,
      pysankySpent: 0,
      adsRewarded: 0,
      calendarClaims: 0,
      dailyClaims: 0,
      weeklyClaims: 0,
      tiersReached,
      storms: mechanic['kind'] === 'wind' ? num(mechanic['stormsSurvived'], 'stormsSurvived') : 0,
    };
    // The pool reads today's counters: the later ones are 0 at v7.
    const counted: Stats = { ...stats, storks: 0, newsAnswered: 0, visitorBuffs: 0, achievementsClaimed: 0 };
    const day = dayAt(maxSeen, tz);
    const needs = [land.mechanic.kind];
    const raids = obj(root['raids'], 'raids');
    return {
      ...root,
      version: 7,
      stats,
      quests: {
        ...obj(root['quests'], 'quests'),
        daily: freshDaily(seed, counted, day, needs),
        weekly: freshWeekly(seed, counted, weekOfDay(day), needs),
      },
      raids: { ...raids, slots: arr(raids['slots'], 'raids.slots').map(withHurries) },
      daily: { step: 0, claimedDay: -1, doubledDay: -1 },
      ads: { day: -1, total: 0, lastAt: 0, counts: {} },
      boosts: { fairUntil: 0 },
      shop: { owned: [], equipped: {}, sinks: { day: -1, counts: {} } },
      purchases: { granted: [], cache: { noAds: false, starter: false, checkedAt: 0 } },
    };
  },
};
