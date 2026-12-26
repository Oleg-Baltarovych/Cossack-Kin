// Player actions (SPEC §3.2–3.4, §3.8; plan §0, M1-10, Q8). Pure reducers: `applyAction(state, action, now)`
// first advances time to `now` (income up to the click is earned), then applies the action. A refused action leaves
// the (advanced) state as it is and adds `ActionRejected` with the reason — never a throw for a player error. An
// accepted action is followed by the story check (M2-22): a beat its trigger now meets fires in the same turn; then
// the quests finished by it report `QuestCompleted` (M2-23: only actions move levels and counters).
// Lazy action groups (ADR 020, M5-08b, M8-02): every reducer runs through one skeleton, `applyWith`. Prestige
// (`resettle`, `buyLegacy`, `claimTribute`: `applyPrestige` in systems/prestige.ts), nets (`setNets`, `haulNets`,
// `haulAllNets`: `applyNets` in systems/village-mechanics/nets-actions.ts), raids (`startRaid`, `claimRaid`,
// `claimAllRaids`: `applyRaids` in systems/raids-actions.ts) and culture/heroes (`buyCulture`, `levelHero`:
// `applyCulture` in systems/culture-actions.ts), the calendar and daily/weekly quests (`applyDaily` in
// systems/daily-actions.ts, M8-05) and the rewarded ads (`applyAds` in systems/ads.ts, M8-06) have their own reducers
// outside the start chunk — this module never
// imports them (import-guard test); their callers (lazy UI via `store.run`, bot, debug) import the reducer they need.
import type { CultureNodeId } from '../content/culture.ts';
import { FARM, SICH, TAP } from '../content/economy.ts';
import type { HeroId } from '../content/heroes.ts';
import type { LegacyNodeId } from '../content/legacy-tree.ts';
import type { AdPlacement, CosmeticId, CosmeticSetId, CosmeticSlot, SinkId } from '../content/monetization.ts';
import type { ProductId } from '../content/products.ts';
import type { RaidTierId } from '../content/raids.ts';
import type { ToneId } from '../content/villages/velykyi-luh.ts';
import { SICH_BUILDINGS, type SichBuildingId } from '../content/sich.ts';
import { landOf, type BuildingId } from '../content/lands.ts';
import { advance } from './advance.ts';
import { Big } from './big.ts';
import { bulkCost, buyCount, tier, type BuyMode } from './economy.ts';
import type { GameEvent, NewsPick, RejectReason } from './events.ts';
import type { AchievementId } from '../content/meta.ts';
import { collectModifiers, costMultOf, farmIncomeRate, sichUnlocked } from './modifiers.ts';
import { levelOf, withLevel } from './levels.ts';
import { TZ_OFFSET_MIN, type GameState, type Lang, type NumberFormat } from './state.ts';
import { creditReport } from './offline.ts';
import { canHire } from './systems/army.ts';
import { claimQuest, questCompletions, type QuestKind } from './systems/quests.ts';
import { choreSystems } from './systems/day-roll.ts';
import { checkStory } from './systems/story.ts';

/** The actions `applyAction` reduces (the start chunk's buttons). */
export type CoreAction =
  | { readonly type: 'buyBuilding'; readonly id: BuildingId; readonly mode: BuyMode }
  | { readonly type: 'buySich'; readonly id: SichBuildingId; readonly mode: BuyMode }
  | { readonly type: 'hire'; readonly n: number }
  | { readonly type: 'tap' }
  | { readonly type: 'claimReturn' }
  | { readonly type: 'claimQuest'; readonly kind: QuestKind }
  | {
      readonly type: 'setSettings';
      readonly lang?: Lang;
      readonly numberFormat?: NumberFormat;
      readonly tzOffsetMin?: number;
      /** «Господар» on or off (it buys only once its rank is learned and only while the game is open). */
      readonly autoBuy?: boolean;
    };

