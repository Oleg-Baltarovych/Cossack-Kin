// The save gate (ADR 023): `validateState` checks a save's JSON form against the current GameState shape (state.ts)
// and builds the state from it — it rejects anything it does not know and returns a typed error instead of throwing
// (rules: save.md, security.md). It is loaded only through the `save-gate` chunk (platform/saves.ts), never at start.
import { FARM, OFFLINE, SICH, TAP } from '../../content/economy.ts';
import { SAVE_MAX_EXPONENT } from '../../content/numbers.ts';
import { CULTURE_NODES, maxRankByLand } from '../../content/culture.ts';
import { LEGACY_MAX_RANK, LEGACY_NODE_IDS } from '../../content/legacy-tree.ts';
import { TONE_IDS } from '../../content/villages/velykyi-luh.ts';
import { HEROES, type HeroId } from '../../content/heroes.ts';
import {
  CHORE_IDS,
  CHORES,
  DAILY,
  DAILY_QUEST_IDS,
  WEEKLY,
  WEEKLY_QUEST_IDS,
  type LevelGoal,
  type PoolQuestDef,
} from '../../content/quests.ts';
import { RAID_TIER_IDS, RAID_TIERS, RAIDS, REGIONS, regionLand, tierRank, type RegionId } from '../../content/raids.ts';
import {
  RELIC_DEFS,
  RELIC_IDS,
  RELICS,
  heldOfLand,
  pityThreshold,
  relicOnTier,
  type RelicId,
} from '../../content/relics.ts';
import {
  ADS,
  AD_PLACEMENTS,
  CALENDAR,
  COSMETIC_IDS,
  COSMETICS,
  PURCHASES_GRANTED_MAX,
  PYSANKY_LEDGER_MAX,
  PYSANKY_MAX,
  SHOP_ITEM_IDS,
  SINK_IDS,
  SINKS,
  type CosmeticId,
  type CosmeticSlot,
  type ShopItemId,
  type SinkId,
} from '../../content/monetization.ts';
import { ACHIEVEMENTS, VISITOR_BUFFS, type AchievementId } from '../../content/meta.ts';
import { SICH_BUILDING_IDS } from '../../content/sich.ts';
import { STORY_BEATS, type StoryBeatId } from '../../content/story.ts';
import { VISITOR_IDS } from '../../content/visitors.ts';
import { LANDS, landOf, type BuildingId, type VillageId } from '../../content/lands.ts';
import { Big } from '../big.ts';
import { weekOfDay, type Triple } from '../systems/daily.ts';
import { storkSlot } from '../systems/stork.ts';
import { chainSteps, dayAt } from '../systems/quests.ts';
import { visitSlot } from '../systems/visitors.ts';
import {
  netBaseDucats,
  toneOf,
  WATER_TOP,
  netsStepAt,
  type NetSlot,
  type NetsState,
  type SetNet,
} from '../systems/village-mechanics/nets.ts';
import type { WindState } from '../systems/village-mechanics/wind.ts';
import type { RaidHurries } from '../systems/raids.ts';
import { openSlotCount, type RaidLoot, type RaidRoll, type RaidSlot, type RaidsState } from '../systems/raids.ts';
import {
  STATE_VERSION,
  LANGS,
  NUMBER_FORMATS,
  RETURN_REASONS,
  type VillageState,
  type CompletedVillage,
  type ReturnReport,
  type Stats,
  type ChainState,
  type DailyQuestsState,
  type WeeklyQuestsState,
  type QuestsState,
  type CalendarState,
  type AdsState,
  type ShopState,
  type PurchasesState,
  type VisitorBoost,
  TZ_OFFSET_MIN,
  type GameState,
  V4_RAID_SLOTS,
  V6_NET_SLOTS,
} from '../state.ts';

/** `internal`: an unexpected exception inside the validator (a bug, never the player's fault). */
export type StateErrorReason =
  'type' | 'missing' | 'unknownKey' | 'forbiddenKey' | 'range' | 'bigFormat' | 'version' | 'internal';
export interface StateError {
  readonly reason: StateErrorReason;
  /** Dotted path of the offending value (`$` = the root). */
  readonly path: string;
}
export type ValidateResult =
  { readonly ok: true; readonly state: GameState } | { readonly ok: false; readonly error: StateError };

/** Thrown inside the validator only; `validateState` turns it into a result. */
class Invalid extends Error {
  readonly detail: StateError;
  constructor(detail: StateError) {
    super(`${detail.reason} at ${detail.path}`);
    this.detail = detail;
  }
}
function fail(reason: StateErrorReason, path: string): never {
  throw new Invalid({ reason, path });
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
/** Largest whole number accepted for counters: Number's exact-integer range. */
const MAX_INT = Number.MAX_SAFE_INTEGER;
/** Largest time (ms) a Date can hold: beyond it formatting a time throws. */
export const MAX_DATE_MS = 8.64e15;
const UINT32_MAX = 0xffffffff;
const MS_PER_SEC = 1000;
const SEC_PER_HOUR = 3600;

type Obj = Readonly<Record<string, unknown>>;

/** A plain object with exactly `keys`: none unknown, none forbidden, none missing. */
function object(value: unknown, path: string, keys: readonly string[]): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('type', path);
  const o = value as Obj;
  for (const k of Object.keys(o)) {
    if (FORBIDDEN.has(k)) fail('forbiddenKey', `${path}.${k}`);
    if (!keys.includes(k)) fail('unknownKey', `${path}.${k}`);
  }
  for (const k of keys) if (!Object.prototype.hasOwnProperty.call(o, k)) fail('missing', `${path}.${k}`);
  return o;
}

function int(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail('type', path);
  if (!Number.isInteger(value) || value < min || value > max) fail('range', path);
  return value;
}

/** A finite number in [min, max] (not only whole). */
function real(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail('type', path);
  if (value < min || value > max) fail('range', path);
  return value;
}

/**
 * Beat ids, each at most once. An id this build does not know is dropped, not refused: a renamed or removed beat
 * must never brick a save (platform review M2-22); its beat, if it still exists under a new id, fires again once.
 * v6: a known beat must belong to a land the kin has lived in (`lands`: the current one and those left behind) — a
 * later land's beat cannot have fired (M5-04 review).
 */
function beats(value: unknown, path: string, lands: readonly VillageId[]): StoryBeatId[] {
  if (!Array.isArray(value)) return fail('type', path);
  const out: StoryBeatId[] = [];
  value.forEach((v: unknown, i) => {
    const at = `${path}.${String(i)}`;
    if (typeof v !== 'string') fail('type', at);
    const beat = STORY_BEATS.find((b) => b.id === v);
    if (beat === undefined) return;
    if (out.includes(beat.id) || !lands.includes(beat.land)) fail('range', at);
    out.push(beat.id);
  });
  return out;
}

/** Bound of the quest counters: far past any real play (a chore a second for 30 years), short of float trouble. */
const MAX_QUEST_COUNT = 1e9;

