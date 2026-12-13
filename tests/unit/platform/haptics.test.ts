// Vibration (plan M4.5 UI-04, SPEC §6.7 Q10): on by default, only on the player's actions — one pulse per batch of
// events, a short one on a purchase, a longer one on «Забрати»; never from an absence or a replaced state; gated by
// `prefs.vibration`; web `navigator.vibrate` where there is one, a no-op elsewhere.
import { describe, expect, it } from 'vitest';
import { HAPTICS } from '../../../src/content/juice.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import {
  canVibrate,
  hapticOf,
  webHaptics,
  type HapticKind,
  type Haptics,
  type VibrateNavigator,
} from '../../../src/platform/haptics.ts';
import { startHaptics } from '../../../src/platform/lifecycle.ts';
import { moved } from '../core/prestige-states.ts';
import { applyAds } from '../../../src/core/systems/ads.ts';
import { applyDaily } from '../../../src/core/systems/daily-actions.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';

const NOW = 1_780_315_800_000;

const bought: GameEvent = { type: 'BuildingUpgraded', id: 'field', from: 1, to: 2 };
const hired: GameEvent = { type: 'CossackHired', n: 1, total: 1 };
const returned: GameEvent = { type: 'ReturnClaimed', ducats: Big.from(5), glory: Big.ZERO };
const tapped: GameEvent = { type: 'Tapped', amount: Big.from(1) };

describe('hapticOf', () => {
  it('a purchase is «buy», a claim is «claim» and wins in a batch with both', () => {
    expect(hapticOf([bought])).toBe('buy');
    expect(hapticOf([hired, bought])).toBe('buy');
    expect(hapticOf([returned])).toBe('claim');
    expect(hapticOf([bought, returned])).toBe('claim');
  });

  it('resettling is a claim (M5-15: the move pays the regalia out), as «Забрати» is', () => {
    expect(hapticOf([{ type: 'Resettled', from: 'khortytsia', to: 'velykyi-luh', regalia: 54 }])).toBe('claim');
  });

  it('a legacy rank is a purchase, the tribute a claim (M5-16), as a culture rank and «Забрати» are', () => {
    expect(hapticOf([{ type: 'LegacyBought', id: 'glory', from: 0, to: 1 }])).toBe('buy');
    expect(hapticOf([{ type: 'TributeClaimed', glory: Big.from(12) }])).toBe('claim');
  });

  it('hauling a net is a claim (M5-17), as «Забрати» is; setting one and a net coming back full are not', () => {
    const ducats = Big.from(40);
    expect(hapticOf([{ type: 'NetsHauled', slot: 0, tone: 'h1', catch: 2, ducats }])).toBe('claim');
    expect(hapticOf([{ type: 'NetsSet', slot: 0, tone: 'h1', until: 1, catch: 2, ducats }])).toBeNull();
    expect(hapticOf([{ type: 'NetsReady', slot: 0 }])).toBeNull();
  });

  it('nothing for events no player bought or claimed', () => {
    expect(hapticOf([tapped])).toBeNull();
    expect(hapticOf([{ type: 'StateReplaced' }])).toBeNull();
  });

  it('an absence alone earns nothing; never with a replaced state in the batch', () => {
    const offline = createStore(createInitialState({ seed: 1, now: NOW })).resume(NOW + 3_600_000);
    expect(offline.some((e) => e.type === 'OfflineApplied')).toBe(true);
    expect(hapticOf(offline)).toBeNull();
    expect(hapticOf([{ type: 'StateReplaced' }, returned])).toBeNull();
  });

  it('a purchase whose own tick carries an absence still pulses (M5-21 #1): startHaptics hands it only the player’s batches', () => {
    const offline = createStore(createInitialState({ seed: 1, now: NOW })).resume(NOW + 3_600_000);
    expect(hapticOf([...offline, bought])).toBe('buy');
    // …but the report an absence credits on its own is no «Забрати» of the player's.
    expect(hapticOf([...offline, returned])).toBeNull();
    expect(hapticOf([...offline, returned, bought])).toBe('buy');
  });
});

function fakeNavigator(active = true): VibrateNavigator & { calls: number[] } {
  const calls: number[] = [];
  return {
    calls,
    userActivation: { hasBeenActive: active },
    vibrate: (ms: VibratePattern) => {
      calls.push(Number(ms));
      return true;
    },
  };
}

describe('webHaptics', () => {
  it('vibrates for the content length of each kind while the pref is on', () => {
    const nav = fakeNavigator();
    let on = true;
    const h = webHaptics(nav, () => on);
    expect(h.available).toBe(true);
    h.pulse('buy');
    h.pulse('claim');
    on = false;
    h.pulse('claim');
    expect(nav.calls).toEqual([HAPTICS.buy, HAPTICS.claim]);
  });

  it('no `navigator.vibrate` (iOS web): unavailable, a pulse does nothing', () => {
    const h = webHaptics({}, () => true);
    expect(h.available).toBe(false);
    expect(() => {
      h.pulse('buy');
    }).not.toThrow();
  });

  it('canVibrate: only a navigator with a vibrate function (the settings switch reads it, UI-17)', () => {
    expect(canVibrate(fakeNavigator())).toBe(true);
    expect(canVibrate({})).toBe(false);
  });

  it('before the page saw a tap the browser would refuse: no call', () => {
    const nav = fakeNavigator(false);
    webHaptics(nav, () => true).pulse('buy');
    expect(nav.calls).toEqual([]);
  });
});