/**
 * The raids (SPEC §3.4; M3-05, ADR 012), reduced by `applyRaids` (systems/raids-actions.ts): `startRaid` rolls on the
 * advanced state at the effective time; `claimRaid` / `claimAllRaids` grant what was rolled. `RaidClaimed` /
 * `RelicFound` come only from here; `RaidReturned` only from time.
 */
export type RaidAction =
  /** Send a raid of `tier` (the day's board offer) from `slot` (SPEC §3.4). */
  | { readonly type: 'startRaid'; readonly slot: number; readonly tier: RaidTierId }
  /**
   * Take the loot of the returned raid in `slot` (Q9: manual). `again` («Ще раз», §0.1 П12): then start the same tier
   * from the same slot — one action; a refused start keeps the claim and says why (`RaidAgainRefused`).
   */
  | { readonly type: 'claimRaid'; readonly slot: number; readonly again?: boolean }
  /** «Забрати все» (Q17): claimRaid on every returned slot. */
  | { readonly type: 'claimAllRaids' };

/**
 * Culture and heroes (SPEC §3.5; M4-05), reduced by `applyCulture` (systems/culture-actions.ts); `CultureBought` /
 * `HeroLevelled` come only from here.
 */
export type CultureAction =
  /** Learn one rank of a culture node (SPEC §3.5; M4-05). */
  | { readonly type: 'buyCulture'; readonly id: CultureNodeId }
  /** Raise a hero who came, by the shared ×1/×10/×25/Max picker (SPEC §3.5; M4-05). */
  | { readonly type: 'levelHero'; readonly id: HeroId; readonly mode: BuyMode };

/** The actions of the land's prestige (SPEC §3.6; M5-08), reduced by `applyPrestige` (systems/prestige.ts). */
export type PrestigeAction =
  /** «Переселитися» to the next land. */
  | { readonly type: 'resettle' }
  /** One rank of a legacy node, for regalia. */
  | { readonly type: 'buyLegacy'; readonly id: LegacyNodeId }
  /** «Забрати» the tribute of the lands of the kin. */
  | { readonly type: 'claimTribute' };

/** The nets of land 2 (SPEC §3.7; M5-07), reduced by `applyNets` (systems/village-mechanics/nets-actions.ts). */
export type NetsAction =
  /** Set a net of `tone` in `slot`. */
  | { readonly type: 'setNets'; readonly slot: number; readonly tone: ToneId }
  /** Haul the ready net in `slot`. */
  | { readonly type: 'haulNets'; readonly slot: number }
  /** «Витягти все» (M5-21): haul every ready net, in slot order. */
  | { readonly type: 'haulAllNets' };

/**
 * The calendar and the daily/weekly quests (SPEC §3.9, §3.10; M8-05), reduced by `applyDaily`
 * (systems/daily-actions.ts). `i` is the quest's place 0…2 in today's (this week's) set.
 */
export type DailyAction =
  /** Take today's step of the 7-day calendar. */
  | { readonly type: 'claimCalendar' }
  /** Claim the finished daily quest `i`. */
  | { readonly type: 'claimDaily'; readonly i: number }
  /** Claim the reward for all three dailies. */
  | { readonly type: 'claimDailyBonus' }
  /** Tick off the finished weekly quest `i`. */
  | { readonly type: 'claimWeekly'; readonly i: number }
  /** Open the weekly chest (all three ticked off). */
  | { readonly type: 'claimWeeklyChest' }
  /** Swap daily quest `i` for another, for pysanky (the ad reroll is the `dailyReroll` placement, M8-06). */
  | { readonly type: 'rerollDaily'; readonly i: number; readonly pay: 'pysanky' };

/**
 * How a rewarded placement was earned (SPEC §4.3, ADR 021): `rewarded` only after the ad SDK's reward callback,
 * `noAds` only while «Без реклами» is live — the reducer checks it against the entitlement the platform passes in,
 * never against the save's cache.
 */