/** A level goal of the land whose buildings are `buildingIds` (another land's building is no goal here, M5-04). */
function levelGoal(value: unknown, path: string, buildingIds: readonly BuildingId[]): LevelGoal {
  const g = object(value, path, ['kind', 'id', 'level']);
  const kind = oneOf(g['kind'], `${path}.kind`, ['building', 'sich'] as const);
  if (kind === 'building')
    return {
      kind,
      id: oneOf(g['id'], `${path}.id`, buildingIds),
      level: int(g['level'], `${path}.level`, 1, FARM.levelMax),
    };
  return {
    kind,
    id: oneOf(g['id'], `${path}.id`, SICH_BUILDING_IDS),
    level: int(g['level'], `${path}.level`, 1, SICH.levelMax),
  };
}

function parseChain(value: unknown, land: VillageId, stats: Stats): ChainState {
  const steps = chainSteps({ village: { id: land } });
  const p = '$.quests.chain';
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail('type', p);
  const kind = oneOf((value as Obj)['kind'], `${p}.kind`, ['listed', 'generated', 'done'] as const);
  switch (kind) {
    case 'listed': {
      const c = object(value, p, ['kind', 'index', 'base']);
      const index = int(c['index'], `${p}.index`, 0, steps.length - 1);
      const goal = steps[index]?.goal;
      // A count step counts from `base`: a base above the counter now is a crafted save (counters only grow).
      const max = goal?.kind === 'count' ? stats[goal.stat] : MAX_INT;
      return { kind, index, base: real(c['base'], `${p}.base`, 0, max) };
    }
    case 'generated': {
      const c = object(value, p, ['kind', 'goal']);
      return { kind, goal: levelGoal(c['goal'], `${p}.goal`, landOf(land).buildingIds) };
    }
    case 'done':
      object(value, p, ['kind']);
      return { kind };
  }
}

/** Quests against the counters and the clock they were read with: no base past its counter, no day past `maxSeen`. */
function parseQuests(value: unknown, land: VillageId, stats: Stats, maxSeen: number): QuestsState {
  const q = object(value, '$.quests', ['chain', 'chores', 'daily', 'weekly']);
  const p = '$.quests.chores';
  const c = object(q['chores'], p, ['day', 'n', 'active', 'base', 'claims']);
  const active = oneOf(c['active'], `${p}.active`, CHORE_IDS);
  const stat = CHORES.pool.find((d) => d.id === active)?.goal.stat;
  return {
    chain: parseChain(q['chain'], land, stats),
    chores: {
      // The easternmost zone's day of maxSeen, +1 for a zone change on the boundary.
      day: int(c['day'], `${p}.day`, 0, dayAt(maxSeen, TZ_OFFSET_MIN.max) + 1),
      n: int(c['n'], `${p}.n`, 0, MAX_QUEST_COUNT),
      active,
      base: real(c['base'], `${p}.base`, 0, stat === undefined ? MAX_INT : stats[stat]),
      claims: int(c['claims'], `${p}.claims`, 0, MAX_QUEST_COUNT),
    },
    daily: parseDaily(q['daily'], stats, maxSeen),
    weekly: parseWeekly(q['weekly'], stats, maxSeen),
  };
}

// --- daily and weekly quests (v7) ----------------------------------------------------------------------------------
// ADR 022: 3 distinct pool entries, each counted from a base no higher than its counter now (counters only grow), a
// day/week no later than `maxSeen`'s in the easternmost zone (+1 for a zone change on the boundary, as the chores);
// the all-three reward / chest only once all three are claimed; rerolls within their caps. An unknown id is refused
// (pools are append-only, like the chores).

/** The easternmost zone's day of `maxSeen`, +1 for a zone change on the boundary (as `chores.day`). */
const lastDay = (maxSeen: number): number => dayAt(maxSeen, TZ_OFFSET_MIN.max) + 1;

function triple<T>(value: unknown, path: string, item: (v: unknown, at: string, i: number) => T): Triple<T> {
  if (!Array.isArray(value)) return fail('type', path);
  if (value.length !== 3) fail('range', path);
  const at = (i: number): T => item(value[i], `${path}.${String(i)}`, i);
  return [at(0), at(1), at(2)];
}

/** Three distinct pool ids and their bases (each ≤ its counter now). */
function poolPicks<Id extends string>(
  q: Obj,
  path: string,
  pool: readonly PoolQuestDef<Id>[],
  ids: readonly Id[],
  stats: Stats,
): { ids: Triple<Id>; base: Triple<number> } {
  const picked = triple(q['ids'], `${path}.ids`, (v, at) => oneOf(v, at, ids));
  if (new Set(picked).size !== picked.length) fail('range', `${path}.ids`);
  const stat = (i: number): number => {
    const def = pool.find((d) => d.id === picked[i]) ?? fail('range', `${path}.ids.${String(i)}`);
    return stats[def.goal.stat];
  };
  const base = triple(q['base'], `${path}.base`, (v, at, i) => real(v, at, 0, stat(i)));
  return { ids: picked, base };
}

function parseDaily(value: unknown, stats: Stats, maxSeen: number): DailyQuestsState {
  const p = '$.quests.daily';
  const d = object(value, p, ['day', 'ids', 'base', 'claimed', 'bonus', 'rerolls']);
  const claimed = triple(d['claimed'], `${p}.claimed`, bool);
  const bonus = bool(d['bonus'], `${p}.bonus`);
  if (bonus && !claimed.every(Boolean)) fail('range', `${p}.bonus`);
  const r = object(d['rerolls'], `${p}.rerolls`, ['ad', 'pysanky']);
  return {
    day: int(d['day'], `${p}.day`, 0, lastDay(maxSeen)),
    ...poolPicks(d, p, DAILY.pool, DAILY_QUEST_IDS, stats),
    claimed,
    bonus,
    rerolls: {
      ad: int(r['ad'], `${p}.rerolls.ad`, 0, ADS.placements.dailyReroll.cap.n),
      pysanky: int(r['pysanky'], `${p}.rerolls.pysanky`, 0, SINKS.reroll.limit.perDay),
    },
  };
}

function parseWeekly(value: unknown, stats: Stats, maxSeen: number): WeeklyQuestsState {
  const p = '$.quests.weekly';
  const w = object(value, p, ['week', 'ids', 'base', 'claimed', 'chest', 'doubled']);
  const claimed = triple(w['claimed'], `${p}.claimed`, bool);
  const chest = bool(w['chest'], `${p}.chest`);
  if (chest && !claimed.every(Boolean)) fail('range', `${p}.chest`);
  const doubled = bool(w['doubled'], `${p}.doubled`);
  // «▶ ×2» doubles the chest as it opens: never a chest still shut.
  if (doubled && !chest) fail('range', `${p}.doubled`);
  return {
    week: int(w['week'], `${p}.week`, 0, weekOfDay(lastDay(maxSeen))),
    ...poolPicks(w, p, WEEKLY.pool, WEEKLY_QUEST_IDS, stats),
    claimed,
    chest,
    doubled,
  };
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') return fail('type', path);
  return value;
}

