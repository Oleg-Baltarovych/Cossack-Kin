// Domain events (SPEC §9.2; plan §0): a discriminated union of plain data. The core returns them with every state
// change; the store forwards them to render and audio, which react but never write state. Grows with M1-11/12.
import type { CultureNodeId } from '../content/culture.ts';
import type { HeroId } from '../content/heroes.ts';
import type { SichBuildingId } from '../content/sich.ts';
import type { StoryBeatId } from '../content/story.ts';
import type { RaidTierId, RegionId } from '../content/raids.ts';
import type { RelicId } from '../content/relics.ts';
import type { WeatherId } from '../content/meta-time.ts';
import type { WindLevel } from '../content/villages/khortytsia.ts';
import type { AchievementId } from '../content/meta.ts';
import type { NewsId } from '../content/news.ts';
import type { ToneId, WaterLevel } from '../content/villages/velykyi-luh.ts';
import type { VisitorId } from '../content/visitors.ts';
import type { Big } from './big.ts';
import type { BuildingId, VillageId } from '../content/lands.ts';
import type { LegacyNodeId } from '../content/legacy-tree.ts';
import type { AdPlacement, CosmeticId, CosmeticSetId, CosmeticSlot, SinkId } from '../content/monetization.ts';
import type { ProductId } from '../content/products.ts';
import type { DailyQuestId, WeeklyQuestId } from '../content/quests.ts';
import type { ReturnReport } from './state.ts';
import type { QuestId, QuestKind } from './systems/quests.ts';
import type { Granted } from './systems/reward.ts';

/** The currencies a raid claim credited. */
export interface RaidGranted {
  readonly ducats: Big;
  readonly glory: Big;
  readonly pysanky: number;
}

/** Why an action did nothing (the UI explains it; the state is `advance(s, now).state` — nothing else changes). */
export type RejectReason =
  | 'ducats'
  | 'glory'
  | 'locked'
  | 'max'
  | 'kharch'
  | 'count'
  | 'noReport'
  | 'notDone'
  | 'range'
  /** buyCulture: the node's prerequisites (a node of the row above at rank ≥ 1, or both for the top) do not hold. */
  | 'prereq'
  /** startRaid: the slot is running or returned (claim it first). */
  | 'slotBusy'
  /** startRaid: ArmyPower < minPowerShare × P. */
  | 'power'
  /** claimRaid / claimAllRaids: nothing returned in the slot (idle or still on its way). */
  | 'notReturned'
  /**
   * haulNets: no net back in the slot (idle or still in the water); haulAllNets: no net back in any slot;
   * claimTribute: nothing piled up yet; answerNews: the next news waits for its day.
   */
  | 'notReady'
  /** buyLegacy: fewer regalia than the rank's price. */
  | 'regalia'
  /** resettle: the land has not bloomed. */
  | 'notBloomed'
  /** resettle: no next land in the build (Q9: after land 2 in the MVP). */
  | 'noNextLand'
  /** claimCalendar: the calendar opens on the game's 2nd day (Q11). */
  | 'notToday'
  /** claimCalendar / claimDaily / claimWeekly / the bonus / the chest: already taken in this day (week); rerollDaily: a claimed quest. */
  | 'claimed'
  /** rerollDaily: the day's rerolls of this kind are used up. */
  | 'cap'
  /** rerollDaily: fewer pysanky than the price. */
  | 'pysanky'
  /** rerollDaily: the quest is done — claim it instead. */
  | 'done'
  /** adReward: under 30 s since the last watched ad, the gift's 2 h, or the clock behind the last ad (M8-06). */
  | 'cooldown'
  /** adReward: a «Без реклами» proof without the live entitlement the platform passed in (ADR 021). */
  | 'proof'
  /**
   * adReward `fair`: the fair day is already stacked to `fairMaxSec` ahead; buySink `offlineHour`: the offline cap is
   * at its 24-h ceiling already — a rank would add nothing (SPEC §3.8).
   */
  | 'full'
  /** adReward `raidDouble`: the raid brought no ducats nor glory — nothing to double. */
  | 'nothing'
  /** catchStork: no stork of that slot in the air at the action's time (M6-08). */
  | 'notFlying'
  /** catchStork: that slot's stork is caught already. */
  | 'caught'
  /** tapVisitor: no visit of that slot on screen at the action's time (none, another slot, or at night). */
  | 'notVisiting'
  /** answerNews: news `n` is not the one waiting (answered already). */
  | 'stale';

/** Which of a news item's two answers. */
export type NewsPick = 0 | 1;