export type AdProof = 'rewarded' | 'noAds';

/**
 * Rewarded ads (SPEC §4.3; M8-06), reduced by `applyAds` (systems/ads.ts). `ref` names what the placement acts on: the
 * raid slot (`raidHurry` — «Швидше», `raidDouble` — «Забрати ×2»), the daily quest's place 0…2 (`dailyReroll`), the
 * stork's or the visit's slot, the news with the answer chosen (`newsRef`);
 * the other placements take none (the return window's ×2 is the `return` placement).
 */
export type AdAction =
  | {
      readonly type: 'adReward';
      readonly placement: AdPlacement;
      readonly ref?: number;
      readonly proof: AdProof;
      /**
       * The game time the show began (review M6-08): a placement with a window (the stork, the visitor, the news) judges
       * it then, so an ad offered inside and finished after still pays. Taken only ≤ the action's time and within
       * `ADS.showLimitSec` of it; else (or absent) the action's time.
       */
      readonly shownAt?: number;
    }
  /** «Забрати все ×2» (Q14): every returned raid ×2, each counted as a `raidDouble`; «Без реклами» only. */
  | { readonly type: 'claimAllRaidsDouble'; readonly proof: 'noAds' };

/** The pysanky sinks the shop sells (the daily reroll for pysanky is `rerollDaily`). */
export type ShopSinkId = Exclude<SinkId, 'reroll'>;

/**
 * The shop (SPEC §4.2, §4.4; M8-10), reduced by `applyShop` (systems/shop.ts). `grantPurchase` and `setEntitlements`
 * come only from the platform's store (Play's answer, ADR 021), never from a button; `tokenHash` is the SHA-256 of the
 * purchase token in lowercase hex.
 */
export type ShopAction =
  /** Buy a sink for pysanky: the 3rd raid slot, the next offline hour, «Попутний вітер». */
  | { readonly type: 'buySink'; readonly id: ShopSinkId }
  /** Buy a land's cosmetic set for pysanky. */
  | { readonly type: 'buyCosmetic'; readonly set: CosmeticSetId }
  /** Wear an owned cosmetic in its slot, or take the slot's off (`id` null). */
  | { readonly type: 'equipCosmetic'; readonly slot: CosmeticSlot; readonly id: CosmeticId | null }
  /**
   * A Play purchase in state PURCHASED: granted once per token hash (then the platform saves, then finishes). Only an
   * unacknowledged one is new: an acknowledged one brings back its entitlements (and their cosmetics), never pysanky.
   */
  | {
      readonly type: 'grantPurchase';
      readonly productId: ProductId;
      readonly tokenHash: string;
      /** Play has acknowledged / consumed it (`finish` ran): already paid out — a restore, rights only. */
      readonly acknowledged: boolean;
    }
  /** The entitlements Play reported now (at start, on «Відновити покупки»): the save's cache. */
  | { readonly type: 'setEntitlements'; readonly noAds: boolean; readonly starter: boolean };

/**
 * The meta of the world (SPEC §2.6, §3.3, §3.9; M6-08, M6-09), reduced by `applyMeta` (systems/meta-actions.ts).
 */
export type MetaAction =
  /** A tap on the stork of `slot` (`storkSlot`). */
  | { readonly type: 'catchStork'; readonly slot: number }
  /** A tap on the visitor of visit slot `slot` (`visitSlot`). */
  | { readonly type: 'tapVisitor'; readonly slot: number }
  /** Answer the waiting news `n` (`state.news.n`) with its answer `pick`. */
  | { readonly type: 'answerNews'; readonly n: number; readonly pick: NewsPick }
  /** Take the pysanky of a reached achievement. */
  | { readonly type: 'claimAchievement'; readonly id: AchievementId };

