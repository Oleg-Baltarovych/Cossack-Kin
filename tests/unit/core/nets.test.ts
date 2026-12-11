// The nets of land 2 (SPEC §3.7 «Сіті й вода»; plan M5-07, Q2): the water as a pure function of (seed, slot, step),
// `setNets`/`haulNets` with the catch and ducats fixed at the set (preview = grant), the net's `until` as a breakpoint of
// `advance`, readiness from the game's own time, steps derived from `catchTotal`, and the story beats it meets. Land 2
// is not reachable in play before M5-08: the states here are built in memory (a land-1 game moved to a fresh land 2).
import { describe, expect, it } from 'vitest';
import { landOf } from '../../../src/content/lands.ts';
import { CHAIN_STEP_IDS, QUEST_CHAINS } from '../../../src/content/quests.ts';
import { REGIONS } from '../../../src/content/raids.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { STORY_BEATS } from '../../../src/content/story.ts';
import { NETS, TONE_IDS, WATER, type ToneId } from '../../../src/content/villages/velykyi-luh.ts';
import { applyAction, type CoreAction, type NetsAction } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { createInitialState, freshVillage, type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { raidBoard, type RaidSlot } from '../../../src/core/systems/raids.ts';
import { rewardAmount, rewardRates } from '../../../src/core/systems/reward.ts';
import { questDay } from '../../../src/core/systems/quests.ts';
import {
  netAlerts,
  netBaseDucats,
  netsStepAt,
  waterAt,
  waterChanges,
  type NetsState,
} from '../../../src/core/systems/village-mechanics/nets.ts';
import { applyNets, netPreview } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { withOwnLevels } from './land1.ts';

const T0 = 1_763_400_000_000;
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const SLOT = WATER.slotSec * SEC;
const LUH_BEATS = STORY_BEATS.filter((b) => b.land === 'velykyi-luh').map((b) => b.id);

/** A game in land 2 at `now`: a fresh floodplain with some farms up, `catchTotal` hauled, its beats seen but `unseen`. */
function luh(seed: number, opts: { now?: number; catchTotal?: number; unseen?: readonly string[] } = {}): GameState {
  const now = opts.now ?? T0;
  const s = createInitialState({ seed, now: now - HOUR });
  const v = withOwnLevels(freshVillage('velykyi-luh'), { hayfield: 12 + (seed % 7), cattle: seed % 5 });
  if (v.id !== 'velykyi-luh') throw new Error('test setup: land 2 expected');
  const village = { ...v, mechanic: { ...v.mechanic, catchTotal: opts.catchTotal ?? 0 } };
  const seen = LUH_BEATS.filter((id) => !(opts.unseen ?? []).includes(id));
  // Khortytsia left behind half an hour ago (the v6 gate: every land before the current one is a land of the kin).
  const left = {
    id: 'khortytsia' as const,
    levels: landOf('khortytsia').buildingIds.map(() => 50),
    sichLevels: SICH_BUILDING_IDS.map(() => 25),
    bloomedAt: now - HOUR / 2,
  };
  return {
    ...s,
    time: { lastSeen: now, maxSeen: now, created: now - HOUR },
    village,
    completedVillages: [left],
    stats: { ...s.stats, resettles: 1 },
    currencies: { ...s.currencies, ducats: Big.from(1e4) },
    story: { seen },
  };
}

const netsOf = (s: GameState): NetsState => {
  if (s.village.mechanic.kind !== 'nets') throw new Error('test: not a land of the nets');
  return s.village.mechanic;
};
type Action = CoreAction | NetsAction;
const act = (s: GameState, a: Action, now = s.time.lastSeen) =>
  a.type === 'setNets' || a.type === 'haulNets' || a.type === 'haulAllNets'
    ? applyNets(s, a, now)
    : applyAction(s, a, now);
const set = (slot: number, tone: ToneId): Action => ({ type: 'setNets', slot, tone });
const haul = (slot: number): Action => ({ type: 'haulNets', slot });
const HAUL_ALL: Action = { type: 'haulAllNets' };
const rejected = (events: readonly GameEvent[]) =>
  events.flatMap((e) => (e.type === 'ActionRejected' ? [e.reason] : []));
const ofType = <K extends GameEvent['type']>(events: readonly GameEvent[], type: K) =>
  events.filter((e): e is Extract<GameEvent, { type: K }> => e.type === type);
const tone = (id: ToneId) => NETS.tones.find((t) => t.id === id) ?? NETS.tones[0];
const relDiff = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));
const STEP2 = NETS.steps[1].fromCatch;
const STEP3 = NETS.steps[2].fromCatch;