describe('startHaptics', () => {
  function recorder(): Haptics & { kinds: HapticKind[] } {
    const kinds: HapticKind[] = [];
    return {
      kinds,
      available: true,
      pulse: (k) => {
        kinds.push(k);
      },
    };
  }

  it('one pulse per action, none from ticks, an absence or a replaced state', () => {
    const s = createInitialState({ seed: 1, now: NOW });
    const store = createStore({
      ...s,
      story: { seen: [...STORY_BEAT_IDS] },
      currencies: { ...s.currencies, ducats: Big.from(1e9) },
    });
    const h = recorder();
    const stop = startHaptics(store, h);
    store.tick(NOW + 100);
    store.resume(NOW + 3_600_000);
    store.dispatch({ type: 'claimReturn' }, NOW + 3_600_100);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, NOW + 3_600_200);
    store.replace(store.getState());
    stop();
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, NOW + 3_600_300);
    expect(h.kinds).toEqual(['claim', 'buy']);
  });

  it('the first purchase after a gap no resume covered still pulses: its tick applies the absence (M5-21 #1)', () => {
    const s = createInitialState({ seed: 1, now: NOW });
    const store = createStore({
      ...s,
      story: { seen: [...STORY_BEAT_IDS] },
      currencies: { ...s.currencies, ducats: Big.from(1e9) },
    });
    const h = recorder();
    const stop = startHaptics(store, h);
    const events = store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, NOW + 3_600_000);
    stop();
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['OfflineApplied', 'BuildingUpgraded']));
    expect(h.kinds).toEqual(['buy']);
  });

  it('a report the absence tick credits on its own earns no claim pulse: a tap then is silent, a buy is a buy', () => {
    const s = createInitialState({ seed: 1, now: NOW });
    const store = createStore({
      ...s,
      story: { seen: [...STORY_BEAT_IDS] },
      currencies: { ...s.currencies, ducats: Big.from(1e9) },
    });
    store.resume(NOW + 3_600_000);
    expect(store.getState().returnReport).not.toBeNull();
    const h = recorder();
    const stop = startHaptics(store, h);
    const tap = store.dispatch({ type: 'tap' }, NOW + 7_200_000);
    expect(tap.map((e) => e.type)).toEqual(expect.arrayContaining(['ReturnClaimed', 'OfflineApplied']));
    store.resume(NOW + 10_800_000);
    const buy = store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, NOW + 14_400_000);
    expect(buy.map((e) => e.type)).toEqual(expect.arrayContaining(['ReturnClaimed', 'BuildingUpgraded']));
    stop();
    expect(h.kinds).toEqual(['buy']);
  });

  it('«Господар» buys on ticks without a pulse; a purchase of the player still pulses (SPEC §6.7, M5-18)', () => {
    const steward = LEGACY_NODES.find((n) => n.effect.kind === 'autoBuy');
    if (!steward) throw new Error('content: no autoBuy node');
    const s = moved(7);
    const store = createStore({
      ...s,
      legacyTree: { [steward.id]: 1 },
      stats: { ...s.stats, legacyRanks: 1 },
      currencies: { ...s.currencies, ducats: Big.from(1e12) },
      settings: { ...s.settings, autoBuy: true },
    });
    const h = recorder();
    startHaptics(store, h);
    const bought: string[] = [];
    store.onEvents((es) => bought.push(...es.filter((e) => e.type === 'BuildingUpgraded').map((e) => e.type)));
    const t0 = s.time.lastSeen;
    let t = t0;
    while (bought.length < 2 && t < t0 + 3_600_000) store.tick((t += 100));
    expect(bought).toHaveLength(2);
    expect(h.kinds).toEqual([]);
    store.dispatch({ type: 'buyBuilding', id: 'hayfield', mode: 1 }, t + 100);
    expect(h.kinds).toEqual(['buy']);
  });

  it('M8-08: every calendar/daily/weekly claim and every ad grant pulses «claim» through store.run (the ▶ reroll too)', () => {
    // `state=daily`: the calendar step waits, dailies 2 and 3 are done, weekly 1 is done, the gift and ×2 are ready.
    const store = createStore(presetState('daily', 1, FROZEN_NOW));
    const h = recorder();
    const stop = startHaptics(store, h);
    let at = FROZEN_NOW;
    const day = (action: Parameters<typeof applyDaily>[1]) =>
      store.run((s, now) => applyDaily(s, action, now), (at += 1_000));
    const ad = (placement: 'gift' | 'raidDouble' | 'dailyReroll', ref?: number) =>
      store.run(
        (s, now) =>
          applyAds(s, { type: 'adReward', placement, ...(ref === undefined ? {} : { ref }), proof: 'noAds' }, now, {
            noAds: true,
          }),
        (at += 60_000),
      );
    const steps: [string, readonly GameEvent[]][] = [
      ['calendar', day({ type: 'claimCalendar' })],
      ['daily', day({ type: 'claimDaily', i: 1 })],
      ['weekly', day({ type: 'claimWeekly', i: 0 })],
      ['reroll ▶', ad('dailyReroll', 0)],
      ['gift', ad('gift')],
      ['×2', ad('raidDouble', 0)],
    ];
    stop();
    // Each step was taken (a refusal would pulse nothing and hide a missing kind).
    for (const [name, events] of steps)
      expect(
        events.some((e) => e.type === 'ActionRejected'),
        name,
      ).toBe(false);
    expect(h.kinds).toEqual(['claim', 'claim', 'claim', 'claim', 'claim', 'claim']);
  });
});
