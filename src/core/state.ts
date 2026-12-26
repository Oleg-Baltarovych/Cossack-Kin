// GameState v9 (SPEC §9.3; plan §0, M1-04, M2-22, M2-23, M3-04, M4-04, M5-06, M8-04): v2 = v1 + `story` and the quest counters in
// `stats`; v3 adds `quests` and `settings.tzOffsetMin`; v4 adds `raids`, `relics` and the raid counters (ADR 012); v5
// adds the sparse `culture` and `heroes` records and their counters (ADR 013); v6 opens every land (`village` a union
// by land id with its own mechanic state), the legacy tree, the lands of the kin, the tribute, `settings.autoBuy` and
// the resettling/nets counters (ADR 018, 019); v7 adds the calendar, the daily/weekly quests, the ad caps, the fair
// boost, the shop, the purchases cache, `RaidRoll.hurries` and the monetization/quest counters (ADR 022); v8 a time
// per ad placement; v9 the M6 meta — the stork's and visitors' last slots, the visitor buff, the news ledger, the
// claimed achievements and their counters (ADR 026) — later fields come with a version bump and a migration (save/migrations). Derived values (kharch, defence, tier, wind, «unlocked») are computed, never stored.
// The gate a save passes through (`validateState`) is `save/gate.ts`, loaded as its own chunk (ADR 023).
import { START } from '../content/economy.ts';
import type { CultureNodeId } from '../content/culture.ts';
import type { LegacyNodeId } from '../content/legacy-tree.ts';
import type { HeroId } from '../content/heroes.ts';
import type { ChoreId, DailyQuestId, LevelGoal, PoolNeed, WeeklyQuestId } from '../content/quests.ts';
import type { RelicId } from '../content/relics.ts';
import type { AchievementId } from '../content/meta.ts';
import type { AdPlacement, CosmeticId, CosmeticSlot, ShopItemId, SinkId } from '../content/monetization.ts';
import { SICH_BUILDING_IDS, type SichBuildingId } from '../content/sich.ts';
import type { StoryBeatId } from '../content/story.ts';
import type { VisitorId } from '../content/visitors.ts';
import { landOf, type BuildingIdOf, type LandDef, type VillageId } from '../content/lands.ts';
import { Big } from './big.ts';
import { createRng, type Rng } from './rng.ts';
import { freshDaily, freshWeekly, weekOfDay, type Triple } from './systems/daily.ts';
import { dayAt, newQuests } from './systems/quests.ts';
import type { NetSlot, NetsState } from './systems/village-mechanics/nets.ts';
import type { WindState } from './systems/village-mechanics/wind.ts';
import type { RaidSlot, RaidsState } from './systems/raids.ts';

export const STATE_VERSION = 9;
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
  /** v7: pysanky ever earned (raids, beats, quests, calendar, ads, purchases); pysanky held = earned − spent. */
  readonly pysankyEarned: number;
  /** v7: pysanky ever spent (sinks, cosmetics, rerolls). */
  readonly pysankySpent: number;
  /** v7: rewarded placements paid, all told (watched, or instant with «Без реклами»); ≥ today's `ads.total`. */
  readonly adsRewarded: number;
  /** v7: calendar days claimed, all told. */
  readonly calendarClaims: number;
  /** v7: daily quests claimed, all told. */
  readonly dailyClaims: number;
  /** v7: weekly quests ticked off, all told. */
  readonly weeklyClaims: number;
  /** v7: building tiers reached by buying (farm and Sich milestones), all told — a bulk buy over two counts two. */
  readonly tiersReached: number;
  /** v7: storms weathered in any land, all told (land 1's `stormsSurvived` starts again on a move). */
  readonly storms: number;
  /** v9: storks caught, all told. */
  readonly storks: number;
  /** v9: news answered, all told; ≥ `news.n`. */
  readonly newsAnswered: number;
  /** v9: visitor buffs taken (a visit's tap, a news buff), all told. */
  readonly visitorBuffs: number;
  /** v9: achievements claimed, all told; ≥ `achievements.length`. */
  readonly achievementsClaimed: number;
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

/**
 * v7: the 3 dailies of local `day` (SPEC §3.10): picked from `DAILY.pool`, each counted from `base`; `bonus` = the
 * all-three reward claimed; `rerolls` used today (one by ad, a few for pysanky).
 */
export interface DailyQuestsState {
  readonly day: number;
  readonly ids: Triple<DailyQuestId>;
  readonly base: Triple<number>;
  readonly claimed: Triple<boolean>;
  readonly bonus: boolean;
  readonly rerolls: { readonly ad: number; readonly pysanky: number };
}