describe('waterAt (plan Q2: slots like the wind, the flood only from step 3)', () => {
  it('golden: the water schedule of seed 7 is frozen (a change reshuffles every saved net)', () => {
    const letters = (step: number) => Array.from({ length: 48 }, (_, i) => waterAt(7, i * SLOT, step)[0]).join('');
    expect(letters(1)).toBe('mlhlmlllhhhhhlhmlmmmlllmhlmmmhmllmmhlhmhmhllhmhm');
    expect(letters(3)).toBe('mlflmlllfhhhhlhmlmmmlllmflmmmhmllmmhlfmfmhllhmhm');
  });

  it('is constant inside a slot', () => {
    for (let i = 0; i < 200; i += 1) expect(waterAt(3, i * SLOT + SLOT - 1, 1)).toBe(waterAt(3, i * SLOT, 1));
  });

  it('never floods before step 3; at step 3 a flood only stands where the water was high', () => {
    let floods = 0;
    for (const seed of [1, 2, 3, 4, 5])
      for (let i = 0; i < 2000; i += 1) {
        const t = T0 + i * SLOT;
        expect(waterAt(seed, t, 1)).not.toBe('flood');
        expect(waterAt(seed, t, 2)).toBe(waterAt(seed, t, 1));
        const at3 = waterAt(seed, t, 3);
        if (at3 === 'flood') {
          floods += 1;
          expect(waterAt(seed, t, 1)).toBe('high');
        } else expect(at3).toBe(waterAt(seed, t, 1));
      }
    expect(floods).toBeGreaterThan(0);
  });

  it('every level comes, in shares near the content weights', () => {
    const counts: Record<string, number> = {};
    const n = 20_000;
    for (let i = 0; i < n; i += 1) {
      const w = waterAt(11, i * SLOT, 3);
      counts[w] = (counts[w] ?? 0) + 1;
    }
    const total = WATER.levels.reduce((x, l) => x + l.weight, 0);
    for (const l of WATER.levels) expect((counts[l.id] ?? 0) / n).toBeCloseTo(l.weight / total, 1);
  });

  it('waterChanges: exactly the slot boundaries where the water differs (equal neighbours merge)', () => {
    const from = T0 + 17 * MIN;
    const to = from + 40 * SLOT;
    const changes = waterChanges(5, from, to, 3);
    let expected = 0;
    for (let b = (Math.floor(from / SLOT) + 1) * SLOT; b <= to; b += SLOT)
      if (waterAt(5, b - 1, 3) !== waterAt(5, b, 3)) expected += 1;
    expect(changes).toHaveLength(expected);
    for (const c of changes) {
      expect(c.at % SLOT).toBe(0);
      expect(c.from).toBe(waterAt(5, c.at - 1, 3));
      expect(c.to).toBe(waterAt(5, c.at, 3));
      expect(c.from).not.toBe(c.to);
    }
  });
});

