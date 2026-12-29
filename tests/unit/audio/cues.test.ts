// M7-10 (SPEC §7.3, plan §0.1 П2/П3): which store batch sounds which SFX — pure. An absence or a replaced state is
// silent (a return never «explodes» into sounds); «Макс» is one `buy_max`, not 25 `buy`s; a refusal sounds only for the
// player's own action; at most 3 identical voices at once (the oldest gives way); the builders' knock is panned by its
// place in the view.
import { describe, expect, it } from 'vitest';
import { CHEST_OPEN } from '../../../src/ui/chestOpen.ts';
import { CHEST_OPEN_EVENT, SFX, SFX_IDS, SFX_OF, SFX_VARIED, THUNDER, type SfxId } from '../../../src/audio/config.ts';
import { createPool, cuesOf, detuneOf, knockMix, thunderMix } from '../../../src/audio/cues.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { createStore } from '../../../src/core/store.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';

const ids = (events: readonly GameEvent[], byPlayer = true): SfxId[] => cuesOf(events, byPlayer).map((c) => c.id);

const tapped: GameEvent = { type: 'Tapped', amount: Big.from(1) };
const bought = (from: number, to: number): GameEvent => ({ type: 'BuildingUpgraded', id: 'field', from, to });
const sich = (from: number, to: number): GameEvent => ({ type: 'SichUpgraded', id: 'kurins', from, to });
const away: GameEvent = {
  type: 'OfflineApplied',
  report: { awaySec: 3600, countedSec: 3600, capped: false, reason: 'normal', ducats: Big.from(9), glory: Big.ZERO },
};
const replaced: GameEvent = { type: 'StateReplaced' };
const raidBack: GameEvent = { type: 'RaidReturned', slot: 0, region: 'samara', success: true };
const rejected: GameEvent = { type: 'ActionRejected', action: 'buyBuilding', reason: 'ducats' };
const caught: GameEvent = {
  type: 'StorkCaught',
  slot: 1,
  granted: { currency: 'ducats', amount: Big.from(5) },
};
const answered: GameEvent = { type: 'NewsAnswered', n: 1, id: 'geese', pick: 0, granted: null, until: null };
const achieved: GameEvent = { type: 'AchievementClaimed', id: 'storks1', pysanky: 5 };
const quest: GameEvent = { type: 'QuestCompleted', kind: 'chain', id: 'chain.generated' };

