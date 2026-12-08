// GameState v6 (SPEC §9.3; plan §0, M1-04, M2-22, M2-23, M3-04, M4-04, M5-06): v2 = v1 + `story` and the quest counters in
// `stats`; v3 adds `quests` and `settings.tzOffsetMin`; v4 adds `raids`, `relics` and the raid counters (ADR 012); v5
// adds the sparse `culture` and `heroes` records and their counters (ADR 013); v6 opens every land (`village` a union
// by land id with its own mechanic state), the legacy tree, the lands of the kin, the tribute, `settings.autoBuy` and
// the resettling/nets counters (ADR 018, 019) — later
// fields come with a version bump and a migration (save/migrations). Derived values (kharch, defence, tier, wind, «unlocked») are computed, never stored.
// `validateState` is the gate a save passes through: it takes the JSON form (Big values as strings), rejects anything
// it does not know, and returns a typed error instead of throwing (rules: save.md, security.md).
import { FARM, OFFLINE, SICH, START, TAP } from '../content/economy.ts';
import { SAVE_MAX_EXPONENT } from '../content/numbers.ts';
import { CULTURE_NODES, maxRankByLand, type CultureNodeId } from '../content/culture.ts';
import { LEGACY_MAX_RANK, LEGACY_NODE_IDS, type LegacyNodeId } from '../content/legacy-tree.ts';
import { TONE_IDS } from '../content/villages/velykyi-luh.ts';
import { HEROES, type HeroId } from '../content/heroes.ts';
import { CHORE_IDS, CHORES, type ChoreId, type LevelGoal } from '../content/quests.ts';
import { RAID_TIER_IDS, RAID_TIERS, RAIDS, REGIONS, regionLand, tierRank, type RegionId } from '../content/raids.ts';
import {
  RELIC_DEFS,
  RELIC_IDS,
  RELICS,
  heldOfLand,
  pityThreshold,
  relicOnTier,
  type RelicId,
} from '../content/relics.ts';
import { SICH_BUILDING_IDS, type SichBuildingId } from '../content/sich.ts';
import { STORY_BEATS, type StoryBeatId } from '../content/story.ts';
import { LANDS, landOf, type BuildingId, type BuildingIdOf, type LandDef, type VillageId } from '../content/lands.ts';
import { Big } from './big.ts';
import { createRng, type Rng } from './rng.ts';
import { chainSteps, dayAt, newQuests } from './systems/quests.ts';
import {
  netBaseDucats,
  toneOf,
  WATER_TOP,
  netsStepAt,
  type NetSlot,
  type NetsState,
  type SetNet,
} from './systems/village-mechanics/nets.ts';
import type { WindState } from './systems/village-mechanics/wind.ts';
import type { RaidLoot, RaidRoll, RaidSlot, RaidsState } from './systems/raids.ts';

export const STATE_VERSION = 6;
export const LANGS = ['uk', 'en'] as const;
export const NUMBER_FORMATS = ['words', 'short'] as const;
export const RETURN_REASONS = ['normal', 'clockBack', 'forwardJump'] as const;

export type Lang = (typeof LANGS)[number];
export type NumberFormat = (typeof NUMBER_FORMATS)[number];

/** The village mechanic state of each mechanic kind of the content (`LandDef.mechanic.kind`). */
interface MechanicStates {
  readonly wind: WindState;
  readonly nets: NetsState;
}

/**
 * The mechanic state of land `L`, derived from the land's own mechanic (M5-04 review: never a hard-coded wind). Kept in
 * core, not in `LandTypes`: a state holds `Big`, and content never imports core.
 */
export type MechanicStateOf<L extends VillageId> = MechanicStates[LandDef<L>['mechanic']['kind']];

/** The village of land `L`: its own building ids and its own mechanic state (ADR 019). */
interface LandVillageState<L extends VillageId> {
  readonly id: L;
  readonly levels: Readonly<Record<BuildingIdOf<L>, number>>;
  readonly sichLevels: Readonly<Record<SichBuildingId, number>>;
  readonly lifetimeDucats: Big;
  readonly mechanic: MechanicStateOf<L>;
}

/** The current village, discriminated by its land id (save v6: every land of the registry, ADR 019). */
export type VillageState = { readonly [L in VillageId]: LandVillageState<L> }[VillageId];