export type GameEvent =
  /** The wind changed at time `at` (ms). */
  | { readonly type: 'WindChanged'; readonly at: number; readonly from: WindLevel; readonly to: WindLevel }
  /** The weather changed at `at` (ms): from time, render and audio only (M6-07, ADR 026). */
  | { readonly type: 'WeatherChanged'; readonly at: number; readonly from: WeatherId; readonly to: WeatherId }
  /** The water of land 2 changed at `at` (ms): from time, or a haul that opened the flood (render only, M5-07). */
  | { readonly type: 'WaterChanged'; readonly at: number; readonly from: WaterLevel; readonly to: WaterLevel }
  /** A net was set (action only); catch and ducats are fixed now and paid on the haul. */
  | {
      readonly type: 'NetsSet';
      readonly slot: number;
      readonly tone: ToneId;
      readonly until: number;
      readonly catch: number;
      readonly ducats: Big;
    }
  /** A net is back (from time: a tick, an absence, a load), once per net. */
  | { readonly type: 'NetsReady'; readonly slot: number }
  /** A ready net was hauled (action only): exactly what was fixed at the set. */
  | {
      readonly type: 'NetsHauled';
      readonly slot: number;
      readonly tone: ToneId;
      readonly catch: number;
      readonly ducats: Big;
    }
  | { readonly type: 'BuildingUpgraded'; readonly id: BuildingId; readonly from: number; readonly to: number }
  | { readonly type: 'SichUpgraded'; readonly id: SichBuildingId; readonly from: number; readonly to: number }
  /** A building reached a new visual tier (a milestone). */
  | {
      readonly type: 'TierReached';
      readonly zone: 'farm' | 'sich';
      readonly id: BuildingId | SichBuildingId;
      readonly tier: number;
    }
  | { readonly type: 'CossackHired'; readonly n: number; readonly total: number }
  | { readonly type: 'Tapped'; readonly amount: Big }
  | { readonly type: 'ReturnClaimed'; readonly ducats: Big; readonly glory: Big }
  /** The player came back: the absence was counted into `report` (waiting for claimReturn). */
  | { readonly type: 'OfflineApplied'; readonly report: ReturnReport }
  /** A story beat fired (once); its reward, if any, is already credited (SPEC §2.5). */
  | { readonly type: 'StoryBeatReached'; readonly id: StoryBeatId; readonly granted: Granted | null }
  /** A hero arrived at level 1 with his story beat (right after its StoryBeatReached; may come from time — M4-04). */
  | { readonly type: 'HeroJoined'; readonly id: HeroId }
  /** A culture rank was learnt (from the buyCulture action only: one rank, `to` = `from` + 1). */
  | { readonly type: 'CultureBought'; readonly id: CultureNodeId; readonly from: number; readonly to: number }
  /** A hero was levelled (from the levelHero action only). */
  | { readonly type: 'HeroLevelled'; readonly id: HeroId; readonly from: number; readonly to: number }
  /** A quest's goal was reached (once per quest); its reward waits for `claimQuest` (SPEC §3.10). */
  | { readonly type: 'QuestCompleted'; readonly kind: QuestKind; readonly id: QuestId }
  /** A finished quest was claimed; `granted` is null for a chore past the day's reward limit. */
  | { readonly type: 'QuestClaimed'; readonly kind: QuestKind; readonly id: QuestId; readonly granted: Granted | null }
  /** A raid left (from the startRaid action only); its result stays hidden until the claim (§0.1 П4). */
  | {
      readonly type: 'RaidStarted';
      readonly slot: number;
      readonly region: RegionId;
      readonly tier: RaidTierId;
      readonly returnAt: number;
    }
  /** A raid came back (from time: a tick, an absence, a load), exactly once per raid (ADR 012). */
  | { readonly type: 'RaidReturned'; readonly slot: number; readonly region: RegionId; readonly success: boolean }
  /** A returned raid was claimed (action only): `granted` is exactly what was rolled at the start. */
  | {
      readonly type: 'RaidClaimed';
      readonly slot: number;
      /** The raid claimed (the chest window names it; the slot is idle by the time the event arrives — M3-12). */
      readonly tier: RaidTierId;
      readonly region: RegionId;
      readonly success: boolean;
      readonly granted: RaidGranted;
      readonly relic: RelicId | null;
    }
  /** «Ще раз» claimed the raid but could not start it again (the claim stands; action only). */
  | {
      readonly type: 'RaidAgainRefused';
      readonly slot: number;
      readonly tier: RaidTierId;
      readonly reason: 'range' | 'slotBusy' | 'power';
    }
  /** A relic joined the collection (with its RaidClaimed; action only). */
  | { readonly type: 'RelicFound'; readonly id: RelicId }
  /** The kin moved on to land `to` (from the resettle action only), with the regalia of the land left. */
  | { readonly type: 'Resettled'; readonly from: VillageId; readonly to: VillageId; readonly regalia: number }
  /** A legacy rank was bought (action only: one rank, `to` = `from` + 1). */
  | { readonly type: 'LegacyBought'; readonly id: LegacyNodeId; readonly from: number; readonly to: number }
  /** The tribute of the lands of the kin was paid in (claimTribute, or first on resettling). */
  | { readonly type: 'TributeClaimed'; readonly glory: Big }
  /** The calendar's step `step` was taken (action only, M8-05): `pysanky` credited. */
  | { readonly type: 'CalendarClaimed'; readonly step: number; readonly pysanky: number }
  /** A daily quest was claimed (action only): its reward, as credited. */
  | {
      readonly type: 'DailyClaimed';
      readonly i: number;
      readonly id: DailyQuestId;
      readonly granted: readonly Granted[];
    }
  /** The all-three daily reward was claimed (action only). */
  | { readonly type: 'DailyBonusClaimed'; readonly granted: readonly Granted[] }
  /** A daily quest was swapped (action only): `from` → `to` in place `i`. */
  | { readonly type: 'DailyRerolled'; readonly i: number; readonly from: DailyQuestId; readonly to: DailyQuestId }
  /** A weekly quest was ticked off (action only; it pays nothing itself). */
  | { readonly type: 'WeeklyClaimed'; readonly i: number; readonly id: WeeklyQuestId }
  /** The weekly chest was opened (action only): what it credited. */
  | { readonly type: 'WeeklyChestOpened'; readonly granted: readonly Granted[] }
  /** A rewarded placement paid (action only, M8-06): after the SDK's `rewarded`, or at once with «Без реклами». */
  | { readonly type: 'AdRewarded'; readonly placement: AdPlacement; readonly proof: 'rewarded' | 'noAds' }
  /** The fair day runs until `until` (ms; the ad action only — it stacks up to `fairMaxSec` ahead). */
  | { readonly type: 'FairStarted'; readonly until: number }
  /** The fair day ended at `at` (from time; render only — `advance` cut the income there). */
  | { readonly type: 'FairEnded'; readonly at: number }
  /** «Швидше» (ad action only): the raid in `slot` now comes back at `returnAt`, hurried `hurries` times. */
  | { readonly type: 'RaidHurried'; readonly slot: number; readonly returnAt: number; readonly hurries: number }
  /** The calendar's claimed `step` paid once more (ad action only): `pysanky` credited. */
  | { readonly type: 'CalendarDoubled'; readonly step: number; readonly pysanky: number }
  /** The weekly chest granted once more (ad action only): what it credited. */
  | { readonly type: 'WeeklyChestDoubled'; readonly granted: readonly Granted[] }
  /** «Дарунок» (ad action only): `pysanky` credited. */
  | { readonly type: 'GiftReceived'; readonly pysanky: number }
  /** A pysanky sink was bought (action only, M8-10): its price; `ducats` credited by «Попутний вітер», else null. */
  | { readonly type: 'SinkBought'; readonly id: SinkId; readonly pysanky: number; readonly ducats: Big | null }
  /** A land's cosmetic set was bought for `pysanky` (action only); every item of it is owned now. */
  | { readonly type: 'CosmeticSetBought'; readonly set: CosmeticSetId; readonly pysanky: number }
  /** What `slot` wears changed (an action, or the starter set taken away with its entitlement): `id` null = nothing. */
  | { readonly type: 'CosmeticChanged'; readonly slot: CosmeticSlot; readonly id: CosmeticId | null }
  /** A Play purchase was granted (once per token): `pysanky` as credited (0 for a product already held). */
  | { readonly type: 'PurchaseGranted'; readonly productId: ProductId; readonly pysanky: number }
  /** The cached entitlements changed (`setEntitlements`, or a granted «Без реклами»/starter pack). */
  | { readonly type: 'EntitlementsChanged'; readonly noAds: boolean; readonly starter: boolean }
  /** A stork was caught (action only, M6-08): its reward, fixed by the slot (ADR 026). */
  | { readonly type: 'StorkCaught'; readonly slot: number; readonly granted: Granted }
  /** «▶ 10 хв» (ad action only): the income catch of `slot` topped up by `granted`. */
  | { readonly type: 'StorkToppedUp'; readonly slot: number; readonly granted: Granted }
  /** A visitor was tapped (action only): a buff until `until` (null: paid at once, `granted`). */
  | {
      readonly type: 'VisitorTapped';
      readonly slot: number;
      readonly visitor: VisitorId;
      readonly until: number | null;
      readonly granted: Granted | null;
    }
  /** «▶ ×2 тривалість» (ad action only): the visitor buff now runs until `until`. */
  | { readonly type: 'VisitorBuffDoubled'; readonly id: VisitorId; readonly until: number }
  /** The visitor buff ended at `at` (from time; `advance` cut the rates there). */
  | { readonly type: 'VisitorBuffEnded'; readonly at: number; readonly id: VisitorId }
  /**
   * News `n` (the item `id`) was answered (action only, M6-09): `granted` as credited, or a buff until `until`; with
   * «▶ ×2» both are the doubled ones.
   */
  | {
      readonly type: 'NewsAnswered';
      readonly n: number;
      readonly id: NewsId;
      readonly pick: NewsPick;
      readonly granted: Granted | null;
      readonly until: number | null;
    }
  /** An achievement was claimed (action only, M6-09): `pysanky` credited. */
  | { readonly type: 'AchievementClaimed'; readonly id: AchievementId; readonly pysanky: number }
  | { readonly type: 'ActionRejected'; readonly action: string; readonly reason: RejectReason }
  /** The whole state was replaced (a loaded save or a reset): listeners re-read it from scratch. */
  | { readonly type: 'StateReplaced' };
