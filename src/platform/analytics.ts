// Analytics (SPEC §13; plan M5 Q17, M5-18). A mock, also in v1 (ADR 033: no analytics SDK): `devAnalytics` only logs in dev/test and keeps what it
// tracked; the debug hook (`ui/debug/gameDebug.ts` `installGameDebug`, behind `__CK_DEBUG__`) loads it as a lazy
// chunk, so production has none of this module (`check:dist`: no logs).
// M5 tracks only the §13 events of the prestige loop, read from the store's events: `village_bloom` (land),
// `village_move` (from, to, regalia), `legacy_buy` (node, rank), `tribute_claim` (lands). No personal data and no
// currency amounts (§13). M8-16 adds the §13 events the store's events carry: `ad_rewarded` /
// `ad_reward_skipped_noads` (placement), `daily_claim` (the calendar's step), `quest_claim` (id, kind — the chain, the
// chores, the daily and weekly quests), `iap_completed` (productId: no price, no token, no order id),
// `pysanky_earned` (source, count), `pysanky_spent` (sink, count). M6-09: `stork_caught`, `visitor_tapped` (id),
// `news_choice` (id, answer). The §13 events of the platform and the UI (offers
// shown, ads started/failed, the shop opened, a purchase started/failed/restored/revoked) need a production hook,
// and come with a real SDK, if one is ever decided (consent first, ADR 006).
import type { VillageId } from '../content/lands.ts';
import type { LegacyNodeId } from '../content/legacy-tree.ts';
import { SINKS, type AdPlacement, type SinkId } from '../content/monetization.ts';
import type { NewsId } from '../content/news.ts';
import type { ProductId } from '../content/products.ts';
import { STORY_BEATS } from '../content/story.ts';
import type { VisitorId } from '../content/visitors.ts';
import type { GameEvent } from '../core/events.ts';
import type { GameState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import type { Granted } from '../core/systems/reward.ts';

/** Where pysanky came from: one name per store event that credits them. */
export type PysankySource =
  | 'calendar'
  | 'calendarDouble'
  | 'daily'
  | 'dailyBonus'
  | 'weeklyChest'
  | 'weeklyDouble'
  | 'gift'
  | 'purchase'
  | 'quest'
  | 'raid'
  | 'story'
  | 'stork'
  | 'news'
  | 'achievement';

/** SPEC §13: each event's props (the union grows with the events). */
export interface AnalyticsEvents {
  readonly village_bloom: { readonly land: VillageId };
  readonly village_move: { readonly from: VillageId; readonly to: VillageId; readonly regalia: number };
  readonly legacy_buy: { readonly node: LegacyNodeId; readonly rank: number };
  readonly tribute_claim: { readonly lands: number };
  readonly ad_rewarded: { readonly placement: AdPlacement };
  readonly ad_reward_skipped_noads: { readonly placement: AdPlacement };
  readonly daily_claim: { readonly step: number };
  readonly quest_claim: { readonly id: string; readonly kind: 'chain' | 'chore' | 'daily' | 'weekly' };
  readonly iap_completed: { readonly productId: ProductId };
  readonly stork_caught: Readonly<Record<string, never>>;
  readonly visitor_tapped: { readonly id: VisitorId };
  readonly news_choice: { readonly id: NewsId; readonly answer: 'a' | 'b' };
  readonly pysanky_earned: { readonly source: PysankySource; readonly count: number };
  readonly pysanky_spent: { readonly sink: SinkId | 'cosmetic'; readonly count: number };
}
export type AnalyticsName = keyof AnalyticsEvents;
export type Tracked = {
  readonly [N in AnalyticsName]: { readonly name: N; readonly props: AnalyticsEvents[N] };
}[AnalyticsName];

export interface Analytics {
  track<N extends AnalyticsName>(name: N, props: AnalyticsEvents[N]): void;
}

const earned = (source: PysankySource, count: number): Tracked[] =>
  count > 0 ? [{ name: 'pysanky_earned', props: { source, count } }] : [];

const pysankyIn = (granted: readonly (Granted | null)[]): number =>
  granted.reduce((n, g) => (g?.currency === 'pysanky' ? n + g.amount : n), 0);

/** What a batch of store events tracks; `state` is the state after them. Pure. */
export function trackedOf(events: readonly GameEvent[], state: GameState): Tracked[] {
  // An ad's reroll comes with its `AdRewarded` in the same batch: no pysanky were spent on it.
  const adReroll = events.some((e) => e.type === 'AdRewarded' && e.placement === 'dailyReroll');
  return events.flatMap((e): Tracked[] => {
    switch (e.type) {
      case 'StoryBeatReached': {
        // A beat of trigger `bloom` is its land's Bloom. (No module-level table: a top-level `new Map` survives
        // tree-shaking, and production must carry nothing of this module.)
        const beat = STORY_BEATS.find((b) => b.id === e.id && b.trigger.kind === 'bloom');
        const bloom: Tracked[] = beat ? [{ name: 'village_bloom', props: { land: beat.land } }] : [];
        return [...bloom, ...earned('story', pysankyIn([e.granted]))];
      }
      case 'Resettled':
        return [{ name: 'village_move', props: { from: e.from, to: e.to, regalia: e.regalia } }];
      case 'LegacyBought':
        return [{ name: 'legacy_buy', props: { node: e.id, rank: e.to } }];
      case 'TributeClaimed':
        return [{ name: 'tribute_claim', props: { lands: state.completedVillages.length } }];
      case 'AdRewarded':
        return [
          {
            name: e.proof === 'rewarded' ? 'ad_rewarded' : 'ad_reward_skipped_noads',
            props: { placement: e.placement },
          },
        ];
      case 'CalendarClaimed':
        return [{ name: 'daily_claim', props: { step: e.step } }, ...earned('calendar', e.pysanky)];
      case 'CalendarDoubled':
        return earned('calendarDouble', e.pysanky);
      case 'QuestClaimed':
        return [{ name: 'quest_claim', props: { id: e.id, kind: e.kind } }, ...earned('quest', pysankyIn([e.granted]))];
      case 'DailyClaimed':
        return [{ name: 'quest_claim', props: { id: e.id, kind: 'daily' } }, ...earned('daily', pysankyIn(e.granted))];
      case 'WeeklyClaimed':
        return [{ name: 'quest_claim', props: { id: e.id, kind: 'weekly' } }];
      case 'DailyBonusClaimed':
        return earned('dailyBonus', pysankyIn(e.granted));
      case 'WeeklyChestOpened':
        return earned('weeklyChest', pysankyIn(e.granted));
      case 'WeeklyChestDoubled':
        return earned('weeklyDouble', pysankyIn(e.granted));
      case 'GiftReceived':
        return earned('gift', e.pysanky);
      case 'RaidClaimed':
        return earned('raid', e.granted.pysanky);
      case 'PurchaseGranted':
        return [{ name: 'iap_completed', props: { productId: e.productId } }, ...earned('purchase', e.pysanky)];
      case 'SinkBought':
        return [{ name: 'pysanky_spent', props: { sink: e.id, count: e.pysanky } }];
      case 'CosmeticSetBought':
        return [{ name: 'pysanky_spent', props: { sink: 'cosmetic', count: e.pysanky } }];
      case 'DailyRerolled':
        return adReroll ? [] : [{ name: 'pysanky_spent', props: { sink: 'reroll', count: SINKS.reroll.limit.price } }];
      case 'StorkCaught':
        return [{ name: 'stork_caught', props: {} }, ...earned('stork', pysankyIn([e.granted]))];
      case 'VisitorTapped':
        return [{ name: 'visitor_tapped', props: { id: e.visitor } }];
      case 'NewsAnswered':
        return [
          { name: 'news_choice', props: { id: e.id, answer: e.pick === 0 ? 'a' : 'b' } },
          ...earned('news', pysankyIn([e.granted])),
        ];
      case 'AchievementClaimed':
        return earned('achievement', e.pysanky);
      default:
        return [];
    }
  });
}

/** The dev/test mock: logs each event and keeps it (`tracked()`), sends nothing anywhere. */
export function devAnalytics(
  log: (...args: unknown[]) => void = console.info,
): Analytics & { tracked(): readonly Tracked[] } {
  const seen: Tracked[] = [];
  return {
    track(name, props) {
      // The generic pair is one member of the union by construction.
      seen.push({ name, props } as Tracked);
      log('analytics', name, props);
    },
    tracked: () => seen,
  };
}

/** Tracks the store's events through `analytics`; returns the stop function. */
export function startAnalytics(store: Pick<GameStore, 'getState' | 'onEvents'>, analytics: Analytics): () => void {
  return store.onEvents((events) => {
    for (const e of trackedOf(events, store.getState())) analytics.track(e.name, e.props);
  });
}