/** Every player action (one union for `ActionRejected`, analytics and tests; each group has its own reducer). */
export type Action =
  | CoreAction
  | RaidAction
  | CultureAction
  | PrestigeAction
  | NetsAction
  | DailyAction
  | AdAction
  | ShopAction
  | MetaAction;

export interface ActionResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

const MS_PER_SEC = 1000;
const FARM_MILESTONES = FARM.milestones.map((m) => m.level);

/** What one action does to the advanced state at its time `at`: a result, a refusal, or `null` (ignored silently). */
export type ActionStep = (s: GameState, at: number) => ActionResult | RejectReason | null;

function buyBuilding(
  s: GameState,
  a: Extract<CoreAction, { type: 'buyBuilding' }>,
  now: number,
): ActionResult | RejectReason {
  const village = landOf(s.village.id);
  const b = village.buildings.find((x) => x.id === a.id);
  if (!b) return 'locked';
  const level = levelOf(s.village, b.id);
  if (level >= FARM.levelMax) return 'max';
  const mods = collectModifiers(s, now);
  // The korobeinyk's cut (M6-08) prices the whole purchase of the cheapest building.
  const mult = costMultOf(mods, b.id);
  const n = buyCount(b, level, s.currencies.ducats, village.scale, FARM.levelMax, a.mode, mult);
  if (n === 0) return 'ducats';
  const to = level + n;
  const events: GameEvent[] = [{ type: 'BuildingUpgraded', id: b.id, from: level, to }];
  const newTier = tier(to, FARM_MILESTONES);
  if (newTier > tier(level, FARM_MILESTONES))
    events.push({ type: 'TierReached', zone: 'farm', id: b.id, tier: newTier });
  return {
    state: {
      ...s,
      currencies: {
        ...s.currencies,
        ducats: s.currencies.ducats.sub(bulkCost(b, level, n, village.scale, mult)),
      },
      village: withLevel(s.village, b.id, to),
      stats: {
        ...s.stats,
        purchases: s.stats.purchases + 1,
        levelsBought: s.stats.levelsBought + n,
        tiersReached: s.stats.tiersReached + newTier - tier(level, FARM_MILESTONES),
      },
    },
    events,
  };
}

function buySich(s: GameState, a: Extract<CoreAction, { type: 'buySich' }>): ActionResult | RejectReason {
  const b = SICH_BUILDINGS.find((x) => x.id === a.id);
  if (!b || !sichUnlocked(b, s)) return 'locked';
  const level = s.village.sichLevels[a.id];
  if (level >= SICH.levelMax) return 'max';
  const scale = landOf(s.village.id).gloryScale;
  const n = buyCount(b, level, s.currencies.glory, scale, SICH.levelMax, a.mode);
  if (n === 0) return 'glory';
  const to = level + n;
  const events: GameEvent[] = [{ type: 'SichUpgraded', id: a.id, from: level, to }];
  const newTier = tier(to, SICH.milestones);
  if (newTier > tier(level, SICH.milestones))
    events.push({ type: 'TierReached', zone: 'sich', id: a.id, tier: newTier });
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, glory: s.currencies.glory.sub(bulkCost(b, level, n, scale)) },
      village: { ...s.village, sichLevels: { ...s.village.sichLevels, [a.id]: to } },
      stats: {
        ...s.stats,
        purchases: s.stats.purchases + 1,
        levelsBought: s.stats.levelsBought + n,
        tiersReached: s.stats.tiersReached + newTier - tier(level, SICH.milestones),
      },
    },
    events,
  };
}

function hire(s: GameState, a: Extract<CoreAction, { type: 'hire' }>, now: number): ActionResult | RejectReason {
  const check = canHire(s, a.n, now);
  if (!check.ok) return check.reason;
  const total = s.army.infantry + a.n;
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, ducats: s.currencies.ducats.sub(check.cost) },
      army: { infantry: total },
      stats: { ...s.stats, hires: s.stats.hires + a.n },
    },
    events: [{ type: 'CossackHired', n: a.n, total }],
  };
}