describe('setNets / haulNets (SPEC §3.7: nothing rolled; preview = grant)', () => {
  it('preview = grant on 50 seeded states: the net stores the preview, the haul pays it', () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const catchTotal = [0, STEP2 + 1, STEP3 + 3][seed % 3] ?? 0;
      const now = T0 + seed * 7 * MIN + seed * 13 * SEC;
      const s = luh(seed, { now, catchTotal });
      const step = netsStepAt(NETS, catchTotal);
      const id = TONE_IDS.filter((t) => tone(t).fromStep <= step.step)[seed % 3 === 0 ? 0 : 1] ?? 'h1';
      const pre = netPreview(s, id);
      const r = act(s, set(0, id));
      expect(rejected(r.events)).toEqual([]);
      const slot = netsOf(r.state).slots[0];
      if (slot?.kind !== 'set') throw new Error('the net must stand');
      expect(slot.net).toEqual({
        tone: id,
        setAt: now,
        until: now + pre.durationMs,
        catch: pre.catch,
        ducats: pre.ducats,
      });
      expect(ofType(r.events, 'NetsSet')).toEqual([
        { type: 'NetsSet', slot: 0, tone: id, until: slot.net.until, catch: pre.catch, ducats: pre.ducats },
      ]);
      expect(r.state.stats.netsSet).toBe(1);
      const back = advance(r.state, slot.net.until + seed * SEC);
      const h = act(back.state, haul(0));
      expect(rejected(h.events)).toEqual([]);
      expect(h.state.currencies.ducats.eq(back.state.currencies.ducats.add(pre.ducats))).toBe(true);
      expect(h.state.village.lifetimeDucats.eq(back.state.village.lifetimeDucats.add(pre.ducats))).toBe(true);
      expect(netsOf(h.state).catchTotal).toBe(catchTotal + pre.catch);
      expect(netsOf(h.state).slots[0]).toEqual({ kind: 'idle' });
      expect(h.state.stats.netsHauled).toBe(1);
      expect(ofType(h.events, 'NetsHauled')).toEqual([
        { type: 'NetsHauled', slot: 0, tone: id, catch: pre.catch, ducats: pre.ducats },
      ]);
    }
  });

  // M5-21 #16: «Витягти все · N» — one action, the mirror of the raids' «Забрати все».
  it('haulAllNets: every ready net in slot order in one action — Σ ducats, Σ catch, one NetsHauled each', () => {
    for (const seed of [3, 8, 21]) {
      const s = luh(seed, { catchTotal: STEP2 + 1 });
      const a = act(act(s, set(0, 'h1')).state, set(1, 'h2'));
      const nets = netsOf(a.state).slots.map((x) => (x.kind === 'set' ? x.net : null));
      const [n0, n1] = nets;
      if (!n0 || !n1) throw new Error('test setup: both nets must stand');
      const back = advance(a.state, Math.max(n0.until, n1.until) + SEC).state;
      const h = act(back, HAUL_ALL);
      expect(rejected(h.events)).toEqual([]);
      expect(ofType(h.events, 'NetsHauled')).toEqual([
        { type: 'NetsHauled', slot: 0, tone: 'h1', catch: n0.catch, ducats: n0.ducats },
        { type: 'NetsHauled', slot: 1, tone: 'h2', catch: n1.catch, ducats: n1.ducats },
      ]);
      expect(h.state.currencies.ducats.eq(back.currencies.ducats.add(n0.ducats).add(n1.ducats))).toBe(true);
      expect(h.state.village.lifetimeDucats.eq(back.village.lifetimeDucats.add(n0.ducats).add(n1.ducats))).toBe(true);
      expect(netsOf(h.state).catchTotal).toBe(STEP2 + 1 + n0.catch + n1.catch);
      expect(netsOf(h.state).slots.slice(0, 2)).toEqual([{ kind: 'idle' }, { kind: 'idle' }]);
      expect(h.state.stats.netsHauled).toBe(2);
      // The same as two hauls one after the other at the same moment: state and events.
      const one = act(back, haul(0));
      const two = act(one.state, haul(1));
      expect(h.state).toEqual(two.state);
      expect(h.events).toEqual([...one.events, ...two.events]);
    }
  });

  it('haulAllNets: one ready net = its haul; none ready (idle or still in the water) is refused, nothing changes', () => {
    const s = luh(5, { catchTotal: STEP2 + 1 });
    const a = act(act(s, set(0, 'h1')).state, set(1, 'h4'));
    const n0 = netsOf(a.state).slots[0];
    if (n0?.kind !== 'set') throw new Error('test setup: net 0 must stand');
    const back = advance(a.state, n0.net.until + SEC).state;
    expect(
      netsOf(back)
        .slots.map((x) => x.kind)
        .slice(0, 2),
    ).toEqual(['ready', 'set']);
    const all = act(back, HAUL_ALL);
    const single = act(back, haul(0));
    expect(all.state).toEqual(single.state);
    expect(all.events).toEqual(single.events);
    const none = act(a.state, HAUL_ALL);
    expect(rejected(none.events)).toEqual(['notReady']);
    expect(none.state).toEqual(advance(a.state, a.state.time.lastSeen).state);
    expect(rejected(act(createInitialState({ seed: 1, now: T0 }), HAUL_ALL).events)).toEqual(['locked']);
  });

  it('haulAllNets: the first haul opens the flood — WaterChanged once, the second net hauled in it as by itself', () => {
    for (let seed = 1; seed < 400; seed += 1) {
      const s = luh(seed, { catchTotal: STEP3 - 0.01 });
      const a = act(act(s, set(0, 'h1')).state, set(1, 'h1'));
      const done = advance(a.state, a.state.time.lastSeen + tone('h1').durationSec * SEC).state;
      if (waterAt(seed, done.time.lastSeen, 3) !== 'flood') continue;
      expect(
        netsOf(done)
          .slots.map((x) => x.kind)
          .slice(0, 2),
      ).toEqual(['ready', 'ready']);
      const h = act(done, HAUL_ALL);
      expect(ofType(h.events, 'WaterChanged')).toEqual([
        { type: 'WaterChanged', at: done.time.lastSeen, from: 'high', to: 'flood' },
      ]);
      const one = act(done, haul(0));
      const two = act(one.state, haul(1));
      expect(h.state).toEqual(two.state);
      expect(h.events).toEqual([...one.events, ...two.events]);
      return;
    }
    throw new Error('test setup: no seed with a flood at the haul');
  });

  it('the catch is the integral of the water over the тоня × catchPerHour (checked minute by minute)', () => {
    for (const seed of [2, 9, 31]) {
      const now = T0 + 20 * MIN; // whole minutes: a minute never straddles a slot boundary
      const s = luh(seed, { now, catchTotal: STEP3 });
      for (const id of TONE_IDS) {
        const minutes = tone(id).durationSec / 60;
        let catchSum = 0;
        let mult = 0;
        for (let m = 0; m < minutes; m += 1) {
          const look = WATER.levels.find((l) => l.id === waterAt(seed, now + m * MIN, 3));
          catchSum += (look?.catchPerHour ?? 0) / 60;
          mult += (look?.ducatMult ?? 0) / minutes;
        }
        const pre = netPreview(s, id);
        expect(pre.catch).toBeCloseTo(catchSum, 9);
        expect(pre.waterMult).toBeCloseTo(mult, 9);
        expect(pre.ducats.eq(netBaseDucats(s, id).mul(pre.waterMult))).toBe(true);
      }
    }
  });

  it('the base ducats are the reward of the тоня`s loot seconds — the floor too, with no income at all', () => {
    const rich = luh(4);
    const bare = { ...rich, village: freshVillage('velykyi-luh') };
    expect(rewardRates(bare).income.isZero()).toBe(true);
    for (const s of [rich, bare])
      for (const id of TONE_IDS) {
        const want = rewardAmount(
          { kind: 'incomeMinutes', minutes: tone(id).lootSec / 60 },
          rewardRates(s),
          landOf('velykyi-luh'),
        );
        expect(want.currency).toBe('ducats');
        const amount = want.currency === 'ducats' ? want.amount : Big.ZERO;
        expect(netBaseDucats(s, id).eq(amount)).toBe(true);
        expect(amount.gt(0)).toBe(true);
      }
  });

  it('the pay stays as stored: a building and a Sich level bought between the set and the haul change nothing', () => {
    const s = luh(9);
    const r = act(s, set(0, 'h2'));
    const slot = netsOf(r.state).slots[0];
    if (slot?.kind !== 'set') throw new Error('test setup');
    const rich = { ...r.state, currencies: { ...r.state.currencies, ducats: Big.from(1e9), glory: Big.from(1e9) } };
    const bought = act(act(rich, { type: 'buyBuilding', id: 'hayfield', mode: 1 }).state, {
      type: 'buySich',
      id: 'kurins',
      mode: 1,
    });
    expect(rejected(bought.events)).toEqual([]);
    expect(netPreview(bought.state, 'h2').ducats.gt(slot.net.ducats)).toBe(true);
    const back = advance(bought.state, slot.net.until);
    const h = act(back.state, haul(0));
    expect(h.state.currencies.ducats.eq(back.state.currencies.ducats.add(slot.net.ducats))).toBe(true);
  });

  it('the ducats: the tone`s loot seconds of the steady income × the water`s mean ducat mult', () => {
    const s = luh(4, { catchTotal: STEP2 });
    const h1 = netPreview(s, 'h1');
    const h2 = netPreview(s, 'h2');
    const perLoot1 = h1.ducats.div(h1.waterMult).toNumber() / tone('h1').lootSec;
    const perLoot2 = h2.ducats.div(h2.waterMult).toNumber() / tone('h2').lootSec;
    expect(perLoot1).toBeCloseTo(perLoot2, 6);
  });

  it('refusals: range, locked, slotBusy, notReady — each leaves the advanced state as it is', () => {
    const s = luh(3);
    const cases: [Action, string][] = [
      [set(-1, 'h1'), 'range'],
      [set(2, 'h1'), 'range'],
      [set(0.5, 'h1'), 'range'],
      // A forged / stale id from outside (a save, the debug dispatch): the type cannot hold it, the action must refuse it.
      [{ type: 'setNets', slot: 0, tone: 'h3' as ToneId }, 'range'],
      [set(1, 'h1'), 'locked'], // step 1: one net
      [set(0, 'h4'), 'locked'], // step 1: тоні of 1–2 h
      [haul(0), 'notReady'],
      [haul(5), 'range'],
    ];
    for (const [a, reason] of cases) {
      const r = act(s, a);
      expect(rejected(r.events)).toEqual([reason]);
      expect(r.state).toEqual(advance(s, s.time.lastSeen).state);
    }
    const one = act(s, set(0, 'h1')).state;
    expect(rejected(act(one, set(0, 'h2')).events)).toEqual(['slotBusy']);
    expect(rejected(act(one, haul(0), T0 + 30 * MIN).events)).toEqual(['notReady']);
    // Land 1 has no nets.
    expect(rejected(act(createInitialState({ seed: 3, now: T0 }), set(0, 'h1')).events)).toEqual(['locked']);
    expect(rejected(act(createInitialState({ seed: 3, now: T0 }), haul(0)).events)).toEqual(['locked']);
  });

  it('the steps come from the catch: the second net and the 4-h тоня at step 2', () => {
    const s = luh(6, { catchTotal: STEP2 });
    const a = act(s, set(1, 'h4'));
    expect(rejected(a.events)).toEqual([]);
    const b = act(a.state, set(0, 'h1'));
    expect(rejected(b.events)).toEqual([]);
    expect(netsOf(b.state).slots.every((x) => x.kind === 'set')).toBe(true);
  });

  it('a haul that reaches step 3 turns the high water of the moment into a flood (WaterChanged at once)', () => {
    for (let seed = 1; seed < 400; seed += 1) {
      const s = luh(seed, { catchTotal: STEP3 - 0.5 });
      const r = act(s, set(0, 'h2'));
      const done = advance(r.state, r.state.time.lastSeen + tone('h2').durationSec * SEC).state;
      if (waterAt(seed, done.time.lastSeen, 3) !== 'flood') continue;
      const h = act(done, haul(0));
      expect(ofType(h.events, 'WaterChanged')).toEqual([
        { type: 'WaterChanged', at: done.time.lastSeen, from: 'high', to: 'flood' },
      ]);
      return;
    }
    throw new Error('test setup: no seed with a flood at the haul');
  });
});

