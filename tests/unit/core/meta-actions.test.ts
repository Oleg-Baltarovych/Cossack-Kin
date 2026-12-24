// M6-08 (plan M6 §0, AC 3, 4; ADR 026; SPEC §2.6, §3.3, §4.3): the stork and the visitors — the lazy `applyMeta`
// group. A stork's reward is fixed by (seed, slot): a reload or a repeat never changes it, time alone never catches;
// a visitor's tap sets a 30-min buff (a new one replaces the running one), the chumak pays at once; the buff is a
// temporary multiplier on top of the fold, cut by `advance`, never steady. Ads: once a catch, once a visit.
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES } from '../../../src/content/culture.ts';
import { ADS } from '../../../src/content/monetization.ts';
import { STORK } from '../../../src/content/meta.ts';
import { TEMPORARY_MAX, VISITOR_BUFFS } from '../../../src/content/meta-time.ts';
import { DAILY } from '../../../src/content/quests.ts';
import { VISITOR_SCHEDULE, type VisitorId } from '../../../src/content/visitors.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import type { Big } from '../../../src/core/big.ts';
import { cost } from '../../../src/core/economy.ts';
import { modifierBreakdown } from '../../../src/core/culture-selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { cheapestBuilding, collectModifiers, cultureNodeOpen, steadyModifiers } from '../../../src/core/modifiers.ts';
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
    // The same visit, 12 h away in local time: its start and the tap fall at night.
    const night = { ...s, settings: { ...s.settings, tzOffsetMin: 12 * 60 } };
    const local = (((v.start / MIN + 12 * 60) % 1440) + 1440) % 1440;
    if (local >= VISITOR_SCHEDULE.hours.from && local < VISITOR_SCHEDULE.hours.until) return; // a day visit in both zones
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
    const other = land.buildings.find((x) => x.id !== id && levelOf(s0.village, x.id) > 0);
    if (other !== undefined)
      expect(collectModifiers(s('korobeinyk'), ORDINARY + SEC).costMult).toBe(steadyModifiers(s0).costMult);
  });

  it('within TEMPORARY_MAX: the fair day and the potter, Pokrova and the kobzar', () => {
    const pokrova = Date.UTC(2026, 9, 1, 12);
    const s = game(7, pokrova);
    const at = pokrova + MIN;
    const fair = {
      ...s,
      boosts: { fairUntil: at + HOUR, visitor: { id: 'hanchar' as const, until: at + HOUR, doubled: false } },
    };
    expect(collectModifiers(fair, at).incomeMult / steadyModifiers(fair).incomeMult).toBeLessThanOrEqual(
      TEMPORARY_MAX.income + 1e-12,
    );
    const glory = {
      ...s,
      boosts: { fairUntil: 0, visitor: { id: 'kobzar' as const, until: at + HOUR, doubled: false } },
    };
    expect(collectModifiers(glory, at).gloryMult / steadyModifiers(glory).gloryMult).toBeLessThanOrEqual(
      TEMPORARY_MAX.glory + 1e-12,
    );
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