function oneOf<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  if (typeof value !== 'string') return fail('type', path);
  const found = options.find((o) => o === value);
  return found ?? fail('range', path);
}

/** A non-negative Big from its save string. */
function big(value: unknown, path: string): Big {
  if (typeof value !== 'string') return fail('type', path);
  const b = Big.fromString(value) ?? fail('bigFormat', path);
  if (b.lt(0)) fail('range', path);
  // Tighter than Big's own bound: what passes here survives the game's arithmetic (security review M1-04).
  if (!b.isZero() && Math.abs(b.log10()) > SAVE_MAX_EXPONENT) fail('range', path);
  return b;
}

function levels<K extends string>(value: unknown, path: string, ids: readonly K[], max: number): Record<K, number> {
  const o = object(value, path, ids);
  const out: Partial<Record<K, number>> = {};
  for (const id of ids) out[id] = int(o[id], `${path}.${id}`, 0, max);
  // Every id of `ids` was set just above (or the parse failed), so the partial record is complete.
  return out as Record<K, number>;
}

function parseReport(value: unknown): ReturnReport | null {
  if (value === null) return null;
  const p = '$.returnReport';
  const r = object(value, p, ['awaySec', 'countedSec', 'capped', 'reason', 'ducats', 'glory']);
  const awaySec = int(r['awaySec'], `${p}.awaySec`, 0, MAX_INT);
  return {
    awaySec,
    // Counted time is never more than the time away, nor more than the offline ceiling.
    countedSec: int(r['countedSec'], `${p}.countedSec`, 0, Math.min(awaySec, OFFLINE.ceilingSec)),
    capped: bool(r['capped'], `${p}.capped`),
    reason: oneOf(r['reason'], `${p}.reason`, RETURN_REASONS),
    ducats: big(r['ducats'], `${p}.ducats`),
    glory: big(r['glory'], `${p}.glory`),
  };
}

// --- raids (v4) ---------------------------------------------------------------------------------------------------
// The gate is what keeps a crafted export from farming relics or pysanky (platform review M2-22/23): a slot holds only
// what a roll could have stored, a relic at most once across `relics` and the slots, and no more busy slots than
// raids sent and not yet claimed.

/** Relic ids in finding order, each once; an unknown id is dropped (a removed relic never bricks a save). */
function relicList(value: unknown, path: string): RelicId[] {
  if (!Array.isArray(value)) return fail('type', path);
  const out: RelicId[] = [];
  value.forEach((v: unknown, i) => {
    const at = `${path}.${String(i)}`;
    if (typeof v !== 'string') fail('type', at);
    const id = RELIC_IDS.find((known) => known === v);
    if (id === undefined) return;
    if (out.includes(id)) fail('range', at);
    out.push(id);
  });
  return out;
}

/** A slot's relic: null, or a known id; an unknown id becomes null (as in `relics`: never granted, never bricking). */
function slotRelic(value: unknown, path: string): RelicId | null {
  if (value === null) return null;
  if (typeof value !== 'string') return fail('type', path);
  return RELIC_IDS.find((known) => known === value) ?? null;
}

/**
 * One stored roll (`kind` of its slot). `held`: the relics found or already in an earlier slot — a slot relic must be
 * none of them (it is added). Bounds are what `rollRaid` can store: started inside the game's time; back within the
 * tier's duration window (v5: `raidTimeMult` shortens a raid at its start, at most to `RAIDS.minTimeMult`), and by `maxSeen` once
 * returned; pysanky and a relic only on a success and on a tier that can give them (a relic tier's chance turns into
 * pysanky once every relic that tier can find is held — checked in `parseRaids`, which knows every slot; the pity makes a relic sure from
 * RELICS.pityMinTier up). A rumour start stored its day in `rumorDay`, which never falls below it.
 */
function parseRoll(
  value: unknown,
  path: string,
  kind: 'running' | 'returned',
  facts: { readonly time: GameState['time']; readonly rumorDay: number; readonly regions: readonly RegionId[] },
  held: Set<RelicId>,
): RaidRoll {
  const { time } = facts;
  const r = object(value, path, ['region', 'tier', 'startedAt', 'returnAt', 'success', 'rumor', 'loot', 'hurries']);
  const tier = oneOf(r['tier'], `${path}.tier`, RAID_TIER_IDS);
  const def = RAID_TIERS.find((t) => t.id === tier) ?? fail('range', `${path}.tier`);
  // A raid of this land goes to one of its regions (M5-04: another land's region is not on this board).
  const region = oneOf(r['region'], `${path}.region`, facts.regions);
  const startedAt = int(r['startedAt'], `${path}.startedAt`, time.created, time.maxSeen);
  const durMs = def.durationSec * MS_PER_SEC;
  // v7 (ADR 022): «Швидше» halves what is left of the way, at most `cap.n` times; a hurried raid only stays after its start.
  // 0…cap.n is exactly RAID_HURRIES (pinned equal by the save-v7 test), so the bound is the narrowing.
  const hurries = int(r['hurries'], `${path}.hurries`, 0, ADS.placements.raidHurry.cap.n) as RaidHurries;
  const returnAt = int(
    r['returnAt'],
    `${path}.returnAt`,
    hurries > 0 ? startedAt + 1 : startedAt + Math.ceil(durMs * RAIDS.minTimeMult),
    startedAt + durMs,
  );
  if (kind === 'returned' && returnAt > time.maxSeen) fail('range', `${path}.returnAt`);
  const success = bool(r['success'], `${path}.success`);
  const rumor = bool(r['rumor'], `${path}.rumor`);
  // The start set rumorDay = dayAt(maxSeen then, its zone) ≥ dayAt(startedAt, westernmost zone): maxSeen at a start is
  // ≥ the start (the state is advanced to it) and dayAt grows with both arguments; a later rumour start sets it from a
  // later maxSeen, again ≥ that bound in any zone. So this lower bound never refuses a save the game wrote.
  if (rumor && facts.rumorDay < dayAt(startedAt, TZ_OFFSET_MIN.min)) fail('range', `${path}.rumor`);
  const l = object(r['loot'], `${path}.loot`, ['ducats', 'glory', 'pysanky', 'relic']);
  const canRelic = def.relicChance > 0 || tierRank(tier) >= tierRank(RELICS.pityMinTier);
  const canPysanky = def.pysankyChance > 0 || def.relicChance > 0;
  const loot: RaidLoot = {
    ducats: big(l['ducats'], `${path}.loot.ducats`),
    glory: big(l['glory'], `${path}.loot.glory`),
    pysanky: int(l['pysanky'], `${path}.loot.pysanky`, 0, success && canPysanky ? RAIDS.pysanky.max : 0),
    relic: slotRelic(l['relic'], `${path}.loot.relic`),
  };
  if (loot.relic !== null) {
    const id = loot.relic;
    // M4-06: a relic only from its own minTier on («Кобза діда» from 1 h), as in rollRaid.
    // M5-13: and only a relic of the land whose region the raid went to (a squad from a land left behind brings that
    // land's relic).
    const land = regionLand(region);
    const onTier = RELIC_DEFS.some((x) => x.id === id && x.village === land && relicOnTier(x, tier));
    if (!success || !canRelic || !onTier || held.has(id)) fail('range', `${path}.loot.relic`);
    held.add(loot.relic);
  }
  return { region, tier, startedAt, returnAt, success, rumor, loot, hurries };
}