describe('cuesOf', () => {
  it('the mapping table (SPEC §7.3): each event sounds its SFX', () => {
    const table: [GameEvent, SfxId][] = [
      [tapped, 'tap_coin'],
      [bought(1, 2), 'buy'],
      [sich(0, 1), 'buy'],
      [{ type: 'TierReached', zone: 'farm', id: 'field', tier: 2 }, 'tier_up'],
      [{ type: 'RaidStarted', slot: 0, region: 'samara', tier: 'm5', returnAt: 1 }, 'raid_start'],
      [raidBack, 'raid_return'],
      [
        {
          type: 'RaidClaimed',
          slot: 0,
          tier: 'm5',
          region: 'samara',
          success: true,
          granted: { ducats: Big.from(1), glory: Big.ZERO, pysanky: 0 },
          relic: null,
        },
        'chest_open',
      ],
      [{ type: 'TributeClaimed', glory: Big.from(3) }, 'glory_gain'],
      [{ type: 'QuestClaimed', kind: 'chain', id: 'chain.generated', granted: null }, 'glory_gain'],
      [{ type: 'AdRewarded', placement: 'fair', proof: 'rewarded' }, 'ad_reward'],
      [rejected, 'ui_error'],
      [quest, 'notification'],
      [caught, 'tap_coin'],
      [answered, 'glory_gain'],
      [achieved, 'glory_gain'],
    ];
    for (const [event, id] of table) expect(ids([event]), event.type).toEqual([id]);
    // Every rule of the table is covered here, and every SFX but the world's (the birds', the knock's, the thunder's), the
    // click's and buy_max (not events of their own) has an event.
    expect(new Set(table.map(([e]) => e.type))).toEqual(new Set(Object.keys(SFX_OF)));
    const sounded = new Set<SfxId>(Object.values(SFX_OF).map((r) => r.id));
    expect(SFX_IDS.filter((id) => !sounded.has(id))).toEqual([
      'buy_max',
      'build_hammer',
      'stork_call',
      'ui_click',
      'magpie_call',
      'thunder',
    ]);
  });

  it('events without a sound add nothing to a batch', () => {
    expect(ids([{ type: 'CossackHired', n: 1, total: 1 }, tapped, { type: 'FairEnded', at: 1 }])).toEqual(['tap_coin']);
  });

  it(`a purchase of SFX.maxStep (${String(SFX.maxStep)}) levels or more is one buy_max; fewer — a buy`, () => {
    expect(ids([bought(3, 3 + SFX.maxStep)])).toEqual(['buy_max']);
    expect(ids([bought(3, 2 + SFX.maxStep)])).toEqual(['buy']);
    expect(ids([sich(0, SFX.maxStep)])).toEqual(['buy_max']);
  });

  it('«Макс» over 25 levels in the real store: one buy_max, not 25 buys', () => {
    const store = createStore(presetState('rich', 1, FROZEN_NOW));
    const events = store.dispatch({ type: 'buyBuilding', id: 'field', mode: 'max' }, FROZEN_NOW);
    const up = events.find((e): e is Extract<GameEvent, { type: 'BuildingUpgraded' }> => e.type === 'BuildingUpgraded');
    expect(up ? up.to - up.from : 0).toBeGreaterThanOrEqual(25);
    expect(ids(events).filter((id) => id === 'buy' || id === 'buy_max')).toEqual(['buy_max']);
  });

  it('a batch with OfflineApplied or StateReplaced is silent, whatever else it holds (П3)', () => {
    const loud: GameEvent[] = [
      tapped,
      bought(1, 30),
      raidBack,
      quest,
      { type: 'TierReached', zone: 'farm', id: 'field', tier: 3 },
      caught,
      answered,
      achieved,
    ];
    expect(ids(loud)).toEqual(['tap_coin', 'buy_max', 'raid_return', 'notification', 'tier_up', 'glory_gain']);
    for (const quiet of [away, replaced]) {
      expect(cuesOf([...loud, quiet], true)).toEqual([]);
      expect(cuesOf([quiet, ...loud], false)).toEqual([]);
    }
  });

  it('a raid back from time sounds (a tick is not the player’s batch)', () => {
    expect(ids([raidBack], false)).toEqual(['raid_return']);
  });

  it('a refusal or a purchase not by the player sounds nothing («Господар» buys in a tick)', () => {
    expect(ids([rejected], true)).toEqual(['ui_error']);
    expect(cuesOf([rejected], false)).toEqual([]);
    expect(cuesOf([bought(1, 2)], false)).toEqual([]);
    expect(cuesOf([sich(1, 30)], false)).toEqual([]);
  });

  it('one cue per SFX per batch, in the order of their first event', () => {
    expect(ids([quest, quest, tapped, bought(1, 2), bought(2, 3)])).toEqual(['notification', 'tap_coin', 'buy']);
  });

  it('a raid claim’s chest_open is the UI’s (the lid’s moment); the rest sound at once', () => {
    const claim = cuesOf([{ type: 'TributeClaimed', glory: Big.from(1) }], true);
    expect(claim).toEqual([{ id: 'glory_gain', ui: false }]);
    const raid = cuesOf(
      [
        {
          type: 'RaidClaimed',
          slot: 0,
          tier: 'm5',
          region: 'samara',
          success: true,
          granted: { ducats: Big.from(1), glory: Big.ZERO, pysanky: 0 },
          relic: null,
        },
      ],
      true,
    );
    expect(raid).toEqual([{ id: 'chest_open', ui: true }]);
  });

  it('the chest window’s event name is the one the audio listens to', () => {
    expect(CHEST_OPEN).toBe(CHEST_OPEN_EVENT);
  });
});

