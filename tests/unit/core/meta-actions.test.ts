// M6-08 (plan M6 §0, AC 3, 4; ADR 026; SPEC §2.6, §3.3, §4.3): the stork and the visitors — the lazy `applyMeta`
// group. A stork's reward is fixed by (seed, slot): a reload or a repeat never changes it, time alone never catches;
// a visitor's tap sets a 30-min buff (a new one replaces the running one), the chumak pays at once; the buff is a
// temporary multiplier on top of the fold, cut by `advance`, never steady. Ads: once a catch, once a visit.
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES } from '../../../src/content/culture.ts';
import { ADS } from '../../../src/content/monetization.ts';
import { STORK, VISITOR_BUFFS } from '../../../src/content/meta.ts';
import { TEMPORARY_MAX } from '../../../src/content/meta-time.ts';
import { DAILY } from '../../../src/content/quests.ts';
import { VISITOR_SCHEDULE, type VisitorId } from '../../../src/content/visitors.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import type { Big } from '../../../src/core/big.ts';
import { bulkCost, cost } from '../../../src/core/economy.ts';
import { autoBuyEveryMs, autoBuyStep } from '../../../src/core/auto-buy.ts';
import { FARM } from '../../../src/content/economy.ts';
import { cultureClaimable, cultureView } from '../../../src/core/culture-selectors.ts';
import { modifierBreakdown } from '../../../src/core/sources-selectors.ts';
import { nearestShort } from '../../../src/core/hint-selectors.ts';
import { farmRowView } from '../../../src/core/selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { levelOf } from '../../../src/core/levels.ts';
import {
  cheapestBuilding,
  collectModifiers,
  costMultOf,
  cultureNodeOpen,
  steadyModifiers,
} from '../../../src/core/modifiers.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { hashUnit } from '../../../src/core/rng.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { adOffer, adRefs } from '../../../src/core/systems/ads.ts';
import { culturePrice } from '../../../src/core/systems/culture.ts';
import { poolNeeds } from '../../../src/core/systems/day-roll.ts';
import { storkFlight, storkSlot } from '../../../src/core/systems/stork.ts';
import { rewardAmount, rewardRates } from '../../../src/core/systems/reward.ts';
import { visitOfSlot, visitSlot, type Visit } from '../../../src/core/systems/visitors.ts';
import { landOf } from '../../../src/content/lands.ts';
import { LAND1_BEAT_IDS, withOwnLevels } from './land1.ts';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
/** An ordinary day (no holiday) and a Koliada one. */
const ORDINARY = Date.UTC(2026, 10, 17, 12);
const KOLIADA = Date.UTC(2026, 11, 26, 12);
const BUFF_MS = VISITOR_BUFFS.durationSec * SEC;