describe('time: the net`s until is a breakpoint (ticks = advance = applyOffline; the clock back gives nothing)', () => {
  const setAt = (seed: number, id: ToneId, catchTotal = 0) => {
    const s = luh(seed, { catchTotal });
    const r = act(s, set(0, id));
    const slot = netsOf(r.state).slots[0];
    if (slot?.kind !== 'set') throw new Error('test setup: the net must stand');
    return { state: r.state, until: slot.net.until };
  };

  it('0.1 s ticks, one advance and applyOffline leave the same nets and one NetsReady each', () => {
    const { state, until } = setAt(8, 'h1');
    const end = until + 20 * MIN;
    let ticked = state;
    let ready = 0;
    let water = 0;
    for (let t = state.time.lastSeen + 100; t <= end; t += 100) {
      const r = advance(ticked, t);
      ticked = r.state;
      ready += ofType(r.events, 'NetsReady').length;
      water += ofType(r.events, 'WaterChanged').length;
    }
    const once = advance(state, end);
    const away = applyOffline(state, end);
    // The whole state: every field but the integrated currencies is equal; those agree to float tolerance.
    const shape = (x: GameState) => ({
      ...x,
      currencies: { ...x.currencies, ducats: null, glory: null },
      village: { ...x.village, lifetimeDucats: null },
    });
    expect(shape(ticked)).toEqual(shape(once.state));
    expect(relDiff(ticked.currencies.ducats, once.state.currencies.ducats)).toBeLessThan(1e-9);
    expect(relDiff(ticked.currencies.glory, once.state.currencies.glory)).toBeLessThan(1e-9);
    expect(relDiff(ticked.village.lifetimeDucats, once.state.village.lifetimeDucats)).toBeLessThan(1e-9);
    expect(netsOf(away.state)).toEqual(netsOf(once.state));
    expect(away.state.time).toEqual(once.state.time);
    expect(netsOf(once.state).slots[0]?.kind).toBe('ready');
    expect(ready).toBe(1);
    expect(ofType(once.events, 'NetsReady')).toEqual([{ type: 'NetsReady', slot: 0 }]);
    expect(ofType(away.events, 'NetsReady')).toEqual([{ type: 'NetsReady', slot: 0 }]);
    expect(water).toBe(ofType(once.events, 'WaterChanged').length);
    expect(water).toBe(waterChanges(8, state.time.lastSeen, end, 1).length);
    // The hauls pay the same.
    const a = act(ticked, haul(0));
    const b = act(once.state, haul(0));
    expect(netsOf(a.state)).toEqual(netsOf(b.state));
  });

  it('NetsReady comes in time order with the water changes, at until (not before)', () => {
    const { state, until } = setAt(12, 'h2');
    expect(netsOf(advance(state, until - 1).state).slots[0]?.kind).toBe('set');
    const r = advance(state, until + 3 * HOUR);
    const kinds = r.events.filter((e) => e.type === 'NetsReady' || e.type === 'WaterChanged');
    const readyAt = kinds.findIndex((e) => e.type === 'NetsReady');
    const before = kinds.slice(0, readyAt).every((e) => e.type === 'WaterChanged' && e.at <= until);
    const after = kinds.slice(readyAt + 1).every((e) => e.type === 'WaterChanged' && e.at > until);
    expect(readyAt).toBeGreaterThanOrEqual(0);
    expect(before && after).toBe(true);
  });

  it('ties at one ms: the water turns and the net comes in at a slot boundary; two nets; a raid back', () => {
    // A net set exactly on a slot boundary is due exactly on another (the тоні are whole slots).
    expect((tone('h1').durationSec * SEC) % SLOT).toBe(0);
    let seed = 1;
    const at0 = (Math.ceil(T0 / SLOT) + 1) * SLOT;
    const until = at0 + tone('h1').durationSec * SEC;
    while (waterAt(seed, until - 1, 2) === waterAt(seed, until, 2)) seed += 1;
    const s = luh(seed, { now: at0, catchTotal: STEP2 });
    const two = act(act(s, set(0, 'h1')).state, set(1, 'h1')).state;
    const raid: RaidSlot = {
      kind: 'running',
      raid: {
        region: REGIONS['velykyi-luh'][0].id,
        tier: 'h1',
        startedAt: at0,
        returnAt: until,
        success: true,
        rumor: false,
        hurries: 0,
        loot: { ducats: Big.from(1), glory: Big.from(1), pysanky: 0, relic: null },
      },
    };
    const state = { ...two, raids: { ...two.raids, slots: [raid, ...two.raids.slots.slice(1)] } };
    const timed = (events: readonly GameEvent[]) =>
      events.flatMap((e) =>
        e.type === 'WaterChanged'
          ? [`water@${String(e.at - until)}`]
          : e.type === 'RaidReturned'
            ? [`raid${String(e.slot)}`]
            : e.type === 'NetsReady'
              ? [`net${String(e.slot)}`]
              : [],
      );
    // advance: the weather first on a tie, then the raid, then the nets in slot order.
    const tail = timed(advance(state, until).events).slice(-4);
    expect(tail).toEqual(['water@0', 'raid0', 'net0', 'net1']);
    // applyOffline (water events are the render's, dropped offline like the wind's): the same returns, same order.
    const away = applyOffline(state, until);
    expect(timed(away.events)).toEqual(['raid0', 'net0', 'net1']);
    expect(netsOf(away.state)).toEqual(netsOf(advance(state, until).state));
  });

  it('applyOffline finishes the nets up to the real now, past the offline cap', () => {
    const { state } = setAt(14, 'h4', STEP2);
    const away = applyOffline(state, state.time.lastSeen + 72 * HOUR);
    expect(netsOf(away.state).slots[0]?.kind).toBe('ready');
  });

  it('the clock back gives nothing: no net comes in, a set uses the game`s time, a haul is refused', () => {
    const { state, until } = setAt(15, 'h1');
    const back = applyOffline(state, state.time.lastSeen - 5 * HOUR);
    expect(netsOf(back.state)).toEqual(netsOf(state));
    expect(ofType(back.events, 'NetsReady')).toEqual([]);
    expect(rejected(act(state, haul(0), until - 10 * HOUR).events)).toEqual(['notReady']);
    // A net set with the clock behind stands from lastSeen, never from the raw now.
    const s = luh(15);
    const r = act(s, set(0, 'h1'), s.time.lastSeen - 3 * HOUR);
    const slot = netsOf(r.state).slots[0];
    expect(slot?.kind === 'set' && slot.net.setAt).toBe(s.time.lastSeen);
  });
});