describe('createPool (SPEC §7.3: ≤ 3 identical at once)', () => {
  it('10 taps in 100 ms: never more than 3 tap voices sound; each newcomer past 3 takes the oldest’s place', () => {
    const pool = createPool<number>();
    const len = 0.24;
    const stolen: number[] = [];
    for (let k = 0; k < 10; k++) {
      const t = k * 0.01;
      stolen.push(...pool.admit('tap_coin', t, t + len, k));
      expect(pool.live('tap_coin', t)).toBeLessThanOrEqual(SFX.maxSame);
    }
    expect(stolen).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(pool.live('tap_coin', 0.095)).toBe(SFX.maxSame);
  });

  it('voices that ended free their place; other SFX have places of their own', () => {
    const pool = createPool<string>();
    expect(pool.admit('buy', 0, 0.3, 'a')).toEqual([]);
    expect(pool.admit('buy', 0.1, 0.4, 'b')).toEqual([]);
    expect(pool.admit('buy', 0.2, 0.5, 'c')).toEqual([]);
    expect(pool.admit('tap_coin', 0.25, 0.5, 't')).toEqual([]);
    // At 0.35 «a» has ended: a fourth buy needs no place.
    expect(pool.admit('buy', 0.35, 0.6, 'd')).toEqual([]);
    expect(pool.admit('buy', 0.36, 0.6, 'e')).toEqual(['b']);
  });
});

describe('detuneOf', () => {
  it(`a varied sound’s pitch moves within ±SFX.detuneCents (${String(SFX.detuneCents)}), seeded; a tuned one stays`, () => {
    const cents = Array.from({ length: 50 }, (_, n) => 1200 * Math.log2(detuneOf('tap_coin', n)));
    for (const c of cents) expect(Math.abs(c)).toBeLessThanOrEqual(SFX.detuneCents + 1e-9);
    expect(new Set(cents.map((c) => Math.round(c))).size).toBeGreaterThan(10);
    expect(detuneOf('tap_coin', 7)).toBe(detuneOf('tap_coin', 7));
    for (const id of SFX_IDS.filter((x) => !SFX_VARIED.includes(x))) expect(detuneOf(id, 3)).toBe(1);
  });
});

describe('knockMix', () => {
  const view = { camX: 100, viewW: 130 };
  it('panned by the place in the view: centre 0, edges ± SFX.knockPan, full level inside', () => {
    expect(knockMix(165, view)).toEqual({ pan: 0, gain: 1 });
    expect(knockMix(100, view)?.pan).toBeCloseTo(-SFX.knockPan);
    expect(knockMix(230, view)?.pan).toBeCloseTo(SFX.knockPan);
    expect(knockMix(120, view)?.gain).toBe(1);
  });
  it('off screen: quieter with distance, down to SFX.knockFar at one view width out, then not played', () => {
    expect(knockMix(230 + 65, view)?.gain).toBeCloseTo((1 + SFX.knockFar) / 2);
    expect(knockMix(100 - 130, view)?.gain).toBeCloseTo(SFX.knockFar);
    expect(knockMix(100 - 131, view)).toBeNull();
    expect(knockMix(230 + 200, view)).toBeNull();
  });
});

describe('thunderMix (M6-16)', () => {
  it('the farther the strike, the later, the softer and the deeper; never as loud as the flash is bright', () => {
    const mixes = [0, 0.25, 0.5, 0.75, 1].map(thunderMix);
    mixes.forEach((m, i) => {
      const nearer = mixes[i - 1];
      // The flash's own level is 1 at its brightest; sound runs a kilometre in about 3 s.
      expect(m.gain).toBeLessThan(1);
      expect(m.gain).toBeGreaterThan(0);
      expect(m.delayMs).toBeGreaterThanOrEqual(500);
      expect(m.delayMs).toBeLessThanOrEqual(5_000);
      if (!nearer) return;
      expect(m.delayMs).toBeGreaterThan(nearer.delayMs);
      expect(m.gain).toBeLessThan(nearer.gain);
      expect(m.rate).toBeLessThan(nearer.rate);
    });
    expect(mixes[0]?.delayMs).toBe(THUNDER.delayMs[0]);
  });
});