/** v7: the 3 weeklies of `week` (from Monday); the chest opens after all three, `doubled` once by «▶ ×2». */
export interface WeeklyQuestsState {
  readonly week: number;
  readonly ids: Triple<WeeklyQuestId>;
  readonly base: Triple<number>;
  readonly claimed: Triple<boolean>;
  readonly chest: boolean;
  readonly doubled: boolean;
}

/** The chain and the chores (v3); `newQuests` builds them. */
export interface ChainAndChores {
  readonly chain: ChainState;
  readonly chores: ChoresState;
}

export interface QuestsState extends ChainAndChores {
  readonly daily: DailyQuestsState;
  readonly weekly: WeeklyQuestsState;
}

/** v7: the 7-day calendar (SPEC §3.9): the next `step` 0…6 (a missed day never resets it), the days claimed/doubled (−1 none). */
export interface CalendarState {
  readonly step: number;
  readonly claimedDay: number;
  readonly doubledDay: number;
}

/**
 * v7: rewarded ads paid on local `day` (−1 none yet): all together and by placement (sparse). v8: `at` — each
 * placement's last reward (ms, sparse; kept across midnight, the counts are not): the 30 s from the latest, the gift's
 * 2 h from its own.
 */
export interface AdsState {
  readonly day: number;
  readonly total: number;
  readonly at: Readonly<Partial<Record<AdPlacement, number>>>;
  readonly counts: Readonly<Partial<Record<AdPlacement, number>>>;
}

/** v9: a traveller's buff running until `until` (ms; an `advance` breakpoint), `doubled`: no «▶ ×2» left — taken, or a news answer's buff. */
export interface VisitorBoost {
  readonly id: VisitorId;
  readonly until: number;
  readonly doubled: boolean;
}

/** v7: the shop — items owned for good, one cosmetic worn per slot, the daily sinks bought on local `sinks.day`. */
export interface ShopState {
  readonly owned: readonly ShopItemId[];
  readonly equipped: Readonly<Partial<Record<CosmeticSlot, CosmeticId>>>;
  readonly sinks: { readonly day: number; readonly counts: Readonly<Partial<Record<SinkId, number>>> };
}

/**
 * v7: Play purchases granted (SHA-256 hex of each token, so a token grants once; ADR 021) and the entitlements Play
 * reported last — a cache for an offline start, never trusted over Play (SPEC §4.4).
 */
export interface PurchasesState {
  readonly granted: readonly string[];
  readonly cache: { readonly noAds: boolean; readonly starter: boolean; readonly checkedAt: number };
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
  /** v7: the daily calendar (SPEC §3.9). */
  readonly daily: CalendarState;
  /** v7: the rewarded-ad caps of the day (ADR 022: sparse, M6 placements need no bump). */
  readonly ads: AdsState;
  /** v7: the fair day runs until `fairUntil` (ms; an `advance` breakpoint, M8-06); v9: the visitor buff (null none). */
  readonly boosts: { readonly fairUntil: number; readonly visitor: VisitorBoost | null };
  readonly shop: ShopState;
  readonly purchases: PurchasesState;
  /** v9: the last stork slot caught (−1 none); its reward is fixed by the slot (ADR 026). */
  readonly stork: { readonly slot: number };
  /** v9: the last visit slot a buff was taken from (−1 none). */
  readonly visitors: { readonly slot: number };
  /** v9: news answered so far and the local day of the last answer (−1 none); news `n` waits until the day is past `day`. */
  readonly news: { readonly n: number; readonly day: number };
  /** v9: achievements claimed, in claiming order. */
  readonly achievements: readonly AchievementId[];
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
    pysankyEarned: 0,
    pysankySpent: 0,
    adsRewarded: 0,
    calendarClaims: 0,
    dailyClaims: 0,
    weeklyClaims: 0,
    tiersReached: 0,
    storms: 0,
    storks: 0,
    newsAnswered: 0,
    visitorBuffs: 0,
    achievementsClaimed: 0,
  };
  const day = dayAt(now, START.tzOffsetMin);
  // A new game can do nothing gated yet (no army, culture or heroes; its windmill below the storm goal — `poolNeeds`).
  const needs: readonly PoolNeed[] = [];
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
    quests: {
      ...newQuests({ village, stats }, s, now, START.tzOffsetMin),
      daily: freshDaily(s, stats, day, needs),
      weekly: freshWeekly(s, stats, weekOfDay(day), needs),
    },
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
    daily: { step: 0, claimedDay: -1, doubledDay: -1 },
    ads: { day: -1, total: 0, at: {}, counts: {} },
    boosts: { fairUntil: 0, visitor: null },
    shop: { owned: [], equipped: {}, sinks: { day: -1, counts: {} } },
    purchases: { granted: [], cache: { noAds: false, starter: false, checkedAt: 0 } },
    stork: { slot: -1 },
    visitors: { slot: -1 },
    news: { n: 0, day: -1 },
    achievements: [],
  };
}