describe('story, chain, raids and the save (plan M5-07 inputs)', () => {
  it('the first haul fires «Перша сіть» (catch 1), not the time that brings the net in', () => {
    const s = luh(21, { unseen: ['velykyi-luh.fishermen'] });
    const r = act(s, set(0, 'h1'));
    const done = advance(r.state, r.state.time.lastSeen + tone('h1').durationSec * SEC);
    expect(done.state.story.seen).not.toContain('velykyi-luh.fishermen');
    const h = act(done.state, haul(0));
    expect(ofType(h.events, 'StoryBeatReached').map((e) => e.id)).toEqual(['velykyi-luh.fishermen']);
  });

  it('the haul that reaches step 3 fires the flood beat', () => {
    const s = luh(21, { catchTotal: STEP3 - 1, unseen: ['velykyi-luh.flood'] });
    const r = act(s, set(0, 'h2'));
    const done = advance(r.state, r.state.time.lastSeen + tone('h2').durationSec * SEC);
    expect(done.state.story.seen).not.toContain('velykyi-luh.flood');
    const h = act(done.state, haul(0));
    expect(ofType(h.events, 'StoryBeatReached').map((e) => e.id)).toEqual(['velykyi-luh.flood']);
  });

  it('land 2`s chain has the nets steps, counted by netsSet / netsHauled', () => {
    const nets = QUEST_CHAINS['velykyi-luh'].filter(
      (x) => x.goal.kind === 'count' && (x.goal.stat === 'netsSet' || x.goal.stat === 'netsHauled'),
    );
    expect(nets.length).toBeGreaterThanOrEqual(2);
    for (const x of nets) expect(CHAIN_STEP_IDS).toContain(x.id);
  });

  it('the raid board of land 2 offers land 2`s regions', () => {
    const s = luh(5);
    const ids = REGIONS['velykyi-luh'].map((r) => r.id as string);
    for (const o of raidBoard(5, questDay(s), 'velykyi-luh')) expect(ids).toContain(o.region);
  });

  it('a net set in play passes the save gate; ducats above the tone at the richest water are refused', () => {
    const s = act(luh(22, { catchTotal: STEP2 }), set(1, 'h4')).state;
    const back = decodeSave(encodeSave(s), MIGRATIONS);
    expect(back.ok && netsOf(back.state)).toEqual(netsOf(s));
    const ready = advance(s, s.time.lastSeen + 5 * HOUR).state;
    expect(validateState(JSON.parse(JSON.stringify(ready))).ok).toBe(true);
    const slot = netsOf(s).slots[1];
    if (slot?.kind !== 'set') throw new Error('test setup');
    const maxMult = Math.max(...WATER.levels.map((l) => l.ducatMult));
    const forged = JSON.parse(JSON.stringify(s)) as { village: { mechanic: { slots: { net: { ducats: string } }[] } } };
    const net = forged.village.mechanic.slots[1]?.net;
    if (!net) throw new Error('test setup');
    net.ducats = slot.net.ducats
      .div(netPreview(s, 'h4').waterMult)
      .mul(maxMult * 1.01)
      .toString();
    const r = validateState(forged);
    expect(r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`).toBe('range at village.mechanic.slots.1.net.ducats');
    // The richest water exactly is fine.
    net.ducats = slot.net.ducats.div(netPreview(s, 'h4').waterMult).mul(maxMult).toString();
    expect(validateState(forged).ok).toBe(true);
  });

  it('land 1`s board is the one it always was', () => {
    const board = raidBoard(5, 20_000);
    const ids = REGIONS.khortytsia.map((r) => r.id as string);
    for (const o of board) expect(ids).toContain(o.region);
    expect(raidBoard(5, 20_000, 'khortytsia')).toEqual(board);
    expect(landOf('velykyi-luh').mechanic.kind).toBe('nets');
  });
});

describe('netAlerts — the «сіть повна» notification hook (M5-18)', () => {
  it('one alert per standing net, at its `until`, in slot order; a net back already and land 1 need none', () => {
    const s0 = luh(1, { catchTotal: STEP2 });
    const a = act(s0, set(0, 'h4'));
    const b = act(a.state, set(1, 'h1'));
    const until = (slot: number) => {
      const x = netsOf(b.state).slots[slot];
      return x?.kind === 'set' ? x.net.until : NaN;
    };
    expect(netAlerts(b.state)).toEqual([
      { slot: 0, at: until(0) },
      { slot: 1, at: until(1) },
    ]);
    // The short net is back (ready, not hauled yet): only the long one is still ahead.
    const later = advance(b.state, until(1)).state;
    expect(netAlerts(later)).toEqual([{ slot: 0, at: until(0) }]);
    expect(netAlerts(createInitialState({ seed: 1, now: T0 }))).toEqual([]);
  });
});
