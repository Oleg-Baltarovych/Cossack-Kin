// Mock analytics (SPEC §13, plan M5 Q17, M5-18): the M5 events from the store's events — `village_bloom` (land),
// `village_move` (from, to, regalia), `legacy_buy` (node, rank), `tribute_claim` (lands) — no amounts of currency, no
// personal data. Dev/test only: the app wires it behind `__CK_DEBUG__` (production has none of it).
import { describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { SINKS } from '../../../src/content/monetization.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { devAnalytics, startAnalytics, trackedOf } from '../../../src/platform/analytics.ts';
import { bloomed, moved } from '../core/prestige-states.ts';

const NOW = 1_780_315_800_000;
const state = createInitialState({ seed: 1, now: NOW });

describe('trackedOf', () => {
  it('maps the M5 store events to the §13 names and props', () => {
    const s = moved(7);
    const events: GameEvent[] = [
      { type: 'StoryBeatReached', id: 'khortytsia.bloom', granted: null },
      { type: 'Resettled', from: 'khortytsia', to: 'velykyi-luh', regalia: 54 },
      { type: 'LegacyBought', id: 'glory', from: 1, to: 2 },
      { type: 'TributeClaimed', glory: Big.from(12) },
    ];
    expect(trackedOf(events, s)).toEqual([
      { name: 'village_bloom', props: { land: 'khortytsia' } },
      { name: 'village_move', props: { from: 'khortytsia', to: 'velykyi-luh', regalia: 54 } },
      { name: 'legacy_buy', props: { node: 'glory', rank: 2 } },
      { name: 'tribute_claim', props: { lands: s.completedVillages.length } },
    ]);
  });

  it('a beat that is no Bloom and grants nothing, a building bought, a net back and a replaced state track nothing', () => {
    const events: GameEvent[] = [
      { type: 'StoryBeatReached', id: 'khortytsia.shore', granted: null },
      { type: 'BuildingUpgraded', id: 'field', from: 1, to: 2 },
      { type: 'NetsReady', slot: 0 },
      { type: 'StateReplaced' },
    ];
    expect(trackedOf(events, state)).toEqual([]);
  });
});

describe('trackedOf: the M8 events of SPEC §13 (M8-16)', () => {
  const pysanky = (amount: number) => ({ currency: 'pysanky', amount }) as const;
  const ducats = { currency: 'ducats', amount: Big.from(500) } as const;

  it('ads: a watched reward is ad_rewarded, a «Без реклами» one ad_reward_skipped_noads — by placement only', () => {
    expect(
      trackedOf(
        [
          { type: 'AdRewarded', placement: 'fair', proof: 'rewarded' },
          { type: 'AdRewarded', placement: 'return', proof: 'noAds' },
        ],
        state,
      ),
    ).toEqual([
      { name: 'ad_rewarded', props: { placement: 'fair' } },
      { name: 'ad_reward_skipped_noads', props: { placement: 'return' } },
    ]);
  });

  it('the calendar is daily_claim (its step) and pysanky_earned from the calendar', () => {
    expect(trackedOf([{ type: 'CalendarClaimed', step: 2, pysanky: 6 }], state)).toEqual([
      { name: 'daily_claim', props: { step: 2 } },
      { name: 'pysanky_earned', props: { source: 'calendar', count: 6 } },
    ]);
  });

  it('quest_claim (id, kind) for the chain, the daily and the weekly quests; pysanky only when some were granted', () => {
    const events: GameEvent[] = [
      { type: 'QuestClaimed', kind: 'chain', id: 'khortytsia.field1', granted: { currency: 'pysanky', amount: 5 } },
      { type: 'DailyClaimed', i: 0, id: 'daily.taps100', granted: [ducats, pysanky(3)] },
      { type: 'WeeklyClaimed', i: 1, id: 'weekly.levels300' },
      { type: 'QuestClaimed', kind: 'chore', id: 'chore.taps50', granted: null },
    ];
    expect(trackedOf(events, state)).toEqual([
      { name: 'quest_claim', props: { id: 'khortytsia.field1', kind: 'chain' } },
      { name: 'pysanky_earned', props: { source: 'quest', count: 5 } },
      { name: 'quest_claim', props: { id: 'daily.taps100', kind: 'daily' } },
      { name: 'pysanky_earned', props: { source: 'daily', count: 3 } },
      { name: 'quest_claim', props: { id: 'weekly.levels300', kind: 'weekly' } },
      { name: 'quest_claim', props: { id: 'chore.taps50', kind: 'chore' } },
    ]);
  });

  it('pysanky_earned names every other source: bonus, chest, its double, the calendar double, the gift, a raid, a beat', () => {
    const events: GameEvent[] = [
      { type: 'DailyBonusClaimed', granted: [pysanky(4)] },
      { type: 'WeeklyChestOpened', granted: [pysanky(10), ducats] },
      { type: 'WeeklyChestDoubled', granted: [pysanky(10)] },
      { type: 'CalendarDoubled', step: 1, pysanky: 4 },
      { type: 'GiftReceived', pysanky: 5 },
      {
        type: 'RaidClaimed',
        slot: 0,
        tier: 'm5',
        region: 'samara',
        success: true,
        granted: { ducats: Big.from(1), glory: Big.from(1), pysanky: 2 },
        relic: null,
      },
      { type: 'StoryBeatReached', id: 'khortytsia.shore', granted: pysanky(7) },
      { type: 'DailyBonusClaimed', granted: [ducats] },
    ];
    expect(trackedOf(events, state)).toEqual([
      { name: 'pysanky_earned', props: { source: 'dailyBonus', count: 4 } },
      { name: 'pysanky_earned', props: { source: 'weeklyChest', count: 10 } },
      { name: 'pysanky_earned', props: { source: 'weeklyDouble', count: 10 } },
      { name: 'pysanky_earned', props: { source: 'calendarDouble', count: 4 } },
      { name: 'pysanky_earned', props: { source: 'gift', count: 5 } },
      { name: 'pysanky_earned', props: { source: 'raid', count: 2 } },
      { name: 'pysanky_earned', props: { source: 'story', count: 7 } },
    ]);
  });

  it('a Play grant is iap_completed (productId only) + pysanky_earned from the purchase; a held product earns none', () => {
    expect(
      trackedOf(
        [
          { type: 'PurchaseGranted', productId: 'basketM', pysanky: 600 },
          { type: 'PurchaseGranted', productId: 'noAds', pysanky: 0 },
        ],
        state,
      ),
    ).toEqual([
      { name: 'iap_completed', props: { productId: 'basketM' } },
      { name: 'pysanky_earned', props: { source: 'purchase', count: 600 } },
      { name: 'iap_completed', props: { productId: 'noAds' } },
    ]);
  });

  it('pysanky_spent (sink, count): a shop sink, a cosmetic set, a reroll paid in pysanky — not one an ad paid', () => {
    expect(
      trackedOf(
        [
          { type: 'SinkBought', id: 'tailwind', pysanky: 30, ducats: Big.from(9) },
          { type: 'CosmeticSetBought', set: 'khortytsia', pysanky: 120 },
          { type: 'DailyRerolled', i: 0, from: 'daily.taps100', to: 'daily.levels50' },
        ],
        state,
      ),
    ).toEqual([
      { name: 'pysanky_spent', props: { sink: 'tailwind', count: 30 } },
      { name: 'pysanky_spent', props: { sink: 'cosmetic', count: 120 } },
      { name: 'pysanky_spent', props: { sink: 'reroll', count: SINKS.reroll.limit.price } },
    ]);
    expect(
      trackedOf(
        [
          { type: 'DailyRerolled', i: 0, from: 'daily.taps100', to: 'daily.levels50' },
          { type: 'AdRewarded', placement: 'dailyReroll', proof: 'rewarded' },
        ],
        state,
      ),
    ).toEqual([{ name: 'ad_rewarded', props: { placement: 'dailyReroll' } }]);
  });

  it('the meta (M6-09): stork_caught, visitor_tapped (id), news_choice (id, answer); their pysanky and an achievement’s', () => {
    expect(
      trackedOf(
        [
          { type: 'StorkCaught', slot: 3, granted: ducats },
          { type: 'StorkCaught', slot: 4, granted: pysanky(1) },
          { type: 'VisitorTapped', slot: 5, visitor: 'chumak', until: null, granted: ducats },
          { type: 'NewsAnswered', n: 0, id: 'fairOpens', pick: 0, granted: ducats, until: null },
          { type: 'NewsAnswered', n: 1, id: 'letterWriter', pick: 1, granted: pysanky(2), until: null },
          { type: 'AchievementClaimed', id: 'taps100', pysanky: 2 },
        ],
        state,
      ),
    ).toEqual([
      { name: 'stork_caught', props: {} },
      { name: 'stork_caught', props: {} },
      { name: 'pysanky_earned', props: { source: 'stork', count: 1 } },
      { name: 'visitor_tapped', props: { id: 'chumak' } },
      { name: 'news_choice', props: { id: 'fairOpens', answer: 'a' } },
      { name: 'news_choice', props: { id: 'letterWriter', answer: 'b' } },
      { name: 'pysanky_earned', props: { source: 'news', count: 2 } },
      { name: 'pysanky_earned', props: { source: 'achievement', count: 2 } },
    ]);
  });

  it('no props carry money, a token, an order id or anything personal: only §13 keys, plain strings and counts', () => {
    const all: GameEvent[] = [
      { type: 'AdRewarded', placement: 'gift', proof: 'rewarded' },
      { type: 'AdRewarded', placement: 'gift', proof: 'noAds' },
      { type: 'GiftReceived', pysanky: 5 },
      { type: 'CalendarClaimed', step: 0, pysanky: 4 },
      { type: 'DailyClaimed', i: 0, id: 'daily.taps100', granted: [pysanky(3)] },
      { type: 'PurchaseGranted', productId: 'starter', pysanky: 300 },
      { type: 'EntitlementsChanged', noAds: true, starter: true },
      { type: 'SinkBought', id: 'offlineHour', pysanky: 40, ducats: null },
      { type: 'CosmeticSetBought', set: 'khortytsia', pysanky: 120 },
      { type: 'DailyRerolled', i: 0, from: 'daily.taps100', to: 'daily.levels50' },
    ];
    const tracked = trackedOf(all, state);
    expect(new Set(tracked.map((e) => e.name))).toEqual(
      new Set([
        'ad_rewarded',
        'ad_reward_skipped_noads',
        'pysanky_earned',
        'daily_claim',
        'quest_claim',
        'iap_completed',
        'pysanky_spent',
      ]),
    );
    const ALLOWED = new Set(['placement', 'source', 'count', 'step', 'id', 'kind', 'productId', 'sink']);
    for (const e of tracked) {
      for (const [key, value] of Object.entries(e.props)) {
        expect(ALLOWED.has(key), `${e.name}.${key}`).toBe(true);
        expect(['string', 'number'], `${e.name}.${key}`).toContain(typeof value);
      }
      expect(JSON.stringify(e.props)).not.toMatch(/token|order|price|amount|ducat|glory|currency|tz|seed/i);
    }
  });
});

describe('startAnalytics + devAnalytics', () => {
  it('a real move through the store tracks village_move once, logged for dev; nothing after stop', () => {
    const log = vi.fn();
    const analytics = devAnalytics(log);
    const s = bloomed(3);
    const store = createStore(s);
    const stop = startAnalytics(store, analytics);
    store.run((x, n) => applyPrestige(x, { type: 'resettle' }, n), s.time.lastSeen);
    const moves = analytics.tracked().filter((e) => e.name === 'village_move');
    expect(moves).toHaveLength(1);
    expect(moves[0]?.props).toMatchObject({ from: 'khortytsia', to: 'velykyi-luh' });
    expect(log).toHaveBeenCalledWith('analytics', 'village_move', moves[0]?.props);
    stop();
    store.replace(s);
    store.run((x, n) => applyPrestige(x, { type: 'resettle' }, n), s.time.lastSeen);
    expect(analytics.tracked().filter((e) => e.name === 'village_move')).toHaveLength(1);
  });
});