function parseRaids(
  value: unknown,
  lands: readonly VillageId[],
  stats: Stats,
  time: GameState['time'],
  relics: readonly RelicId[],
  open: number,
): RaidsState {
  // A squad on the road keeps going through a resettling (RESETTLE `raids: carry`): a region of a land the kin has left
  // is still a raid of this save; a land not reached yet is not (M5-04).
  const regions = lands.flatMap((l) => REGIONS[l].map((r) => r.id));
  const p = '$.raids';
  const o = object(value, p, ['slots', 'rumorDay', 'pity']);
  // The easternmost zone's day of maxSeen, +1 for a zone change on the boundary (as chores.day).
  const rumorDay = int(o['rumorDay'], `${p}.rumorDay`, -1, dayAt(time.maxSeen, TZ_OFFSET_MIN.max) + 1);
  const list: unknown = o['slots'];
  if (!Array.isArray(list)) return fail('type', `${p}.slots`);
  if (list.length !== V4_RAID_SLOTS) fail('range', `${p}.slots`);
  const held = new Set<RelicId>(relics);
  const slots = list.map((v: unknown, i): RaidSlot => {
    const at = `${p}.slots.${String(i)}`;
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail('type', at);
    const kind = oneOf((v as Obj)['kind'], `${at}.kind`, ['idle', 'running', 'returned'] as const);
    if (kind === 'idle') {
      object(v, at, ['kind']);
      return { kind };
    }
    // Slots past the open ones (`openSlotCount`: RAIDS.slots, the 3rd once its sink is owned) stay idle.
    if (i >= open) fail('range', `${at}.kind`);
    const s = object(v, at, ['kind', 'raid']);
    return { kind, raid: parseRoll(s['raid'], `${at}.raid`, kind, { time, rumorDay, regions }, held) };
  });
  // Pysanky on a tier without a pysanky chance come only from its relic chance once every relic that tier can find is
  // held (M3-03; M4-06: «Кобза діда» is not one of the 30-min raid's, so a save with the M3 relics keeps its pysanky):
  // held only grows (a slot relic moves to `relics` on claim), so «all held now» is needed for «all held at the roll».
  slots.forEach((slot, i) => {
    if (slot.kind === 'idle' || slot.raid.loot.pysanky === 0) return;
    const { tier } = slot.raid;
    const def = RAID_TIERS.find((t) => t.id === tier);
    const land = regionLand(slot.raid.region);
    const left = RELIC_DEFS.some((r) => r.village === land && relicOnTier(r, tier) && !held.has(r.id));
    if (def?.pysankyChance === 0 && (left || slot.raid.loot.relic !== null))
      fail('range', `${p}.slots.${String(i)}.raid.loot.pysanky`);
  });
  // Every raid under way was sent and is not claimed yet: a crafted slot is not a free raid.
  if (slots.filter((s) => s.kind !== 'idle').length > stats.raidsSent - stats.raidsDone) fail('range', `${p}.slots`);
  return {
    slots,
    rumorDay,
    // Below the threshold of the relics held — found and rolled into a slot, the count the roll uses (M3-03).
    // M5-13 review: the pity counts per land; a pity carried from a land left behind (its own count higher) is still
    // the game's own, so the bound is the largest threshold of the lands lived in (pityAt only grows).
    pity: int(o['pity'], `${p}.pity`, 0, Math.max(...lands.map((l) => pityThreshold(heldOfLand(held, l)))) - 1),
  };
}

/** raidsWon ≤ raidsDone ≤ raidsSent: a raid is won only when done, done only when sent. */
function raidCounters(stats: Obj): Pick<Stats, 'raidsSent' | 'raidsDone' | 'raidsWon'> {
  const raidsSent = int(stats['raidsSent'], '$.stats.raidsSent', 0, MAX_INT);
  const raidsDone = int(stats['raidsDone'], '$.stats.raidsDone', 0, raidsSent);
  return { raidsSent, raidsDone, raidsWon: int(stats['raidsWon'], '$.stats.raidsWon', 0, raidsDone) };
}

// --- culture and heroes (v5) -------------------------------------------------------------------------------------
// Sparse records (ADR 013): an id this build does not know is dropped (rename-safe, as story.seen); a stored value is a
// whole rank 1…maxRank / level 1…levelMax (0 is never stored: missing = 0 / not arrived — the stricter reading of SPEC
// §9.3 «ранг/рівень цілі в межах контенту»). A hero is there only once his unlock beat is in `story.seen` (platform
// review M4-04: a hero's level 1 is free, so a crafted arrival is refused, not just ignored); the link is read from
// today's STORY_BEATS — this gate checks current-version saves against current content (the migration is frozen).
// Branch unlocks and prerequisites are derived and not checked: the modifier sources count only open branches (M4-05).

/** `ids` known to the content with their bound; every other key dropped. Built on a fresh object (no prototype keys). */
function sparse<K extends string>(
  value: unknown,
  path: string,
  known: readonly { readonly id: K; readonly max: number }[],
  min = 1,
): Partial<Record<K, number>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail('type', path);
  const o = value as Obj;
  const out: Partial<Record<K, number>> = {};
  for (const k of Object.keys(o)) {
    if (FORBIDDEN.has(k)) fail('forbiddenKey', `${path}.${k}`);
    const def = known.find((d) => d.id === k);
    if (def) out[def.id] = int(o[k], `${path}.${k}`, min, def.max);
  }
  return out;
}

// v6: a rank up to the deepest any land allows (Q11: `maxRankByLand`; buying checks the current land's, M5-08).
const NODE_BOUNDS = CULTURE_NODES.map((n) => ({
  id: n.id,
  max: Math.max(...LANDS.map((l) => maxRankByLand(n, l.id))),
}));
const LEGACY_BOUNDS = LEGACY_NODE_IDS.map((id) => ({ id, max: LEGACY_MAX_RANK[id] }));
const HERO_BOUNDS = HEROES.map((h) => ({ id: h.id, max: h.levelMax }));
/** Every stored hero arrived: his unlock beat was seen (a hero no beat brings in this build cannot be there). */
function heroesArrived(heroes: Partial<Record<HeroId, number>>, seen: readonly StoryBeatId[]): void {
  for (const id of Object.keys(heroes)) {
    const beat = STORY_BEATS.find((b) => b.reward?.kind === 'unlock' && b.reward.hero === id);
    if (!beat || !seen.includes(beat.id)) fail('range', `$.heroes.${id}`);
  }
}

const sum = (r: Readonly<Partial<Record<string, number>>>, less = 0): number =>
  Object.values(r).reduce<number>((a, v) => a + (v ?? 0) - less, 0);

