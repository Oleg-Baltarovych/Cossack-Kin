// Mock analytics (SPEC §13, plan M5 Q17, M5-18): the M5 events from the store's events — `village_bloom` (land),
// `village_move` (from, to, regalia), `legacy_buy` (node, rank), `tribute_claim` (lands) — no amounts of currency, no
// personal data. Dev/test only: the app wires it behind `__CK_DEBUG__` (production has none of it).
import { describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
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

  it('everything else (another beat, a purchase, nets, raids) tracks nothing in M5', () => {
    const events: GameEvent[] = [
      { type: 'StoryBeatReached', id: 'khortytsia.shore', granted: null },
      { type: 'BuildingUpgraded', id: 'field', from: 1, to: 2 },
      { type: 'NetsReady', slot: 0 },
      { type: 'StateReplaced' },
    ];
    expect(trackedOf(events, state)).toEqual([]);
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