/** A land the kin has left behind (SPEC §3.6 «Землі роду»): its levels in `buildingIds`/Sich order, kept for the view (Q8). */
export interface CompletedVillage {
  readonly id: VillageId;
  readonly levels: readonly number[];
  readonly sichLevels: readonly number[];
  /** When the kin moved on from it (ms). */
  readonly bloomedAt: number;
}

/** What the player earned while away, kept until `claimReturn` (plan §0: room for the M8 doubling). */
export interface ReturnReport {
  readonly awaySec: number;
  readonly countedSec: number;
  readonly capped: boolean;
  readonly reason: (typeof RETURN_REASONS)[number];
  readonly ducats: Big;
  readonly glory: Big;
}

/** Monotone counters (SPEC §3.10: quests count from them; story `hired` reads `hires`). */
export interface Stats {
  readonly taps: number;
  /** Buy actions (one per press, whatever the amount). */
  readonly purchases: number;
  /** Farm and Sich levels bought, all told. */
  readonly levelsBought: number;
  /** Cossacks hired, all told (never lowered by losses). */
  readonly hires: number;
  /** Seconds of income earned by taps: each tap adds its income share (TAP.incomeShare). */
  readonly tapIncomeSec: number;
  /** v4: raids started, all told. */
  readonly raidsSent: number;
  /** v4: raids claimed (a raid is done when its loot is taken); raidsDone ≤ raidsSent. */
  readonly raidsDone: number;
  /** v4: claimed raids that were a success; raidsWon ≤ raidsDone. */
  readonly raidsWon: number;
  /** v5: culture ranks bought, all told; ≥ Σ ranks in `culture`. */
  readonly cultureRanks: number;
  /** v5: hero levels bought, all told (an arrival's free level 1 is not one); ≥ Σ (level − 1) in `heroes`. */
  readonly heroLevels: number;
  /** v6: moves to a new land (= `completedVillages.length`). */
  readonly resettles: number;
  /** v6: regalia ever earned; ≥ the regalia held (they come only from resettling). */
  readonly regaliaEarned: number;
  /** v6: legacy ranks bought, all told; ≥ Σ ranks in `legacyTree`. */
  readonly legacyRanks: number;
  /** v6: nets set, all told. */
  readonly netsSet: number;
  /** v6: nets hauled, all told; netsHauled ≤ netsSet. */
  readonly netsHauled: number;
}

/**
 * The active step of «Наказ кошового» (SPEC §3.10): a listed step of the land's chain (`base` = the counted stat when
 * it began, for a count goal), a generated one (its goal fixed when it began), or none left (every building at max).
 * The chain is the one of `village.id` (not stored twice). A crafted `index` pointing back at an earlier step is
 * accepted (SPEC §9.5: an export is trusted, checksum is no anti-cheat): it only replays small rewards in order.
 */
export type ChainState =
  | { readonly kind: 'listed'; readonly index: number; readonly base: number }
  | { readonly kind: 'generated'; readonly goal: LevelGoal }
  | { readonly kind: 'done' };

/** The active chore: `n` chores began before it; `claims` were claimed on the local `day` (SPEC §3.9). */
export interface ChoresState {
  readonly day: number;
  readonly n: number;
  readonly active: ChoreId;
  readonly base: number;
  readonly claims: number;
}

export interface QuestsState {
  readonly chain: ChainState;
  readonly chores: ChoresState;
}

export interface Settings {
  readonly lang: Lang;
  readonly numberFormat: NumberFormat;
  /** Local time minus UTC, in minutes (the platform writes it at start and on return, plan Q9): the quest day. */
  readonly tzOffsetMin: number;
  /** v6: «Господар» buys while the game is open (once its legacy rank is learned; plan Q5). */
  readonly autoBuy: boolean;
}

/** Time zones run from UTC−12 to UTC+14 (minutes). */
export const TZ_OFFSET_MIN = { min: -12 * 60, max: 14 * 60 } as const;