// --- lands, the legacy tree, the tribute and the nets (v6) ---------------------------------------------------------
// ADR 019: a village holds its own land's building ids and mechanic; the lands left behind are exactly those before the
// current one on the road, in order (resettling goes one land on); the nets are kept like the raid slots — a fixed
// length, closed slots idle, a stored net only what `setNets` could store (M5-07), no more out than set and not hauled.

/** `count` whole numbers in 0…max (a land left behind: levels in its `buildingIds` / Sich order). */
function levelList(value: unknown, path: string, count: number, max: number): number[] {
  if (!Array.isArray(value)) return fail('type', path);
  if (value.length !== count) fail('range', path);
  return value.map((v: unknown, i) => int(v, `${path}.${String(i)}`, 0, max));
}

function parseCompleted(value: unknown, land: VillageId, time: GameState['time']): CompletedVillage[] {
  const p = '$.completedVillages';
  if (!Array.isArray(value)) return fail('type', p);
  const before = LANDS.filter((l) => l.number < landOf(land).number).map((l) => l.id);
  if (value.length !== before.length) fail('range', p);
  let after = time.created;
  return value.map((v: unknown, i): CompletedVillage => {
    const at = `${p}.${String(i)}`;
    const o = object(v, at, ['id', 'levels', 'sichLevels', 'bloomedAt']);
    const id = oneOf(o['id'], `${at}.id`, before.slice(i, i + 1));
    // Left in road order, each at an action's time (≤ lastSeen).
    after = int(o['bloomedAt'], `${at}.bloomedAt`, after, time.lastSeen);
    return {
      id,
      levels: levelList(o['levels'], `${at}.levels`, landOf(id).buildingIds.length, FARM.levelMax),
      sichLevels: levelList(o['sichLevels'], `${at}.sichLevels`, SICH_BUILDING_IDS.length, SICH.levelMax),
      bloomedAt: after,
    };
  });
}

/** A stored net (`kind` of its slot): a тоня open at the step, its exact duration, inside the game's time. */
function parseNet(
  value: unknown,
  path: string,
  kind: 'set' | 'ready',
  facts: { readonly time: GameState['time']; readonly step: number },
): SetNet {
  const n = object(value, path, ['tone', 'setAt', 'until', 'catch', 'ducats']);
  const tone = oneOf(n['tone'], `${path}.tone`, TONE_IDS);
  const def = toneOf(tone) ?? fail('range', `${path}.tone`);
  if (def.fromStep > facts.step) fail('range', `${path}.tone`);
  const setAt = int(n['setAt'], `${path}.setAt`, facts.time.created, facts.time.maxSeen);
  const durMs = def.durationSec * MS_PER_SEC;
  const until = int(n['until'], `${path}.until`, setAt + durMs, setAt + durMs);
  if (kind === 'ready' && until > facts.time.maxSeen) fail('range', `${path}.until`);
  // At most the richest water for the whole тоня.
  const maxCatch = (def.durationSec / SEC_PER_HOUR) * WATER_TOP.catchPerHour;
  return {
    tone,
    setAt,
    until,
    catch: real(n['catch'], `${path}.catch`, 0, maxCatch),
    ducats: big(n['ducats'], `${path}.ducats`),
  };
}

function parseNets(value: unknown, stats: Stats, time: GameState['time']): NetsState {
  const p = '$.village.mechanic';
  const m = object(value, p, ['kind', 'slots', 'catchTotal']);
  oneOf(m['kind'], `${p}.kind`, ['nets'] as const);
  const catchTotal = real(m['catchTotal'], `${p}.catchTotal`, 0, MAX_INT);
  const step = netsStepAt(landOf('velykyi-luh').mechanic.nets, catchTotal);
  const list: unknown = m['slots'];
  if (!Array.isArray(list)) return fail('type', `${p}.slots`);
  if (list.length !== V6_NET_SLOTS) fail('range', `${p}.slots`);
  const slots = list.map((v: unknown, i): NetSlot => {
    const at = `${p}.slots.${String(i)}`;
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail('type', at);
    const kind = oneOf((v as Obj)['kind'], `${at}.kind`, ['idle', 'set', 'ready'] as const);
    if (kind === 'idle') {
      object(v, at, ['kind']);
      return { kind };
    }
    // Slots past the step's nets stay idle (the step only grows: a net set earlier never closes its slot).
    if (i >= step.nets) fail('range', `${at}.kind`);
    const s = object(v, at, ['kind', 'net']);
    return { kind, net: parseNet(s['net'], `${at}.net`, kind, { time, step: step.step }) };
  });
  // Every net out was set and is not hauled yet: a crafted slot is not a free haul.
  if (slots.filter((s) => s.kind !== 'idle').length > stats.netsSet - stats.netsHauled) fail('range', `${p}.slots`);
  return { kind: 'nets', slots, catchTotal };
}

function parseVillage(v: Obj, stats: Stats, time: GameState['time']): VillageState {
  const id = oneOf(
    v['id'],
    '$.village.id',
    LANDS.map((l) => l.id),
  );
  const sichLevels = levels(v['sichLevels'], '$.village.sichLevels', SICH_BUILDING_IDS, SICH.levelMax);
  const lifetimeDucats = big(v['lifetimeDucats'], '$.village.lifetimeDucats');
  const p = '$.village.levels';
  // The mechanic of the save is its land's (a mismatched kind is refused by the land's own parser).
  switch (id) {
    case 'khortytsia': {
      const m = object(v['mechanic'], '$.village.mechanic', ['kind', 'stormsSurvived']);
      const mechanic: WindState = {
        kind: oneOf(m['kind'], '$.village.mechanic.kind', ['wind'] as const),
        stormsSurvived: int(m['stormsSurvived'], '$.village.mechanic.stormsSurvived', 0, MAX_INT),
      };
      return {
        id,
        levels: levels(v['levels'], p, landOf(id).buildingIds, FARM.levelMax),
        sichLevels,
        lifetimeDucats,
        mechanic,
      };
    }
    case 'velykyi-luh':
      return {
        id,
        levels: levels(v['levels'], p, landOf(id).buildingIds, FARM.levelMax),
        sichLevels,
        lifetimeDucats,
        mechanic: parseNets(v['mechanic'], stats, time),
      };
  }
}

// --- calendar, ads, boosts, shop, purchases (v7) ------------------------------------------------------------------
// ADR 022: days no later than `maxSeen`'s (easternmost zone, +1), counts within the content caps, the fair no further
// than its stack beyond `maxSeen`, the shop's items each once (a sink rank only after the one before it), a cosmetic
// worn only if owned and in its own slot, token hashes unique SHA-256 hex. The purchases cache is kept as a cache:
// entitlements come from Play at every start (ADR 021), the gate only checks its shape.