const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const rejected = (events: readonly GameEvent[]): string | undefined => of(events, 'ActionRejected')[0]?.reason;
const rel = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));
const gate = (s: GameState): string => {
  const r = validateState(JSON.parse(JSON.stringify(s)));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
/** Runs an action through its group and checks the state it leaves against the save gate. */
function run(s: GameState, a: Action, now: number): { state: GameState; events: readonly GameEvent[] } {
  const r = applyAny(s, a, now);
  expect(gate(r.state), a.type).toBe('ok');
  return r;
}
const ad = (placement: 'stork' | 'visitor', ref: number, shownAt?: number): Action =>
  shownAt === undefined
    ? { type: 'adReward', placement, ref, proof: 'rewarded' }
    : { type: 'adReward', placement, ref, proof: 'rewarded', shownAt };
const SHOW_LIMIT_MS = ADS.showLimitSec * SEC;

/** A land-1 game at `now` with income and glory (every beat seen, the farm levelled, an army). */
function game(seed: number, now: number): GameState {
  const s = createInitialState({ seed, now });
  return {
    ...s,
    story: { seen: [...LAND1_BEAT_IDS] },
    army: { infantry: 12 },
    stats: { ...s.stats, hires: 12 },
    currencies: { ...s.currencies, glory: s.currencies.glory.add(1e6) },
    village: {
      ...withOwnLevels(s.village, { field: 40, garden: 35, apiary: 30, windmill: 27, potter: 20, tavern: 8 }),
      sichLevels: { ...s.village.sichLevels, walls: 6, kurins: 4, maidan: 3 },
    },
  };
}

const paysPysanka = (seed: number, slot: number): boolean => hashUnit(seed, slot) < STORK.pysankaChance;

/** The first stork slot from `from` whose catch pays a pysanka (`pysanka`) or income. */
function storkSlotFrom(seed: number, from: number, pysanka: boolean): number {
  for (let slot = storkSlot(from) + 1; slot < storkSlot(from) + 1000; slot++)
    if (paysPysanka(seed, slot) === pysanka) return slot;
  throw new Error('no such stork slot');
}

/** The first visit by `who` after `from` that begins in the visitors' hours (UTC). */
function visitFrom(seed: number, from: number, who: (v: VisitorId) => boolean): Visit {
  for (let slot = visitSlot(from) + 1; slot < visitSlot(from) + 5000; slot++) {
    const v = visitOfSlot(seed, slot);
    const minutes = ((v?.start ?? 0) / MIN) % 1440;
    if (
      v &&
      who(v.visitor) &&
      minutes >= VISITOR_SCHEDULE.hours.from + 1 &&
      minutes < VISITOR_SCHEDULE.hours.until - 30
    )
      return v;
  }
  throw new Error('no such visit');
}
/** A visit by a visitor who leaves a buff of `kind`. */
const visitOfKind = (seed: number, from: number, kind: string): Visit =>
  visitFrom(seed, from, (v) => VISITOR_BUFFS.buffs[v].kind === kind);

describe('catchStork (SPEC §3.3, Q4)', () => {
  it('an income catch: `incomeSec` of steady income, StorkCaught { slot, granted }, the slot and the count stored', () => {
    const slot = storkSlotFrom(1, ORDINARY, false);
    const f = storkFlight(1, slot);
    const s = advance(game(1, ORDINARY), f.start).state;
    const r = run(s, { type: 'catchStork', slot }, f.start + SEC);
    const at = advance(s, f.start + SEC).state;
    const want = rewardAmount(
      { kind: 'incomeMinutes', minutes: STORK.incomeSec / 60 },
      rewardRates(at),
      landOf(at.village.id),
    );
    const [e] = of(r.events, 'StorkCaught');
    expect(e?.slot).toBe(slot);
    expect(e?.granted).toEqual(want);
    expect(rel(r.state.currencies.ducats.sub(at.currencies.ducats), want.amount as Big)).toBeLessThan(1e-9);
    expect(r.state.stork).toEqual({ slot });
    expect(r.state.stats.storks).toBe(1);
    expect(r.state.rng).toEqual(s.rng);
  });

  it('a pysanka catch pays one pysanka; in Koliada two (the pysanky of play, review M6-04 a)', () => {
    for (const [day, n] of [
      [ORDINARY, 1],
      [KOLIADA, 2],
    ] as const) {
      const slot = storkSlotFrom(2, day, true);
      const f = storkFlight(2, slot);
      const s = advance(game(2, day), f.start).state;
      const r = run(s, { type: 'catchStork', slot }, f.start + SEC);
      expect(of(r.events, 'StorkCaught')[0]?.granted).toEqual({ currency: 'pysanky', amount: n * STORK.pysanky });
      expect(r.state.currencies.pysanky - s.currencies.pysanky).toBe(n * STORK.pysanky);
      expect(r.state.stats.pysankyEarned - s.stats.pysankyEarned).toBe(n * STORK.pysanky);
    }
  });

  it('refusals: notFlying before, after and for another slot; caught for a slot already caught', () => {
    const slot = storkSlotFrom(3, ORDINARY, false);
    const f = storkFlight(3, slot);
    const s = advance(game(3, ORDINARY), f.start - 2 * SEC).state;
    expect(rejected(run(s, { type: 'catchStork', slot }, f.start - SEC).events)).toBe('notFlying');
    expect(rejected(run(s, { type: 'catchStork', slot }, f.end).events)).toBe('notFlying');
    expect(rejected(run(s, { type: 'catchStork', slot: slot + 1 }, f.start).events)).toBe('notFlying');
    const caught = run(s, { type: 'catchStork', slot }, f.start).state;
    const again = run(caught, { type: 'catchStork', slot }, f.start + SEC);
    expect(rejected(again.events)).toBe('caught');
    expect(again.state.stats.storks).toBe(1);
    expect(again.state.currencies.pysanky).toBe(caught.currencies.pysanky);
  });

  it('a reload or a later moment of the flight never changes the roll', () => {
    for (const slot of [storkSlotFrom(4, ORDINARY, false), storkSlotFrom(4, ORDINARY, true)]) {
      const f = storkFlight(4, slot);
      const s = advance(game(4, ORDINARY), f.start).state;
      const loaded = validateState(JSON.parse(JSON.stringify(s)));
      if (!loaded.ok) throw new Error('the gate refused the test state');
      const a = of(run(s, { type: 'catchStork', slot }, f.start).events, 'StorkCaught')[0]?.granted.currency;
      const b = of(run(loaded.state, { type: 'catchStork', slot }, f.end - 1).events, 'StorkCaught')[0]?.granted
        .currency;
      expect(a).toBe(paysPysanka(4, slot) ? 'pysanky' : 'ducats');
      expect(b).toBe(a);
    }
  });

  it('offline catches nothing; a flight that passed while away cannot be caught on return', () => {
    const s = game(5, ORDINARY);
    const off = applyOffline(s, ORDINARY + 8 * HOUR);
    expect(off.state.stats.storks).toBe(0);
    expect(off.state.stork).toEqual({ slot: -1 });
    expect(of(off.events, 'StorkCaught')).toEqual([]);
    const past = storkSlot(ORDINARY + HOUR);
    expect(rejected(run(off.state, { type: 'catchStork', slot: past }, ORDINARY + 8 * HOUR).events)).toBe('notFlying');
  });
});

describe('«▶ 10 хв» on a stork (SPEC §4.3): an income catch, within the window, once a catch', () => {
  it('tops the catch up to `adIncomeSec`, then is capped for this catch', () => {
    const slot = storkSlotFrom(6, ORDINARY, false);
    const f = storkFlight(6, slot);
    const caught = run(advance(game(6, ORDINARY), f.start).state, { type: 'catchStork', slot }, f.start).state;
    expect(adRefs(caught, 'stork')).toEqual([slot]);
    const offer = adOffer(caught, 'stork', slot, f.start, { noAds: false });
    expect(offer.kind).toBe('ready');
    const r = run(caught, ad('stork', slot), f.start + 31 * SEC);
    const [e] = of(r.events, 'StorkToppedUp');
    const at = advance(caught, f.start + 31 * SEC).state;
    const want = rewardAmount(
      { kind: 'incomeMinutes', minutes: (STORK.adIncomeSec - STORK.incomeSec) / 60 },
      rewardRates(at),
      landOf(at.village.id),
    );
    expect(e?.granted).toEqual(want);
    expect(of(r.events, 'AdRewarded')).toHaveLength(1);
    // Past the shared cooldown, still the same catch: capped.
    const later = f.start + (ADS.cooldownSec.watched + 32) * SEC;
    expect(rejected(run(r.state, ad('stork', slot), later).events)).toBe('cap');
  });

  it('locked for a pysanka catch, after the window, and for a slot not caught', () => {
    const p = storkSlotFrom(7, ORDINARY, true);
    const fp = storkFlight(7, p);
    const caughtP = run(advance(game(7, ORDINARY), fp.start).state, { type: 'catchStork', slot: p }, fp.start).state;
    expect(rejected(run(caughtP, ad('stork', p), fp.start + SEC).events)).toBe('locked');
    const i = storkSlotFrom(7, ORDINARY, false);
    const fi = storkFlight(7, i);
    const caughtI = run(advance(game(7, ORDINARY), fi.start).state, { type: 'catchStork', slot: i }, fi.start).state;
    expect(rejected(run(caughtI, ad('stork', i), fi.end + STORK.adWindowSec * SEC).events)).toBe('locked');
    expect(rejected(run(caughtI, ad('stork', i - 1), fi.start + SEC).events)).toBe('locked');
  });
});

describe('tapVisitor (SPEC §2.6, Q6)', () => {
  it('a buff of `durationSec` from the tap: VisitorTapped, the slot and the count stored; a repeat is claimed', () => {
    const v = visitOfKind(1, ORDINARY, 'income');
    const s = advance(game(1, ORDINARY), v.start).state;
    const r = run(s, { type: 'tapVisitor', slot: v.slot }, v.start + SEC);
    const until = v.start + SEC + BUFF_MS;
    expect(r.state.boosts.visitor).toEqual({ id: v.visitor, until, doubled: false });
    expect(r.state.visitors).toEqual({ slot: v.slot });
    expect(r.state.stats.visitorBuffs).toBe(1);
    expect(of(r.events, 'VisitorTapped')[0]).toEqual({
      type: 'VisitorTapped',
      slot: v.slot,
      visitor: v.visitor,
      until,
      granted: null,
    });
    expect(rejected(run(r.state, { type: 'tapVisitor', slot: v.slot }, v.start + 2 * SEC).events)).toBe('claimed');
  });

  it('the chumak pays his minutes of steady income at once and leaves the running buff alone', () => {
    const v = visitFrom(2, ORDINARY, (id) => VISITOR_BUFFS.buffs[id].kind === 'now');
    const before = { id: 'kobzar' as const, until: v.start + 20 * MIN, doubled: false };
    const s0 = advance(game(2, ORDINARY), v.start).state;
    const s = { ...s0, boosts: { ...s0.boosts, visitor: before }, stats: { ...s0.stats, visitorBuffs: 1 } };
    const r = run(s, { type: 'tapVisitor', slot: v.slot }, v.start);
    const buff = VISITOR_BUFFS.buffs[v.visitor];
    if (buff.kind !== 'now') throw new Error('the chumak pays at once');
    const want = rewardAmount(buff.reward, rewardRates(s), landOf(s.village.id));
    expect(of(r.events, 'VisitorTapped')[0]?.granted).toEqual(want);
    expect(rel(r.state.currencies.ducats.sub(s.currencies.ducats), want.amount as Big)).toBeLessThan(1e-9);
    expect(r.state.boosts.visitor).toEqual(before);
    expect(r.state.stats.visitorBuffs).toBe(2);
  });

  it('a new buff replaces the running one: buffs never stack (M6-06 review)', () => {
    const a = visitOfKind(3, ORDINARY, 'income');
    const b = visitOfKind(3, a.end, 'glory');
    const first = run(advance(game(3, ORDINARY), a.start).state, { type: 'tapVisitor', slot: a.slot }, a.start).state;
    const second = run(first, { type: 'tapVisitor', slot: b.slot }, b.start).state;
    expect(second.boosts.visitor).toEqual({ id: b.visitor, until: b.start + BUFF_MS, doubled: false });
    expect(collectModifiers(second, b.start).incomeMult).toBeCloseTo(steadyModifiers(second).incomeMult, 12);
  });

  it('notVisiting: no visit, another slot, or a visit that is all night in the player zone (render shows none)', () => {
    const v = visitOfKind(4, ORDINARY, 'income');
    const s = advance(game(4, ORDINARY), v.start - 2 * SEC).state;
    expect(rejected(run(s, { type: 'tapVisitor', slot: v.slot }, v.start - SEC).events)).toBe('notVisiting');
    expect(rejected(run(s, { type: 'tapVisitor', slot: v.slot + 1 }, v.start).events)).toBe('notVisiting');
    // The same visit in a zone where it starts at 02:00 local: its start and the tap fall at night.
    const utc = Math.floor(v.start / MIN) % 1440;
    const tz = 2 * 60 - utc < -12 * 60 ? 2 * 60 - utc + 1440 : 2 * 60 - utc;
    const night = { ...s, settings: { ...s.settings, tzOffsetMin: tz } };
    expect(rejected(run(night, { type: 'tapVisitor', slot: v.slot }, v.start + SEC).events)).toBe('notVisiting');
  });
});

describe('the buff in the economy: on top of the fold, never steady (ADR 026)', () => {
  it('the potter (income), the kobzar (glory), the lirnyk (culture prices) while it runs; ×1 after', () => {
    const s = game(5, ORDINARY);
    const steady = steadyModifiers(s);
    const at = ORDINARY + MIN;
    const withBuff = (id: VisitorId): GameState => ({
      ...s,
      boosts: { ...s.boosts, visitor: { id, until: at + MIN, doubled: false } },
      stats: { ...s.stats, visitorBuffs: 1 },
    });
    const buff = <K extends string>(id: VisitorId, kind: K) => {
      const b = VISITOR_BUFFS.buffs[id];
      if (b.kind !== kind) throw new Error(`${id} is no ${kind} buff`);
      return b as Extract<typeof b, { kind: K }>;
    };
    expect(collectModifiers(withBuff('hanchar'), at).incomeMult / collectModifiers(s, at).incomeMult).toBeCloseTo(
      buff('hanchar', 'income').mult,
      12,
    );
    expect(collectModifiers(withBuff('kobzar'), at).gloryMult / collectModifiers(s, at).gloryMult).toBeCloseTo(
      buff('kobzar', 'glory').mult,
      12,
    );
    expect(collectModifiers(withBuff('lirnyk'), at).cultureCostMult / steady.cultureCostMult).toBeCloseTo(
      1 - buff('lirnyk', 'cultureCost').cut,
      12,
    );
    for (const id of ['hanchar', 'kobzar', 'lirnyk', 'korobeinyk'] as const) {
      expect(steadyModifiers(withBuff(id)), id).toEqual(steady);
      expect(collectModifiers(withBuff(id), at + MIN), id).toEqual(collectModifiers(s, at + MIN));
    }
    // The sources window: its own `visitor` field = what the economy uses.
    const b = modifierBreakdown(advance(withBuff('hanchar'), at).state, 'incomeMult');
    expect(b.visitor).toBeCloseTo(buff('hanchar', 'income').mult, 12);
    expect(modifierBreakdown(advance(s, at).state, 'incomeMult').visitor).toBe(1);
  });

  it('the lirnyk lowers a culture rank price as bought; the korobeinyk the cheapest next level only', () => {
    const s0 = advance(game(6, ORDINARY), ORDINARY + SEC).state;
    const s = (id: VisitorId): GameState => ({
      ...s0,
      boosts: { ...s0.boosts, visitor: { id, until: ORDINARY + 20 * MIN, doubled: false } },
      stats: { ...s0.stats, visitorBuffs: 1 },
    });
    const node = CULTURE_NODES.find((n) => n.row === 1 && cultureNodeOpen(n, s0));
    if (node === undefined) throw new Error('a root culture node');
    const lirnyk = VISITOR_BUFFS.buffs.lirnyk;
    const full = culturePrice(node, 0, 1, steadyModifiers(s0).cultureCostMult);
    const r = run(s('lirnyk'), { type: 'buyCulture', id: node.id }, ORDINARY + 2 * SEC);
    const spent = advance(s('lirnyk'), ORDINARY + 2 * SEC).state.currencies.glory.sub(r.state.currencies.glory);
    expect(of(r.events, 'CultureBought')).toHaveLength(1);
    expect(rel(spent, full.mul(1 - lirnyk.cut))).toBeLessThan(1e-9);

    const k = VISITOR_BUFFS.buffs.korobeinyk;
    const id = cheapestBuilding(s0);
    if (id === null) throw new Error('a building to buy');
    const land = landOf(s0.village.id);
    const b = land.buildings.find((x) => x.id === id);
    if (b === undefined) throw new Error(id);
    const price = cost(b, levelOf(s0.village, id), land.scale, steadyModifiers(s0).costMult);
    const poor = (v: VisitorId | null): GameState => {
      const x = v === null ? s0 : s(v);
      return { ...x, currencies: { ...x.currencies, ducats: price.mul(1 - k.cut).mul(1 + 1e-9) } };
    };
    expect(rejected(run(poor(null), { type: 'buyBuilding', id, mode: 1 }, ORDINARY + SEC).events)).toBe('ducats');
    const bought = run(poor('korobeinyk'), { type: 'buyBuilding', id, mode: 1 }, ORDINARY + SEC);
    expect(of(bought.events, 'BuildingUpgraded')).toHaveLength(1);
    // Another building: the steady price, charged in full.
    const other = land.buildings.find((x) => x.id !== id);
    if (other === undefined) throw new Error('a second building');
    const mods = collectModifiers(s('korobeinyk'), ORDINARY + SEC);
    expect(costMultOf(mods, other.id)).toBe(steadyModifiers(s0).costMult);
    expect(costMultOf(mods, id)).toBeCloseTo(steadyModifiers(s0).costMult * (1 - k.cut), 12);
    const fullOther = cost(other, levelOf(s0.village, other.id), land.scale, steadyModifiers(s0).costMult);
    const rich = s('korobeinyk');
    const r2 = run(rich, { type: 'buyBuilding', id: other.id, mode: 1 }, ORDINARY + SEC);
    expect(of(r2.events, 'BuildingUpgraded')).toHaveLength(1);
    expect(rel(rich.currencies.ducats.sub(r2.state.currencies.ducats), fullOther)).toBeLessThan(1e-12);
  });

  it('within TEMPORARY_MAX, exactly: the fair day eats the potter, Pokrova the kobzar; Kupala keeps all of it', () => {
    const pokrova = Date.UTC(2026, 9, 1, 12);
    const kupala = Date.UTC(2026, 5, 23, 23);
    const ratio = (
      t: number,
      visitor: { id: VisitorId } | null,
      fairUntil: number,
      field: 'incomeMult' | 'gloryMult',
    ) => {
      const s = game(7, t);
      const x: GameState = {
        ...s,
        boosts: { fairUntil, visitor: visitor && { id: visitor.id, until: t + 2 * HOUR, doubled: false } },
      };
      return collectModifiers(x, t + MIN)[field] / steadyModifiers(x)[field];
    };
    const hanchar = VISITOR_BUFFS.buffs.hanchar.mult;
    const kobzar = VISITOR_BUFFS.buffs.kobzar.mult;
    // Income: the potter alone ×1.1; on a fair day ×2 × min(1.1, 2 / 2) = ×2.
    expect(ratio(ORDINARY, { id: 'hanchar' }, 0, 'incomeMult')).toBeCloseTo(hanchar, 12);
    expect(ratio(ORDINARY, { id: 'hanchar' }, ORDINARY + HOUR, 'incomeMult')).toBeCloseTo(TEMPORARY_MAX.income, 12);
    expect(ratio(ORDINARY, null, ORDINARY + HOUR, 'incomeMult')).toBeCloseTo(TEMPORARY_MAX.income, 12);
    // Glory: Pokrova ×2 × min(1.25, 1) = ×2; Kupala ×1.5 × min(1.25, 2 / 1.5) = ×1.875 (the clamp does not bite).
    expect(ratio(pokrova, { id: 'kobzar' }, 0, 'gloryMult')).toBeCloseTo(TEMPORARY_MAX.glory, 12);
    expect(ratio(kupala, null, 0, 'gloryMult')).toBeCloseTo(1.5, 12);
    expect(ratio(kupala, { id: 'kobzar' }, 0, 'gloryMult')).toBeCloseTo(1.5 * kobzar, 12);
    expect(ratio(ORDINARY, { id: 'kobzar' }, 0, 'gloryMult')).toBeCloseTo(kobzar, 12);
  });

  it('the end is a breakpoint: VisitorBuffEnded once, and 0.1 s ticks = one advance across it', () => {
    const s0 = game(8, ORDINARY);
    const end = ORDINARY + 20 * MIN;
    const s: GameState = { ...s0, boosts: { ...s0.boosts, visitor: { id: 'hanchar', until: end, doubled: false } } };
    const once = advance(s, ORDINARY + HOUR);
    expect(of(once.events, 'VisitorBuffEnded')).toEqual([{ type: 'VisitorBuffEnded', at: end, id: 'hanchar' }]);
    let ticked: GameState = s;
    let ended = 0;
    for (let t = ORDINARY + 100; t <= ORDINARY + HOUR; t += 100) {
      const r = advance(ticked, t);
      ended += of(r.events, 'VisitorBuffEnded').length;
      ticked = r.state;
    }
    expect(ended).toBe(1);
    expect(rel(ticked.currencies.ducats, once.state.currencies.ducats)).toBeLessThan(1e-3);
    // The buff really paid: more than the same hour without it.
    const plain = advance(s0, ORDINARY + HOUR).state;
    expect(once.state.currencies.ducats.gt(plain.currencies.ducats)).toBe(true);
  });
});

describe('«▶ ×2 тривалість» on a visitor (SPEC §4.3): once a visit, a running buff of that visit', () => {
  it('doubles the length, then is capped; locked for the chumak and after the buff ends', () => {
    const v = visitOfKind(9, ORDINARY, 'glory');
    const tapped = run(advance(game(9, ORDINARY), v.start).state, { type: 'tapVisitor', slot: v.slot }, v.start).state;
    expect(adRefs(tapped, 'visitor')).toEqual([v.slot]);
    const r = run(tapped, ad('visitor', v.slot), v.start + SEC);
    expect(r.state.boosts.visitor).toEqual({
      id: v.visitor,
      until: v.start + ADS.placements.visitor.reward.mult * BUFF_MS,
      doubled: true,
    });
    expect(of(r.events, 'VisitorBuffDoubled')).toHaveLength(1);
    const later = v.start + (ADS.cooldownSec.watched + 2) * SEC;
    expect(rejected(run(r.state, ad('visitor', v.slot), later).events)).toBe('cap');
    expect(rejected(run(tapped, ad('visitor', v.slot), v.start + BUFF_MS).events)).toBe('locked');

    const c = visitFrom(9, ORDINARY, (id) => VISITOR_BUFFS.buffs[id].kind === 'now');
    const paid = run(advance(game(9, ORDINARY), c.start).state, { type: 'tapVisitor', slot: c.slot }, c.start).state;
    expect(rejected(run(paid, ad('visitor', c.slot), c.start + SEC).events)).toBe('locked');
  });
});

describe('«Злови лелеку» in the daily pool (SPEC §3.10)', () => {
  it('a storks row, needed only once the first stork is caught (the day of a game without one does not move)', () => {
    expect(DAILY.pool.filter((q) => q.requires === 'storks').map((q) => q.goal.stat)).toEqual(['storks']);
    const s = game(10, ORDINARY);
    expect(poolNeeds(s)).not.toContain('storks');
    expect(poolNeeds({ ...s, stats: { ...s.stats, storks: 1 } })).toContain('storks');
  });
});

describe("a watched ad always pays (review M6-08): the window is the offer's, at the show's start", () => {
  it('the stork: offered inside the window, granted after it ends — paid; a forged start never opens it', () => {
    const slot = storkSlotFrom(11, ORDINARY, false);
    const f = storkFlight(11, slot);
    const caught = run(advance(game(11, ORDINARY), f.start).state, { type: 'catchStork', slot }, f.start).state;
    const close = f.end + STORK.adWindowSec * SEC;
    const shown = close - SEC;
    expect(adOffer(advance(caught, shown).state, 'stork', slot, shown, { noAds: false }).kind).toBe('ready');
    const end = close + 40 * SEC;
    const paid = run(caught, ad('stork', slot, shown), end);
    expect(of(paid.events, 'StorkToppedUp')).toHaveLength(1);
    // No show start (an old caller), one after the action, one past the show limit: the action's own time.
    expect(rejected(run(caught, ad('stork', slot), end).events)).toBe('locked');
    expect(rejected(run(caught, ad('stork', slot, end + SEC), end).events)).toBe('locked');
    const late = shown + SHOW_LIMIT_MS + SEC;
    expect(rejected(run(caught, ad('stork', slot, shown), late).events)).toBe('locked');
    // The cap still holds: the same catch again, past the cooldown.
    const again = end + (ADS.cooldownSec.watched + 1) * SEC;
    expect(rejected(run(paid.state, ad('stork', slot, shown), again).events)).toBe('cap');
  });

  it('the visitor: offered while the buff runs, granted after its end — the full extra length from the grant', () => {
    const v = visitOfKind(12, ORDINARY, 'income');
    const tapped = run(advance(game(12, ORDINARY), v.start).state, { type: 'tapVisitor', slot: v.slot }, v.start).state;
    const until = tapped.boosts.visitor?.until ?? 0;
    const shown = until - SEC;
    const end = until + 40 * SEC;
    const paid = run(tapped, ad('visitor', v.slot, shown), end);
    const extra = (ADS.placements.visitor.reward.mult - 1) * BUFF_MS;
    expect(paid.state.boosts.visitor).toEqual({ id: v.visitor, until: end + extra, doubled: true });
    expect(of(paid.events, 'VisitorBuffDoubled')[0]?.until).toBe(end + extra);
    // Granted inside the buff: from its end, as before.
    expect(run(tapped, ad('visitor', v.slot, shown), until - 1).state.boosts.visitor?.until).toBe(until + extra);
    expect(rejected(run(tapped, ad('visitor', v.slot), end).events)).toBe('locked');
    expect(rejected(run(tapped, ad('visitor', v.slot, end + SEC), end).events)).toBe('locked');
    const again = end + (ADS.cooldownSec.watched + 1) * SEC;
    expect(rejected(run(paid.state, ad('visitor', v.slot, shown), again).events)).toBe('cap');
  });
});

describe('preview = charge under a buff (review M6-08): the row, the hint and the culture card price what the buy spends', () => {
  const T = ORDINARY + SEC;
  const buffedAt = (s0: GameState, id: VisitorId | null): GameState =>
    id === null
      ? s0
      : {
          ...s0,
          boosts: { ...s0.boosts, visitor: { id, until: ORDINARY + 20 * MIN, doubled: false } },
          stats: { ...s0.stats, visitorBuffs: 1 },
        };
  /** A land-1 game at `T` where every building but the cheapest stands at the cap (the hint can name only it). */
  function onlyCheapest(seed: number): { s0: GameState; id: ReturnType<typeof cheapestBuilding> & string } {
    const g = advance(game(seed, ORDINARY), T).state;
    const id = cheapestBuilding(g);
    if (id === null) throw new Error('a building to buy');
    const capped = Object.fromEntries(
      landOf(g.village.id)
        .buildings.filter((b) => b.id !== id)
        .map((b) => [b.id, FARM.levelMax]),
    );
    const s0 = { ...g, village: withOwnLevels(g.village, capped) };
    expect(cheapestBuilding(s0)).toBe(id);
    return { s0, id };
  }
  const withDucats = (s: GameState, d: Big): GameState => ({ ...s, currencies: { ...s.currencies, ducats: d } });

  it('farmRowView ×1/×10/×25/MAX under the korobeinyk: its count and price are the levels and ducats the buy takes', () => {
    const { s0, id } = onlyCheapest(13);
    const land = landOf(s0.village.id);
    const b = land.buildings.find((x) => x.id === id);
    if (b === undefined) throw new Error(id);
    // A purse for 30 discounted levels (MAX buys them all; the ducats left keep the sums exact in Big).
    const cut = steadyModifiers(s0).costMult * (1 - VISITOR_BUFFS.buffs.korobeinyk.cut);
    const purse = bulkCost(b, levelOf(s0.village, id), 30, land.scale, cut).mul(1 + 1e-9);
    const rich = withDucats(buffedAt(s0, 'korobeinyk'), purse);
    expect(farmRowView(rich, id, 'max').count).toBe(30);
    for (const mode of [1, 10, 25, 'max'] as const) {
      const v = farmRowView(rich, id, mode);
      const r = run(rich, { type: 'buyBuilding', id, mode }, T);
      expect(levelOf(r.state.village, id) - levelOf(rich.village, id), String(mode)).toBe(v.count);
      expect(rel(rich.currencies.ducats.sub(r.state.currencies.ducats), v.price), String(mode)).toBeLessThan(1e-12);
    }
  });

  it('MAX with the cut buys the levels the discounted purse covers (more than without), at the discounted sum', () => {
    const { s0, id } = onlyCheapest(14);
    const land = landOf(s0.village.id);
    const b = land.buildings.find((x) => x.id === id);
    if (b === undefined) throw new Error(id);
    const level = levelOf(s0.village, id);
    const steady = steadyModifiers(s0).costMult;
    const cut = steady * (1 - VISITOR_BUFFS.buffs.korobeinyk.cut);
    // A purse of exactly 5 discounted levels: 4 at the full price (the cut is 20 %, five discounted < five full).
    const purse = bulkCost(b, level, 5, land.scale, cut).mul(1 + 1e-9);
    const plain = run(withDucats(s0, purse), { type: 'buyBuilding', id, mode: 'max' }, T);
    const cheap = run(withDucats(buffedAt(s0, 'korobeinyk'), purse), { type: 'buyBuilding', id, mode: 'max' }, T);
    const bought = (r: { state: GameState }): number => levelOf(r.state.village, id) - level;
    expect(bought(cheap)).toBe(5);
    expect(bought(plain)).toBeLessThan(5);
    expect(rel(purse.sub(cheap.state.currencies.ducats), bulkCost(b, level, 5, land.scale, cut))).toBeLessThan(1e-12);
  });

  it('nearestShort: a purse of the discounted price is short without the korobeinyk, not with him', () => {
    const { s0, id } = onlyCheapest(15);
    const land = landOf(s0.village.id);
    const b = land.buildings.find((x) => x.id === id);
    if (b === undefined) throw new Error(id);
    const k = withDucats(buffedAt(s0, 'korobeinyk'), farmRowView(buffedAt(s0, 'korobeinyk'), id, 1).price);
    expect(nearestShort(k, 1, 'farm')).toBeNull();
    expect(of(run(k, { type: 'buyBuilding', id, mode: 1 }, T).events, 'BuildingUpgraded')).toHaveLength(1);
    const plain = withDucats(s0, k.currencies.ducats);
    expect(nearestShort(plain, 1, 'farm')).toBe(id);
    expect(rejected(run(plain, { type: 'buyBuilding', id, mode: 1 }, T).events)).toBe('ducats');
  });

  it('«Господар» buys with the cut: a purse covering only the discounted price buys under the korobeinyk', () => {
    const { s0, id } = onlyCheapest(16);
    const steward = (x: GameState): GameState => ({
      ...x,
      legacyTree: { ...x.legacyTree, steward: 1 },
      settings: { ...x.settings, autoBuy: true },
    });
    const k = steward(buffedAt(s0, 'korobeinyk'));
    expect(autoBuyEveryMs(k)).not.toBeNull();
    const purse = farmRowView(k, id, 1).price;
    const bought = autoBuyStep(withDucats(k, purse), T);
    expect(bought?.events.filter((e) => e.type === 'BuildingUpgraded')).toHaveLength(1);
    expect(autoBuyStep(withDucats(steward(s0), purse), T)).toBeNull();
  });

  it('cultureView prices a rank as the lirnyk sells it; the red dot keeps the steady price (lit once, not by a buff)', () => {
    const s0 = advance(game(17, ORDINARY), T).state;
    const node = CULTURE_NODES.find((n) => n.row === 1 && cultureNodeOpen(n, s0));
    if (node === undefined) throw new Error('a root culture node');
    const full = culturePrice(node, 0, 1, steadyModifiers(s0).cultureCostMult);
    const cheap = full.mul(1 - VISITOR_BUFFS.buffs.lirnyk.cut);
    // Glory for the discounted rank only.
    const l = { ...buffedAt(s0, 'lirnyk'), currencies: { ...s0.currencies, glory: cheap.mul(1 + 1e-9) } };
    const card = cultureView(l)
      .branches.flatMap((b) => b.nodes)
      .find((n) => n.id === node.id);
    expect(card?.blocked).toBeNull();
    const price = card?.price;
    if (price == null) throw new Error('a price on the card');
    const r = run(l, { type: 'buyCulture', id: node.id }, T);
    expect(of(r.events, 'CultureBought')).toHaveLength(1);
    expect(rel(l.currencies.glory.sub(r.state.currencies.glory), price)).toBeLessThan(1e-12);
    expect(rel(price, cheap)).toBeLessThan(1e-12);
    // The dot reads the steady price: this purse lights nothing; a full one does.
    const others = (x: GameState): GameState => ({
      ...x,
      culture: Object.fromEntries(CULTURE_NODES.filter((n) => n.id !== node.id).map((n) => [n.id, n.maxRank])),
    });
    expect(cultureClaimable(others(l))).toBe(false);
    expect(cultureClaimable(others({ ...l, currencies: { ...l.currencies, glory: full.mul(1 + 1e-9) } }))).toBe(true);
  });
});

describe('a visit at the edge of the visitors’ day (review M6-08): its start or the tap in the hours', () => {
  /**
   * A visit (seed 1) and a zone that puts the local `edge` (minutes) at its middle — in whole-quarter zones a visit
   * never crosses an hour (it lies inside its 15-min slot), so the edge case needs a zone such as UTC+0:05.
   */
  function across(edge: number): { v: Visit; tz: number; at: number } {
    const v = visitFrom(1, ORDINARY, () => true);
    const mid = Math.floor((v.start + v.end) / 2 / MIN) * MIN;
    const utc = (mid / MIN) % 1440;
    let tz = edge - utc;
    if (tz < -12 * 60) tz += 1440;
    if (tz > 14 * 60) tz -= 1440;
    return { v, tz, at: mid };
  }
  const zoned = (g: GameState, tz: number): GameState => ({ ...g, settings: { ...g.settings, tzOffsetMin: tz } });

  it('begun before 06:00, tapped after: taken; tapped before: notVisiting', () => {
    const { v, tz, at } = across(VISITOR_SCHEDULE.hours.from);
    const s = advance(zoned(game(1, v.start - MIN), tz), v.start).state;
    expect(rejected(run(s, { type: 'tapVisitor', slot: v.slot }, at - SEC).events)).toBe('notVisiting');
    expect(of(run(s, { type: 'tapVisitor', slot: v.slot }, at).events, 'VisitorTapped')).toHaveLength(1);
  });

  it('begun before 21:00, tapped after: taken (render took it up by day and keeps it walking)', () => {
    const { v, tz, at } = across(VISITOR_SCHEDULE.hours.until);
    const s = advance(zoned(game(1, v.start - MIN), tz), v.start).state;
    expect(of(run(s, { type: 'tapVisitor', slot: v.slot }, at + SEC).events, 'VisitorTapped')).toHaveLength(1);
  });
});

describe('the kobzar visit while the hero Кобзар is in the village (owner, 2026-12-24): the hero gives the buff', () => {
  it('a kobzar slot is tapped as usual with the hero present: the glory buff runs', () => {
    const v = visitFrom(18, ORDINARY, (id) => id === 'kobzar');
    const g = game(18, ORDINARY);
    const s = advance({ ...g, heroes: { ...g.heroes, kobzar: 1 } }, v.start).state;
    const r = run(s, { type: 'tapVisitor', slot: v.slot }, v.start + SEC);
    expect(r.state.boosts.visitor).toEqual({ id: 'kobzar', until: v.start + SEC + BUFF_MS, doubled: false });
  });
});

describe('applyOffline with a buff ending inside a fair window and inside Pokrova (review M6-08)', () => {
  const POKROVA = Date.UTC(2026, 9, 1, 12);
  const at = (s: GameState, id: 'hanchar' | 'kobzar', until: number, fairUntil: number): GameState => ({
    ...s,
    boosts: { fairUntil, visitor: { id, until, doubled: false } },
    stats: { ...s.stats, visitorBuffs: 1 },
  });

  it('ducats: the potter inside a fair day adds nothing offline (clamped), and offline = the ticks', () => {
    const t0 = ORDINARY;
    const g = game(19, t0);
    const end = t0 + 2 * HOUR;
    const fair = { ...g, boosts: { ...g.boosts, fairUntil: t0 + HOUR } };
    const s = at(g, 'hanchar', t0 + 25 * MIN, t0 + HOUR);
    const off = applyOffline(s, end).state.returnReport;
    const base = applyOffline(fair, end).state.returnReport;
    if (off === null || base === null) throw new Error('return reports expected');
    expect(rel(off.ducats, base.ducats)).toBeLessThan(1e-9);
    let ticked = s;
    for (let t = t0 + SEC; t <= end; t += SEC) ticked = advance(ticked, t).state;
    const ducats = ticked.currencies.ducats.sub(s.currencies.ducats);
    expect(rel(off.ducats, ducats.mul(collectModifiers(s, t0).offlineMult))).toBeLessThan(1e-6);
    // Without the fair the same buff pays offline.
    const bare = applyOffline(at(g, 'hanchar', t0 + 25 * MIN, 0), end).state.returnReport;
    const none = applyOffline(g, end).state.returnReport;
    expect(bare?.ducats.gt(none?.ducats ?? bare.ducats)).toBe(true);
  });

  it('glory: the kobzar inside Pokrova adds nothing offline (clamped); on an ordinary day he does', () => {
    const g = game(20, POKROVA);
    const end = POKROVA + 2 * HOUR;
    const off = applyOffline(at(g, 'kobzar', POKROVA + 25 * MIN, 0), end).state.returnReport;
    const base = applyOffline(g, end).state.returnReport;
    if (off === null || base === null) throw new Error('return reports expected');
    expect(rel(off.glory, base.glory)).toBeLessThan(1e-9);
    const o = game(20, ORDINARY);
    const buffed = applyOffline(at(o, 'kobzar', ORDINARY + 25 * MIN, 0), ORDINARY + 2 * HOUR).state.returnReport;
    const plain = applyOffline(o, ORDINARY + 2 * HOUR).state.returnReport;
    expect(buffed?.glory.gt(plain?.glory ?? buffed.glory)).toBe(true);
  });
});