export interface GameState {
  readonly version: typeof STATE_VERSION;
  /** uint32; the new game's seed comes from the platform layer (crypto), never from the core. */
  readonly seed: number;
  readonly rng: Rng;
  /** Milliseconds (epoch). `maxSeen` ≥ `lastSeen`: the clock-cheat guard (SPEC §3.8). */
  readonly time: { readonly lastSeen: number; readonly maxSeen: number; readonly created: number };
  readonly currencies: {
    readonly ducats: Big;
    readonly glory: Big;
    readonly regalia: number;
    readonly pysanky: number;
  };
  readonly village: VillageState;
  readonly army: { readonly infantry: number };
  readonly returnReport: ReturnReport | null;
  readonly stats: Stats;
  /** Story beats already fired, in firing order (SPEC §2.5): each fires once. */
  readonly story: { readonly seen: readonly StoryBeatId[] };
  /** «Наказ кошового» and the chores (SPEC §3.10); completion is derived from `stats` and the levels. */
  readonly quests: QuestsState;
  /** v4: the raid slots, the rumour day and the relic pity (SPEC §3.4, ADR 012). */
  readonly raids: RaidsState;
  /** v4: relics found, in finding order (each kept for good). */
  readonly relics: readonly RelicId[];
  /** v5: culture ranks, sparse — a node missing is rank 0 (SPEC §3.5, ADR 013). */
  readonly culture: Readonly<Partial<Record<CultureNodeId, number>>>;
  /** v5: hero levels, sparse — a hero missing has not arrived yet; one arrives at level 1 with his beat. */
  readonly heroes: Readonly<Partial<Record<HeroId, number>>>;
  /** Taps counted in the current second (TAP.maxPerSec, plan Q8): the second's start (ms) and the count so far. */
  readonly tapWindow: { readonly start: number; readonly count: number };
  readonly settings: Settings;
  /** v6: legacy ranks, sparse — a node missing is rank 0 (SPEC §3.6, ADR 018). */
  readonly legacyTree: Readonly<Partial<Record<LegacyNodeId, number>>>;
  /** v6: the lands left behind, in road order — every land before the current one. */
  readonly completedVillages: readonly CompletedVillage[];
  /** v6: the tribute of the lands of the kin piles up from `claimedAt` (ms; plan Q7). */
  readonly tribute: { readonly claimedAt: number };
}

function zeros<K extends string>(ids: readonly K[]): Record<K, number> {
  const out: Partial<Record<K, number>> = {};
  for (const id of ids) out[id] = 0;
  // Every id of `ids` was set just above, so the partial record is complete.
  return out as Record<K, number>;
}

/**
 * The length of `raids.slots` in the v4 shape (frozen: the gate and the migration use it; content `RAIDS.maxSlots`
 * must equal it — a test checks — and changing it needs a save migration).
 */
export const V4_RAID_SLOTS = 3;

/** The length of `mechanic.slots` of a land of the nets in the v6 shape (frozen like `V4_RAID_SLOTS`; = `NETS.maxNets`). */
export const V6_NET_SLOTS = 2;

/** A new village of land `id`: every level 0, its mechanic from scratch (a new game; a resettling, M5-08). */
export function freshVillage(id: VillageId): VillageState {
  const sichLevels = zeros(SICH_BUILDING_IDS);
  switch (id) {
    case 'khortytsia':
      return {
        id,
        levels: zeros(landOf(id).buildingIds),
        sichLevels,
        lifetimeDucats: Big.ZERO,
        mechanic: { kind: 'wind', stormsSurvived: 0 },
      };
    case 'velykyi-luh':
      return {
        id,
        levels: zeros(landOf(id).buildingIds),
        sichLevels,
        lifetimeDucats: Big.ZERO,
        mechanic: {
          kind: 'nets',
          slots: Array.from({ length: V6_NET_SLOTS }, (): NetSlot => ({ kind: 'idle' })),
          catchTotal: 0,
        },
      };
  }
}

/** No raid under way: every slot idle, no rumour used, the pity at 0 (a new game and the v3 → v4 migration). */
export function freshRaids(): RaidsState {
  return { slots: Array.from({ length: V4_RAID_SLOTS }, (): RaidSlot => ({ kind: 'idle' })), rumorDay: -1, pity: 0 };
}