function parseCalendar(value: unknown, maxSeen: number): CalendarState {
  const p = '$.daily';
  const d = object(value, p, ['step', 'claimedDay', 'doubledDay']);
  const claimedDay = int(d['claimedDay'], `${p}.claimedDay`, -1, lastDay(maxSeen));
  return {
    step: int(d['step'], `${p}.step`, 0, CALENDAR.pysanky.length - 1),
    claimedDay,
    // «▶ ×2» doubles a day's claim: never a day not claimed yet.
    doubledDay: int(d['doubledDay'], `${p}.doubledDay`, -1, claimedDay),
  };
}

const AD_BOUNDS = AD_PLACEMENTS.map((id) => {
  const cap: { readonly per: string; readonly n: number } = ADS.placements[id].cap;
  // A daily cap bounds its day's count; the others (per raid, week, return) only by the day's total.
  return { id, max: cap.per === 'day' ? cap.n : ADS.dailyTotal };
});

function parseAds(value: unknown, maxSeen: number): AdsState {
  const p = '$.ads';
  const a = object(value, p, ['day', 'total', 'at', 'counts']);
  const total = int(a['total'], `${p}.total`, 0, ADS.dailyTotal);
  const counts = sparse(a['counts'], `${p}.counts`, AD_BOUNDS, 0);
  if (sum(counts) > total) fail('range', `${p}.counts`);
  return {
    day: int(a['day'], `${p}.day`, -1, lastDay(maxSeen)),
    total,
    // v8: each placement's last reward, never after the latest time the game has seen.
    at: sparse(
      a['at'],
      `${p}.at`,
      AD_PLACEMENTS.map((id) => ({ id, max: maxSeen })),
      0,
    ),
    counts,
  };
}

/** A ranked sink's rank as an owned item (`offlineHour.2`): its sink and rank; null for anything else. */
function sinkRank(id: string): { readonly sink: SinkId; readonly rank: number } | null {
  const dot = id.lastIndexOf('.');
  const sink = SINK_IDS.find((x) => x === id.slice(0, dot));
  const rank = Number(id.slice(dot + 1));
  return sink !== undefined && Number.isInteger(rank) ? { sink, rank } : null;
}

const SINK_BOUNDS = SINK_IDS.flatMap((id) => {
  const limit: (typeof SINKS)[SinkId]['limit'] = SINKS[id].limit;
  return limit.kind === 'daily' ? [{ id, max: limit.perDay }] : [];
});

function parseShop(value: unknown, maxSeen: number): ShopState {
  const p = '$.shop';
  const o = object(value, p, ['owned', 'equipped', 'sinks']);
  const list: unknown = o['owned'];
  if (!Array.isArray(list)) return fail('type', `${p}.owned`);
  const owned: ShopItemId[] = [];
  list.forEach((v: unknown, i) => {
    const at = `${p}.owned.${String(i)}`;
    if (typeof v !== 'string') fail('type', at);
    // Shop ids are append-only, so an id this build does not know is one a later build dropped or a crafted one: drop it
    // (never bricking a save, as relics) — what was paid for is re-derived from Play at every start (ADR 021).
    const id = SHOP_ITEM_IDS.find((known) => known === v);
    if (id === undefined) return;
    if (owned.includes(id)) fail('range', at);
    owned.push(id);
  });
  // A ranked sink is bought rank by rank.
  owned.forEach((id, i) => {
    const r = sinkRank(id);
    if (r !== null && r.rank > 1 && !owned.some((x) => x === `${r.sink}.${String(r.rank - 1)}`))
      fail('range', `${p}.owned.${String(i)}`);
  });
  const e = o['equipped'];
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return fail('type', `${p}.equipped`);
  const equipped: Partial<Record<CosmeticSlot, CosmeticId>> = {};
  for (const [slot, v] of Object.entries(e as Obj)) {
    const at = `${p}.equipped.${slot}`;
    if (FORBIDDEN.has(slot)) fail('forbiddenKey', at);
    if (typeof v !== 'string') fail('type', at);
    const id = COSMETIC_IDS.find((known) => known === v);
    if (id === undefined) continue;
    const def: { readonly slot: CosmeticSlot } = COSMETICS[id];
    if (def.slot !== slot || !owned.includes(id)) fail('range', at);
    equipped[def.slot] = id;
  }
  const sk = object(o['sinks'], `${p}.sinks`, ['day', 'counts']);
  return {
    owned,
    equipped,
    sinks: {
      day: int(sk['day'], `${p}.sinks.day`, -1, lastDay(maxSeen)),
      counts: sparse(sk['counts'], `${p}.sinks.counts`, SINK_BOUNDS, 0),
    },
  };
}

const TOKEN_HASH = /^[0-9a-f]{64}$/;

function parsePurchases(value: unknown, maxSeen: number): PurchasesState {
  const p = '$.purchases';
  const o = object(value, p, ['granted', 'cache']);
  const list: unknown = o['granted'];
  if (!Array.isArray(list)) return fail('type', `${p}.granted`);
  if (list.length > PURCHASES_GRANTED_MAX) fail('range', `${p}.granted`);
  const granted: string[] = [];
  list.forEach((v: unknown, i) => {
    const at = `${p}.granted.${String(i)}`;
    if (typeof v !== 'string') fail('type', at);
    if (!TOKEN_HASH.test(v) || granted.includes(v)) fail('range', at);
    granted.push(v);
  });
  const c = object(o['cache'], `${p}.cache`, ['noAds', 'starter', 'checkedAt']);
  return {
    granted,
    cache: {
      noAds: bool(c['noAds'], `${p}.cache.noAds`),
      starter: bool(c['starter'], `${p}.cache.starter`),
      checkedAt: int(c['checkedAt'], `${p}.cache.checkedAt`, 0, maxSeen),
    },
  };
}

/**
 * The v7 counters against what they count: pysanky held = earned − spent (≤ PYSANKY_MAX); a claim stored today was
 * counted; today's ads were counted. `tiersReached` and `storms` have no floor from the levels/the wind: a quest counts
 * only their growth from its `base`, so a crafted value gains nothing (and the levels of a test or preset state need
 * not be replayed through buys).
 */
function v7Counters(state: GameState): void {
  const { stats } = state;
  if (state.currencies.pysanky !== stats.pysankyEarned - stats.pysankySpent) fail('range', '$.currencies.pysanky');
  if (stats.calendarClaims < (state.daily.claimedDay >= 0 ? 1 : 0)) fail('range', '$.stats.calendarClaims');
  // Each claim moves the calendar one step (review M8-04): never more steps than claims.
  if (state.daily.step > stats.calendarClaims) fail('range', '$.daily.step');
  if (stats.dailyClaims < state.quests.daily.claimed.filter(Boolean).length) fail('range', '$.stats.dailyClaims');
  if (stats.weeklyClaims < state.quests.weekly.claimed.filter(Boolean).length) fail('range', '$.stats.weeklyClaims');
  if (stats.adsRewarded < state.ads.total) fail('range', '$.stats.adsRewarded');
}