/** A tap; `null` when this second's taps are used up (ignored silently, plan Q8). */
function tap(s: GameState, now: number): ActionResult | null {
  const fresh = now - s.tapWindow.start >= MS_PER_SEC || now < s.tapWindow.start;
  const second = fresh ? { start: now, count: 0 } : s.tapWindow;
  if (second.count >= TAP.maxPerSec) return null;
  const village = landOf(s.village.id);
  const income = farmIncomeRate(s, collectModifiers(s, now));
  const amount = Big.max(Big.from(village.scale * TAP.minScaleMult), income.mul(TAP.incomeShare));
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, ducats: s.currencies.ducats.add(amount) },
      village: { ...s.village, lifetimeDucats: s.village.lifetimeDucats.add(amount) },
      stats: { ...s.stats, taps: s.stats.taps + 1, tapIncomeSec: s.stats.tapIncomeSec + TAP.incomeShare },
      tapWindow: { start: second.start, count: second.count + 1 },
    },
    events: [{ type: 'Tapped', amount }],
  };
}

function claimReturn(s: GameState): ActionResult | RejectReason {
  return s.returnReport ? creditReport(s) : 'noReport';
}

/** A time zone outside UTC−12…+14 or not whole minutes is refused ('range' — the platform's bug, not the player's). */
function setSettings(s: GameState, a: Extract<CoreAction, { type: 'setSettings' }>): ActionResult | RejectReason {
  const tz = a.tzOffsetMin ?? s.settings.tzOffsetMin;
  if (!Number.isInteger(tz) || tz < TZ_OFFSET_MIN.min || tz > TZ_OFFSET_MIN.max) return 'range';
  return {
    state: {
      ...s,
      settings: {
        ...s.settings,
        lang: a.lang ?? s.settings.lang,
        numberFormat: a.numberFormat ?? s.settings.numberFormat,
        tzOffsetMin: tz,
        autoBuy: a.autoBuy ?? s.settings.autoBuy,
      },
    },
    events: [],
  };
}

/**
 * The one skeleton of every action group (ADR 020): advances to `now`, then runs `act` on the advanced state at its
 * time. A refusal is exactly `advance(state, now)` + `ActionRejected` naming `type`: the state is the one advanced to
 * `now` (income, wind, raid returns), with nothing of the action in it — no RNG draw, no slot change. An accepted action
 * is followed by the story check and the quests it finished.
 */
export function applyWith(state: GameState, now: number, type: Action['type'], act: ActionStep): ActionResult {
  const advanced = advance(state, now);
  const s = advanced.state;
  const before = advanced.events;
  // The action's time never runs behind `lastSeen` (a clock set back, or a non-finite `now`): otherwise every step back
  // would open a fresh tap second (M2-22 review). After `advance`, lastSeen = max(lastSeen, now).
  const result = act(s, s.time.lastSeen);
  if (result === null) return advanced;
  if (typeof result === 'string')
    return { state: s, events: [...before, { type: 'ActionRejected', action: type, reason: result }] };
  const story = checkStory(result.state);
  const quests = questCompletions(s, story.state);
  return { state: story.state, events: [...before, ...result.events, ...story.events, ...quests] };
}

/** Applies a start-chunk action at `now` (through `applyWith`). */
export function applyAction(state: GameState, action: CoreAction, now: number): ActionResult {
  return applyWith(state, now, action.type, (s, at) => {
    switch (action.type) {
      case 'buyBuilding':
        return buyBuilding(s, action, at);
      case 'buySich':
        return buySich(s, action);
      case 'hire':
        return hire(s, action, at);
      case 'tap':
        return tap(s, at);
      case 'claimReturn':
        return claimReturn(s);
      case 'claimQuest':
        return claimQuest(s, action.kind, choreSystems(s));
      case 'setSettings':
        return setSettings(s, action);
    }
  });
}
