// Analytics (SPEC §13; plan M5 Q17, M5-18). Until M9 a mock: `devAnalytics` only logs in dev/test and keeps what it
// tracked; the debug hook (`ui/debug/gameDebug.ts` `installGameDebug`, behind `__CK_DEBUG__`) loads it as a lazy
// chunk, so production has none of this module (`check:dist`: no logs).
// M5 tracks only the §13 events of the prestige loop, read from the store's events: `village_bloom` (land),
// `village_move` (from, to, regalia), `legacy_buy` (node, rank), `tribute_claim` (lands). No personal data and no
// currency amounts (§13). The real SDK (consent first, ADR 006) and the other §13 events come in M9.
import type { VillageId } from '../content/lands.ts';
import type { LegacyNodeId } from '../content/legacy-tree.ts';
import { STORY_BEATS } from '../content/story.ts';
import type { GameEvent } from '../core/events.ts';
import type { GameState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';

/** SPEC §13: each event's props (M5's events; the union grows with the SDK in M9). */
export interface AnalyticsEvents {
  readonly village_bloom: { readonly land: VillageId };
  readonly village_move: { readonly from: VillageId; readonly to: VillageId; readonly regalia: number };
  readonly legacy_buy: { readonly node: LegacyNodeId; readonly rank: number };
  readonly tribute_claim: { readonly lands: number };
}
export type AnalyticsName = keyof AnalyticsEvents;
export type Tracked = {
  readonly [N in AnalyticsName]: { readonly name: N; readonly props: AnalyticsEvents[N] };
}[AnalyticsName];

export interface Analytics {
  track<N extends AnalyticsName>(name: N, props: AnalyticsEvents[N]): void;
}

/** What a batch of store events tracks; `state` is the state after them. Pure. */
export function trackedOf(events: readonly GameEvent[], state: GameState): Tracked[] {
  return events.flatMap((e): Tracked[] => {
    switch (e.type) {
      case 'StoryBeatReached': {
        // A beat of trigger `bloom` is its land's Bloom. (No module-level table: a top-level `new Map` survives
        // tree-shaking, and production must carry nothing of this module.)
        const beat = STORY_BEATS.find((b) => b.id === e.id && b.trigger.kind === 'bloom');
        return beat ? [{ name: 'village_bloom', props: { land: beat.land } }] : [];
      }
      case 'Resettled':
        return [{ name: 'village_move', props: { from: e.from, to: e.to, regalia: e.regalia } }];
      case 'LegacyBought':
        return [{ name: 'legacy_buy', props: { node: e.id, rank: e.to } }];
      case 'TributeClaimed':
        return [{ name: 'tribute_claim', props: { lands: state.completedVillages.length } }];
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