// --- the M6 meta (v9) ----------------------------------------------------------------------------------------------
// ADR 026: a caught slot no later than `maxSeen`'s; a buff no longer than its own length (doubled: twice) from an
// action's time (≤ maxSeen); the news ledger within its counter and the days `maxSeen` can be; achievements each once
// and counted. A visitor who leaves no buff in this build (unknown, or paid at once) and an unknown achievement are
// dropped: content changes never brick a save. Consistency checks, not anti-cheat (ADR 022).

/** The visitors whose tap leaves a buff (the chumak pays at once: never stored). */
const BUFFING = VISITOR_IDS.filter((id) => VISITOR_BUFFS.buffs[id].kind !== 'now');

function parseVisitorBoost(value: unknown, maxSeen: number): VisitorBoost | null {
  if (value === null) return null;
  const p = '$.boosts.visitor';
  const o = object(value, p, ['id', 'until', 'doubled']);
  const raw = o['id'];
  if (typeof raw !== 'string') return fail('type', `${p}.id`);
  const doubled = bool(o['doubled'], `${p}.doubled`);
  const lengthMs = (doubled ? 2 : 1) * VISITOR_BUFFS.durationSec * MS_PER_SEC;
  const until = int(o['until'], `${p}.until`, 0, maxSeen + lengthMs);
  const id = BUFFING.find((known) => known === raw);
  return id === undefined ? null : { id, until, doubled };
}

function parseAchievements(value: unknown, claimed: number): AchievementId[] {
  const p = '$.achievements';
  if (!Array.isArray(value)) return fail('type', p);
  const out: AchievementId[] = [];
  value.forEach((v: unknown, i) => {
    const at = `${p}.${String(i)}`;
    if (typeof v !== 'string') fail('type', at);
    const def = ACHIEVEMENTS.list.find((a) => a.id === v);
    if (def === undefined) return;
    if (out.includes(def.id)) fail('range', at);
    out.push(def.id);
  });
  if (out.length > claimed) fail('range', p);
  return out;
}

/** `{ slot }`: −1 (none yet) … `last`. */
function slotOf(value: unknown, path: string, last: number): { slot: number } {
  return { slot: int(object(value, path, ['slot'])['slot'], `${path}.slot`, -1, last) };
}

/** The v9 ledgers against their counters: each kept trace was counted; a news day only with a news answered. */
function v9Counters(state: GameState): void {
  const { stats, news } = state;
  // A buff, or a visit tapped (M6-08: every tap counts, the chumak's too), was counted.
  if ((state.boosts.visitor !== null || state.visitors.slot >= 0) && stats.visitorBuffs < 1)
    fail('range', '$.stats.visitorBuffs');
  if (state.stork.slot >= 0 && stats.storks < 1) fail('range', '$.stats.storks');
  if (news.day >= 0 && stats.newsAnswered < 1) fail('range', '$.stats.newsAnswered');
  if (news.n > 0 !== news.day >= 0) fail('range', '$.news.day');
  if (stats.achievementsClaimed > ACHIEVEMENTS.list.length) fail('range', '$.stats.achievementsClaimed');
}

const ROOT_KEYS = [
  'version',
  'seed',
  'rng',
  'time',
  'currencies',
  'village',
  'army',
  'returnReport',
  'stats',
  'story',
  'quests',
  'raids',
  'relics',
  'culture',
  'heroes',
  'tapWindow',
  'settings',
  'legacyTree',
  'completedVillages',
  'tribute',
  'daily',
  'ads',
  'boosts',
  'shop',
  'purchases',
  'stork',
  'visitors',
  'news',
  'achievements',
] as const;