/** A new game at `now` (ms) with `seed` (any integer, taken as uint32). */
export function createInitialState({ seed, now }: { seed: number; now: number }): GameState {
  const s = seed >>> 0;
  const village = freshVillage('khortytsia');
  const stats: Stats = {
    taps: 0,
    purchases: 0,
    levelsBought: 0,
    hires: 0,
    tapIncomeSec: 0,
    raidsSent: 0,
    raidsDone: 0,
    raidsWon: 0,
    cultureRanks: 0,
    heroLevels: 0,
    resettles: 0,
    regaliaEarned: 0,
    legacyRanks: 0,
    netsSet: 0,
    netsHauled: 0,
  };
  return {
    version: STATE_VERSION,
    seed: s,
    rng: createRng(s),
    time: { lastSeen: now, maxSeen: now, created: now },
    currencies: { ducats: Big.from(landOf('khortytsia').start.ducats), glory: Big.ZERO, regalia: 0, pysanky: 0 },
    village,
    army: { infantry: 0 },
    returnReport: null,
    stats,
    story: { seen: [] },
    quests: newQuests({ village, stats }, s, now, START.tzOffsetMin),
    raids: freshRaids(),
    relics: [],
    culture: {},
    heroes: {},
    tapWindow: { start: now, count: 0 },
    settings: {
      lang: START.lang,
      numberFormat: START.numberFormat,
      tzOffsetMin: START.tzOffsetMin,
      autoBuy: START.autoBuy,
    },
    legacyTree: {},
    completedVillages: [],
    tribute: { claimedAt: now },
  };
}

// --- validation ------------------------------------------------------------------------------------------------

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
  const q = object(value, '$.quests', ['chain', 'chores']);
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
  const r = object(value, path, ['region', 'tier', 'startedAt', 'returnAt', 'success', 'rumor', 'loot']);
  const tier = oneOf(r['tier'], `${path}.tier`, RAID_TIER_IDS);
  const def = RAID_TIERS.find((t) => t.id === tier) ?? fail('range', `${path}.tier`);
  // A raid of this land goes to one of its regions (M5-04: another land's region is not on this board).
  const region = oneOf(r['region'], `${path}.region`, facts.regions);
  const startedAt = int(r['startedAt'], `${path}.startedAt`, time.created, time.maxSeen);
  const durMs = def.durationSec * MS_PER_SEC;
  const returnAt = int(
    r['returnAt'],
    `${path}.returnAt`,
    startedAt + Math.ceil(durMs * RAIDS.minTimeMult),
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
  return { region, tier, startedAt, returnAt, success, rumor, loot };
}

function parseRaids(
  value: unknown,
  lands: readonly VillageId[],
  stats: Stats,
  time: GameState['time'],
  relics: readonly RelicId[],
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
    // Slots past the open ones (RAIDS.slots in M3) stay idle until content opens them.
    if (i >= RAIDS.slots) fail('range', `${at}.kind`);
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
): Partial<Record<K, number>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail('type', path);
  const o = value as Obj;
  const out: Partial<Record<K, number>> = {};
  for (const k of Object.keys(o)) {
    if (FORBIDDEN.has(k)) fail('forbiddenKey', `${path}.${k}`);
    const def = known.find((d) => d.id === k);
    if (def) out[def.id] = int(o[k], `${path}.${k}`, 1, def.max);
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
  ]);
  const story = object(root['story'], '$.story', ['seen']);
  const settings = object(root['settings'], '$.settings', ['lang', 'numberFormat', 'tzOffsetMin', 'autoBuy']);
  const tw = object(root['tapWindow'], '$.tapWindow', ['start', 'count']);
  const culture = sparse(root['culture'], '$.culture', NODE_BOUNDS);
  const heroes = sparse(root['heroes'], '$.heroes', HERO_BOUNDS);
  const legacyTree = sparse(root['legacyTree'], '$.legacyTree', LEGACY_BOUNDS);
  const netsSet = int(stats['netsSet'], '$.stats.netsSet', 0, MAX_INT);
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
      pysanky: int(c['pysanky'], '$.currencies.pysanky', 0, MAX_INT),
    },
    village,
    army: { infantry },
    returnReport: parseReport(root['returnReport']),
    stats: counters,
    story: { seen },
    quests: parseQuests(root['quests'], landId, counters, maxSeen),
    raids: parseRaids(root['raids'], lands, counters, time, relics),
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
  };
  netDucatsBound(state);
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