function parse(raw: unknown): GameState {
  // The version first: a newer save (with fields this build does not know) must read as 'version', so the loader can
  // tell the player to update instead of overwriting it (save.md).
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('type', '$');
  if ((raw as Obj)['version'] !== STATE_VERSION) fail('version', '$.version');
  const root = object(raw, '$', ROOT_KEYS);
  const t = object(root['time'], '$.time', ['lastSeen', 'maxSeen', 'created']);
  const lastSeen = int(t['lastSeen'], '$.time.lastSeen', 0, MAX_DATE_MS);
  const maxSeen = int(t['maxSeen'], '$.time.maxSeen', lastSeen, MAX_DATE_MS);
  const created = int(t['created'], '$.time.created', 0, lastSeen);
  const c = object(root['currencies'], '$.currencies', ['ducats', 'glory', 'regalia', 'pysanky']);
  const v = object(root['village'], '$.village', ['id', 'levels', 'sichLevels', 'lifetimeDucats', 'mechanic']);
  const army = object(root['army'], '$.army', ['infantry']);
  const infantry = int(army['infantry'], '$.army.infantry', 0, MAX_INT);
  const stats = object(root['stats'], '$.stats', [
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
    'pysankyEarned',
    'pysankySpent',
    'adsRewarded',
    'calendarClaims',
    'dailyClaims',
    'weeklyClaims',
    'tiersReached',
    'storms',
    'storks',
    'newsAnswered',
    'visitorBuffs',
    'achievementsClaimed',
  ]);
  const story = object(root['story'], '$.story', ['seen']);
  const settings = object(root['settings'], '$.settings', ['lang', 'numberFormat', 'tzOffsetMin', 'autoBuy']);
  const tw = object(root['tapWindow'], '$.tapWindow', ['start', 'count']);
  const culture = sparse(root['culture'], '$.culture', NODE_BOUNDS);
  const heroes = sparse(root['heroes'], '$.heroes', HERO_BOUNDS);
  const legacyTree = sparse(root['legacyTree'], '$.legacyTree', LEGACY_BOUNDS);
  const netsSet = int(stats['netsSet'], '$.stats.netsSet', 0, MAX_INT);
  const pysankyEarned = int(stats['pysankyEarned'], '$.stats.pysankyEarned', 0, PYSANKY_LEDGER_MAX);
  const counters: Stats = {
    taps: int(stats['taps'], '$.stats.taps', 0, MAX_INT),
    purchases: int(stats['purchases'], '$.stats.purchases', 0, MAX_INT),
    levelsBought: int(stats['levelsBought'], '$.stats.levelsBought', 0, MAX_INT),
    // Every Cossack in the army was hired: fewer hires than infantry is a crafted save (losses only lower infantry).
    hires: int(stats['hires'], '$.stats.hires', infantry, MAX_INT),
    tapIncomeSec: real(stats['tapIncomeSec'], '$.stats.tapIncomeSec', 0, MAX_INT),
    ...raidCounters(stats),
    // Every rank held was bought; every level above an arrival's free first one was bought (counters only grow).
    cultureRanks: int(stats['cultureRanks'], '$.stats.cultureRanks', sum(culture), MAX_INT),
    heroLevels: int(stats['heroLevels'], '$.stats.heroLevels', sum(heroes, 1), MAX_INT),
    // Checked against `completedVillages` below (one move per land left behind).
    resettles: int(stats['resettles'], '$.stats.resettles', 0, MAX_INT),
    regaliaEarned: int(stats['regaliaEarned'], '$.stats.regaliaEarned', 0, MAX_INT),
    legacyRanks: int(stats['legacyRanks'], '$.stats.legacyRanks', sum(legacyTree), MAX_INT),
    netsSet,
    netsHauled: int(stats['netsHauled'], '$.stats.netsHauled', 0, netsSet),
    pysankyEarned,
    pysankySpent: int(stats['pysankySpent'], '$.stats.pysankySpent', 0, pysankyEarned),
    adsRewarded: int(stats['adsRewarded'], '$.stats.adsRewarded', 0, MAX_INT),
    calendarClaims: int(stats['calendarClaims'], '$.stats.calendarClaims', 0, MAX_INT),
    dailyClaims: int(stats['dailyClaims'], '$.stats.dailyClaims', 0, MAX_INT),
    weeklyClaims: int(stats['weeklyClaims'], '$.stats.weeklyClaims', 0, MAX_INT),
    tiersReached: int(stats['tiersReached'], '$.stats.tiersReached', 0, MAX_INT),
    storms: int(stats['storms'], '$.stats.storms', 0, MAX_INT),
    storks: int(stats['storks'], '$.stats.storks', 0, MAX_INT),
    newsAnswered: int(stats['newsAnswered'], '$.stats.newsAnswered', 0, MAX_INT),
    visitorBuffs: int(stats['visitorBuffs'], '$.stats.visitorBuffs', 0, MAX_INT),
    achievementsClaimed: int(stats['achievementsClaimed'], '$.stats.achievementsClaimed', 0, MAX_INT),
  };
  const relics = relicList(root['relics'], '$.relics');
  // Every relic found came with a won raid.
  if (relics.length > counters.raidsWon) fail('range', '$.relics');
  const time = { lastSeen, maxSeen, created };
  const village = parseVillage(v, counters, time);
  const landId = village.id;
  const completedVillages = parseCompleted(root['completedVillages'], landId, time);
  if (counters.resettles !== completedVillages.length) fail('range', '$.stats.resettles');
  // The lands the kin has lived in: their beats may be seen, their raids may still be on the road.
  const lands = [...completedVillages.map((c) => c.id), landId];
  const seen = beats(story['seen'], '$.story.seen', lands);
  heroesArrived(heroes, seen);
  const tribute = object(root['tribute'], '$.tribute', ['claimedAt']);
  // Parsed before the raids: the open slot count follows the shop (the 3rd raid slot is a sink, M8-10).
  const shop = parseShop(root['shop'], maxSeen);
  const boosts = object(root['boosts'], '$.boosts', ['fairUntil', 'visitor']);
  const news = object(root['news'], '$.news', ['n', 'day']);
  const state: GameState = {
    version: STATE_VERSION,
    seed: int(root['seed'], '$.seed', 0, UINT32_MAX),
    rng: { state: int(object(root['rng'], '$.rng', ['state'])['state'], '$.rng.state', 0, UINT32_MAX) },
    time,
    currencies: {
      ducats: big(c['ducats'], '$.currencies.ducats'),
      glory: big(c['glory'], '$.currencies.glory'),
      // Regalia come only from resettling: never more held than ever earned.
      regalia: int(c['regalia'], '$.currencies.regalia', 0, counters.regaliaEarned),
      // v7: also = pysankyEarned − pysankySpent (`v7Counters`; ADR 022: a consistency check, not anti-cheat).
      pysanky: int(c['pysanky'], '$.currencies.pysanky', 0, PYSANKY_MAX),
    },
    village,
    army: { infantry },
    returnReport: parseReport(root['returnReport']),
    stats: counters,
    story: { seen },
    quests: parseQuests(root['quests'], landId, counters, maxSeen),
    raids: parseRaids(root['raids'], lands, counters, time, relics, openSlotCount({ shop })),
    relics,
    culture,
    heroes,
    tapWindow: {
      start: int(tw['start'], '$.tapWindow.start', 0, MAX_DATE_MS),
      count: int(tw['count'], '$.tapWindow.count', 0, TAP.maxPerSec),
    },
    settings: {
      lang: oneOf(settings['lang'], '$.settings.lang', LANGS),
      numberFormat: oneOf(settings['numberFormat'], '$.settings.numberFormat', NUMBER_FORMATS),
      tzOffsetMin: int(settings['tzOffsetMin'], '$.settings.tzOffsetMin', TZ_OFFSET_MIN.min, TZ_OFFSET_MIN.max),
      autoBuy: bool(settings['autoBuy'], '$.settings.autoBuy'),
    },
    legacyTree,
    completedVillages,
    // The pool piles up from the game's own time: a claim is an action (≤ lastSeen), the first one the game's start.
    tribute: { claimedAt: int(tribute['claimedAt'], '$.tribute.claimedAt', created, lastSeen) },
    daily: parseCalendar(root['daily'], maxSeen),
    ads: parseAds(root['ads'], maxSeen),
    boosts: {
      // A fair stacks up to `fairMaxSec` from an action's time (≤ maxSeen).
      fairUntil: int(
        boosts['fairUntil'],
        '$.boosts.fairUntil',
        0,
        maxSeen + ADS.placements.fair.reward.fairMaxSec * MS_PER_SEC,
      ),
      visitor: parseVisitorBoost(boosts['visitor'], maxSeen),
    },
    shop,
    purchases: parsePurchases(root['purchases'], maxSeen),
    stork: slotOf(root['stork'], '$.stork', storkSlot(maxSeen)),
    visitors: slotOf(root['visitors'], '$.visitors', visitSlot(maxSeen)),
    news: {
      n: int(news['n'], '$.news.n', 0, counters.newsAnswered),
      day: int(news['day'], '$.news.day', -1, lastDay(maxSeen)),
    },
    achievements: parseAchievements(root['achievements'], counters.achievementsClaimed),
  };
  netDucatsBound(state);
  v7Counters(state);
  v9Counters(state);
  return state;
}

/**
 * A stored net's ducats are at most its тоня's at the richest water by the state's own steady rates (M5-07, review of
 * M5-06): those rates only grow within a land (levels, Sich, relics, culture, heroes), so the rate at the set is never
 * above the one read here. A new source that can fall must revisit this bound.
 */
function netDucatsBound(state: GameState): void {
  const m = state.village.mechanic;
  if (m.kind !== 'nets') return;
  m.slots.forEach((x, i) => {
    if (x.kind !== 'idle' && x.net.ducats.gt(netBaseDucats(state, x.net.tone).mul(WATER_TOP.ducatMult)))
      fail('range', `$.village.mechanic.slots.${String(i)}.net.ducats`);
  });
}

/** `$.a.b` → `a.b` (the root stays `$`). */
const clean = (path: string): string => (path === '$' ? '$' : path.replace(/^\$\./, ''));

/** Checks a save's JSON form and builds the state from it; never throws (a typed error instead). */
export function validateState(raw: unknown): ValidateResult {
  try {
    return { ok: true, state: parse(raw) };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: { reason: e.detail.reason, path: clean(e.detail.path) } };
    return { ok: false, error: { reason: 'internal', path: '$' } };
  }
}
