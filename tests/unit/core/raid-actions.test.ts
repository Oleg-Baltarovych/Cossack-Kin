// Raid actions (plan M3-05, SPEC §3.4, ADR 012): startRaid / claimRaid / claimAllRaids — the roll comes from the state
import { LAND1_BEAT_IDS } from './land1.ts';
// advanced to `now` and is stored as rolled; the claim grants exactly what was rolled (shown = granted); refusals leave
// the state as it is and say why; the start time is the effective time (never a raw clock behind the game's time).
import { describe, expect, it } from 'vitest';

import { relicsOfLand } from '../../../src/content/relics.ts';

/** Land 1's relics: these games are in Khortytsia (M5-13: a land's raids find only its own). */
const RELIC_IDS = relicsOfLand('khortytsia').map((r) => r.id);
import type { RaidTierId } from '../../../src/content/raids.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { createRng } from '../../../src/core/rng.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { chainSteps, questDay } from '../../../src/core/systems/quests.ts';
import { previewRaid, raidBoard, type RaidRoll, type RaidSlot } from '../../../src/core/systems/raids.ts';
import { rollRaid } from '../../../src/core/systems/raids-actions.ts';
import { withOwnLevels } from './land1.ts';

const T0 = 1_763_400_000_000; // 2025-11-17 17:20 UTC
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const IDLE: RaidSlot = { kind: 'idle' };

/** A land-1 game with an army that can send any tier, every story beat seen (beats are story.test's business). */
function game(o: { infantry?: number; rngSeed?: number; slots?: readonly RaidSlot[]; at?: number } = {}): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  const at = o.at ?? T0;
  return {
    ...s,
    rng: createRng(o.rngSeed ?? 3),
    time: { lastSeen: at, maxSeen: at, created: T0 },
    story: { seen: [...LAND1_BEAT_IDS] },
    village: withOwnLevels(s.village, { field: 30, garden: 12, windmill: 8 }),
    army: { infantry: o.infantry ?? 2000 },
    stats: { ...s.stats, hires: o.infantry ?? 2000 },
    raids: { slots: o.slots ?? [IDLE, IDLE, IDLE], rumorDay: -1, pity: 0 },
  };
}

const start = (slot: number, tier: RaidTierId): Action => ({ type: 'startRaid', slot, tier });
const claim = (slot: number): Action => ({ type: 'claimRaid', slot });
const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const rejected = (events: readonly GameEvent[]): string | undefined => of(events, 'ActionRejected')[0]?.reason;
const gate = (s: GameState): string => {
  const r = validateState(JSON.parse(JSON.stringify(s)));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
const rollIn = (s: GameState, slot: number): RaidRoll => {
  const x = s.raids.slots[slot];
  if (!x || x.kind === 'idle') throw new Error(`slot ${String(slot)} is idle`);
  return x.raid;
};
/** Sends `tier` into `slot` and lets it come back (advance past returnAt). */
function sentAndBack(s: GameState, slot: number, tier: RaidTierId, now = s.time.lastSeen): GameState {
  const sent = applyAny(s, start(slot, tier), now).state;
  return advance(sent, rollIn(sent, slot).returnAt).state;
}

/** A game on a day after which the h4 offer moves to another region; throws if none within 30 days. */
function dayWithH4Change(): GameState {
  const h4 = (day: number) => raidBoard(5, day).find((o) => o.tier === 'h4')?.region;
  for (let i = 0; i < 30; i++) {
    const g = game({ at: T0 + i * DAY });
    const d = questDay(g);
    if (h4(d) !== h4(d + 1)) return g;
  }
  throw new Error('the h4 region never changes between two days in 30 days');
}

describe('startRaid (M3-05)', () => {
  it('stores what rollRaid rolls on the state advanced to now: the roll, the RNG, rumorDay; raidsSent + 1; pity kept', () => {
    const s = game();
    const now = T0 + 10 * MIN;
    const want = rollRaid(advance(s, now).state, 'h1', now);
    const r = applyAny(s, start(1, 'h1'), now);
    expect(r.state.raids.slots).toEqual([IDLE, { kind: 'running', raid: want.roll }, IDLE]);
    expect(r.state.rng).toEqual(want.rng);
    // v6 (Q15): the pity moves on the claim, never at the start.
    expect(r.state.raids.pity).toBe(s.raids.pity);
    expect(r.state.raids.rumorDay).toBe(want.rumorDay);
    expect(r.state.stats.raidsSent).toBe(1);
    expect(want.roll.startedAt).toBe(now);
    expect(of(r.events, 'RaidStarted')).toEqual([
      { type: 'RaidStarted', slot: 1, region: want.roll.region, tier: 'h1', returnAt: want.roll.returnAt },
    ]);
    expect(gate(r.state)).toBe('ok');
  });

  it('the income up to the click is earned first, then the roll (its loot is at the advanced levels and time)', () => {
    const s = game();
    const now = T0 + 2 * HOUR;
    const r = applyAny(s, start(0, 'm5'), now);
    expect(r.state.currencies.ducats.gt(s.currencies.ducats)).toBe(true);
    expect(rollIn(r.state, 0).startedAt).toBe(now);
  });

  it('the board day comes from the time after advance: a start past midnight takes the new day’s region', () => {
    const before = dayWithH4Change();
    const dayNow = questDay(before);
    const nextDayAt = before.time.lastSeen + DAY;
    const r = applyAny(before, start(0, 'h4'), nextDayAt);
    const want = raidBoard(5, dayNow + 1).find((o) => o.tier === 'h4')?.region;
    expect(rollIn(r.state, 0).region).toBe(want);
    expect(rollIn(r.state, 0).region).not.toBe(raidBoard(5, dayNow).find((o) => o.tier === 'h4')?.region);
  });

  it('the card shown before the start is what the slot will grant (honest preview, §0.1 П3)', () => {
    for (let rngSeed = 1; rngSeed <= 12; rngSeed++) {
      const s = game({ rngSeed });
      const card = previewRaid(s, 'h4');
      const raid = rollIn(applyAny(s, start(0, 'h4'), T0).state, 0);
      const shown = raid.success ? card.success : card.failure;
      expect(raid.loot.ducats.eq(shown.ducats)).toBe(true);
      expect(raid.loot.glory.eq(shown.glory)).toBe(true);
      expect(raid.region).toBe(card.region);
    }
  });

  it('two starts on the same day use the rumour once (rumorDay), and the RNG moves on between them', () => {
    const s = game();
    const day = questDay(s);
    const tier = raidBoard(5, day).find((o) => o.rumor !== null)?.tier;
    if (!tier) throw new Error('no rumour');
    const first = applyAny(s, start(0, tier), T0).state;
    const second = applyAny(first, start(1, tier), T0).state;
    expect(rollIn(first, 0).rumor).toBe(true);
    expect(first.raids.rumorDay).toBe(day);
    expect(rollIn(second, 1).rumor).toBe(false);
    expect(second.rng).not.toEqual(first.rng);
    expect(second.stats.raidsSent).toBe(2);
  });

  it.each([
    ['a slot below 0', -1, 'm5', 'range'],
    ['a closed slot (past RAIDS.slots)', 2, 'm5', 'range'],
    ['a fractional slot', 0.5, 'm5', 'range'],
    ['an unknown tier', 0, 'd1' as RaidTierId, 'range'],
  ] as const)(
    'refuses %s: the state advanced to now (here = the input) + ActionRejected(%s)',
    (_, slot, tier, reason) => {
      const s = game();
      const r = applyAny(s, start(slot, tier), T0);
      expect(r.state).toBe(s);
      expect(r.events).toEqual([{ type: 'ActionRejected', action: 'startRaid', reason }]);
    },
  );

  it('refusal contract: the result is exactly advance(s, now).state — slots and RNG as they were, nothing else', () => {
    const busy = applyAny(game(), start(0, 'h8'), T0).state;
    const later = T0 + 20 * MIN;
    const advanced = advance(busy, later).state;
    const refusals: [Action, string][] = [
      [start(0, 'm5'), 'slotBusy'],
      [start(1, 'd1' as RaidTierId), 'range'],
      [claim(0), 'notReturned'],
      [claim(1), 'notReturned'],
      [{ type: 'claimAllRaids' }, 'notReturned'],
    ];
    for (const [action, reason] of refusals) {
      const r = applyAny(busy, action, later);
      expect(r.state, action.type).toEqual(advanced);
      expect(r.state.rng, action.type).toEqual(busy.rng);
      expect(r.state.raids, action.type).toEqual(busy.raids);
      expect(r.events.at(-1), action.type).toEqual({ type: 'ActionRejected', action: action.type, reason });
      expect(r.events.slice(0, -1), action.type).toEqual(advance(busy, later).events);
    }
    const weak = game({ infantry: 1 });
    const r = applyAny(weak, start(0, 'h8'), later);
    expect(r.state).toEqual(advance(weak, later).state);
    expect(rejected(r.events)).toBe('power');
  });

  it('refuses a busy slot (running or returned) and a weak army, with the state unchanged', () => {
    const busy = applyAny(game(), start(0, 'm5'), T0).state;
    const r1 = applyAny(busy, start(0, 'm5'), T0);
    expect(r1.state).toBe(busy);
    expect(rejected(r1.events)).toBe('slotBusy');
    const back = advance(busy, T0 + HOUR).state;
    expect(rejected(applyAny(back, start(0, 'm5'), T0 + HOUR).events)).toBe('slotBusy');
    const weak = game({ infantry: 1 });
    const r2 = applyAny(weak, start(0, 'h8'), T0);
    expect(r2.state).toBe(weak);
    expect(r2.events).toEqual([{ type: 'ActionRejected', action: 'startRaid', reason: 'power' }]);
  });

  it('clock set back: the raid starts at the effective time (lastSeen), and the save gate accepts the state', () => {
    // created = lastSeen: a raw `now` before it would be below `created` and the gate would refuse its own save.
    const s = {
      ...game({ at: T0 + HOUR }),
      time: { lastSeen: T0 + HOUR, maxSeen: T0 + 2 * HOUR, created: T0 + HOUR },
      // A game created then (v6: the tribute pool starts at its creation at the earliest).
      tribute: { claimedAt: T0 + HOUR },
    };
    const r = applyAny(s, start(0, 'h1'), T0 - DAY);
    const raid = rollIn(r.state, 0);
    expect(raid.startedAt).toBe(T0 + HOUR);
    expect(raid.startedAt).toBeGreaterThanOrEqual(r.state.time.created);
    expect(raid.startedAt).toBeLessThanOrEqual(r.state.time.maxSeen);
    expect(r.state.time.lastSeen).toBe(T0 + HOUR);
    expect(gate(r.state)).toBe('ok');
  });

  it('completes the chain step «Відправ похід» (raid1) in the same turn', () => {
    const s = game();
    const index = chainSteps(s).findIndex((x) => x.id === 'khortytsia.raid1');
    const atStep: GameState = { ...s, quests: { ...s.quests, chain: { kind: 'listed', index, base: 0 } } };
    const r = applyAny(atStep, start(0, 'm5'), T0);
    expect(of(r.events, 'QuestCompleted')).toContainEqual({
      type: 'QuestCompleted',
      kind: 'chain',
      id: 'khortytsia.raid1',
    });
  });
});

describe('claimRaid (M3-05)', () => {
  /** A returned raid of `tier` whose roll was a success (or not), searched over RNG seeds. */
  function returnedWith(tier: RaidTierId, pick: (r: RaidRoll) => boolean, infantry = 2000): GameState {
    for (let rngSeed = 1; rngSeed < 400; rngSeed++) {
      const back = sentAndBack(game({ rngSeed, infantry }), 0, tier);
      if (pick(rollIn(back, 0))) return back;
    }
    throw new Error('no such roll');
  }

  it('grants the loot exactly as rolled, adds the relic, counts the raid done and won, frees the slot', () => {
    const back = returnedWith('h8', (r) => r.success && r.loot.relic !== null && r.loot.pysanky > 0);
    const raid = rollIn(back, 0);
    const now = back.time.lastSeen;
    const r = applyAny(back, claim(0), now);
    const c = r.state.currencies;
    expect(c.ducats.eq(back.currencies.ducats.add(raid.loot.ducats))).toBe(true);
    expect(c.glory.eq(back.currencies.glory.add(raid.loot.glory))).toBe(true);
    expect(c.pysanky).toBe(back.currencies.pysanky + raid.loot.pysanky);
    expect(r.state.village.lifetimeDucats.eq(back.village.lifetimeDucats.add(raid.loot.ducats))).toBe(true);
    expect(r.state.relics).toEqual([raid.loot.relic]);
    expect(r.state.stats).toMatchObject({ raidsSent: 1, raidsDone: 1, raidsWon: 1 });
    expect(r.state.raids.slots[0]).toEqual(IDLE);
    expect(of(r.events, 'RaidClaimed')).toEqual([
      {
        type: 'RaidClaimed',
        slot: 0,
        // M3-12: the chest window names the raid it opens (the slot is idle by the time the event arrives).
        tier: raid.tier,
        region: raid.region,
        success: true,
        granted: { ducats: raid.loot.ducats, glory: raid.loot.glory, pysanky: raid.loot.pysanky },
        relic: raid.loot.relic,
      },
    ]);
    expect(of(r.events, 'RelicFound')).toEqual([{ type: 'RelicFound', id: raid.loot.relic }]);
    expect(gate(r.state)).toBe('ok');
  });

  it('a failed raid grants its share, counts done but not won, and finds no relic', () => {
    // 600 against P 900: a chance below 1.
    const back = returnedWith('h8', (r) => !r.success, 600);
    const raid = rollIn(back, 0);
    const r = applyAny(back, claim(0), back.time.lastSeen);
    expect(raid.loot.ducats.gt(0)).toBe(true);
    expect(r.state.currencies.ducats.eq(back.currencies.ducats.add(raid.loot.ducats))).toBe(true);
    expect(r.state.stats).toMatchObject({ raidsDone: 1, raidsWon: 0 });
    expect(r.state.relics).toEqual([]);
    expect(of(r.events, 'RelicFound')).toEqual([]);
    expect(of(r.events, 'RaidClaimed')[0]).toMatchObject({ slot: 0, success: false, relic: null });
  });

  it('a raid claimed 30 days after it came back gives the same loot (it never spoils, Q9)', () => {
    const back = returnedWith('h4', (r) => r.success);
    const raid = rollIn(back, 0);
    const later = advance(back, back.time.lastSeen + 30 * DAY).state;
    expect(later.raids.slots[0]).toEqual({ kind: 'returned', raid });
    const now = later.time.lastSeen;
    const r = applyAny(later, claim(0), now);
    expect(r.state.currencies.ducats.eq(later.currencies.ducats.add(raid.loot.ducats))).toBe(true);
    expect(r.state.currencies.glory.eq(later.currencies.glory.add(raid.loot.glory))).toBe(true);
  });

  it('refuses an idle slot, a running one and a slot out of range, with the state unchanged', () => {
    const s = game();
    const r1 = applyAny(s, claim(0), T0);
    expect(r1.state).toBe(s);
    expect(r1.events).toEqual([{ type: 'ActionRejected', action: 'claimRaid', reason: 'notReturned' }]);
    const running = applyAny(s, start(0, 'h1'), T0).state;
    const r2 = applyAny(running, claim(0), T0 + MIN);
    expect(r2.state.raids).toBe(running.raids);
    expect(rejected(r2.events)).toBe('notReturned');
    for (const slot of [-1, 3, 1.5]) expect(rejected(applyAny(s, claim(slot), T0).events)).toBe('range');
  });

  it('claimAllRaids claims every returned slot in slot order and leaves the running one', () => {
    let s = applyAny(game(), start(0, 'm5'), T0).state;
    s = applyAny(s, start(1, 'm30'), T0).state;
    s = advance(s, T0 + 31 * MIN).state;
    const a = rollIn(s, 0);
    const b = rollIn(s, 1);
    const r = applyAny(s, { type: 'claimAllRaids' }, T0 + 31 * MIN);
    expect(of(r.events, 'RaidClaimed').map((e) => e.slot)).toEqual([0, 1]);
    expect(r.state.currencies.ducats.eq(s.currencies.ducats.add(a.loot.ducats).add(b.loot.ducats))).toBe(true);
    expect(r.state.raids.slots).toEqual([IDLE, IDLE, IDLE]);
    expect(r.state.stats.raidsDone).toBe(2);

    let mixed = applyAny(game(), start(0, 'm5'), T0).state;
    mixed = applyAny(mixed, start(1, 'h1'), T0).state;
    mixed = advance(mixed, T0 + 10 * MIN).state;
    const m = applyAny(mixed, { type: 'claimAllRaids' }, T0 + 10 * MIN);
    expect(of(m.events, 'RaidClaimed').map((e) => e.slot)).toEqual([0]);
    expect(m.state.raids.slots[1]?.kind).toBe('running');
  });

  it('claimAllRaids with nothing returned is refused (notReturned), the state unchanged', () => {
    const s = game();
    const r = applyAny(s, { type: 'claimAllRaids' }, T0);
    expect(r.state).toBe(s);
    expect(r.events).toEqual([{ type: 'ActionRejected', action: 'claimAllRaids', reason: 'notReturned' }]);
  });

  it('every relic once: claims over many raids never give a duplicate', () => {
    let s = game({ rngSeed: 9 });
    for (let i = 0; i < 60 && s.relics.length < RELIC_IDS.length; i++) {
      s = sentAndBack(s, 0, 'h8');
      s = applyAny(s, claim(0), s.time.lastSeen).state;
    }
    expect(new Set(s.relics).size).toBe(s.relics.length);
    expect(s.relics.length).toBe(RELIC_IDS.length);
    expect(gate(s)).toBe('ok');
  });
});

describe('claimRaid again: «Ще раз» as one action (M3-09 review, §0.1 П12)', () => {
  const again = (slot: number): Action => ({ type: 'claimRaid', slot, again: true });

  it('grants the loot, then starts the same tier from the same slot — both event sets, one state', () => {
    const back = sentAndBack(game(), 1, 'm30');
    const rolled = rollIn(back, 1);
    const r = applyAny(back, again(1), back.time.lastSeen);
    expect(rejected(r.events)).toBeUndefined();
    const [claimed] = of(r.events, 'RaidClaimed');
    expect(claimed?.slot).toBe(1);
    expect(claimed?.granted.ducats.eq(rolled.loot.ducats)).toBe(true);
    expect(r.state.currencies.ducats.sub(back.currencies.ducats).eq(rolled.loot.ducats)).toBe(true);
    const [started] = of(r.events, 'RaidStarted');
    expect([started?.slot, started?.tier]).toEqual([1, 'm30']);
    // The claim's events come first: listeners see the loot before the new start.
    expect(r.events.findIndex((e) => e.type === 'RaidClaimed')).toBeLessThan(
      r.events.findIndex((e) => e.type === 'RaidStarted'),
    );
    expect(rollIn(r.state, 1).tier).toBe('m30');
    expect(rollIn(r.state, 1).startedAt).toBe(back.time.lastSeen);
    expect(r.state.stats.raidsDone).toBe(back.stats.raidsDone + 1);
    expect(r.state.stats.raidsSent).toBe(back.stats.raidsSent + 1);
    expect(gate(r.state)).toBe('ok');
  });

  it('equals claimRaid then startRaid of the same tier at the same time', () => {
    const back = sentAndBack(game(), 0, 'h1');
    const at = back.time.lastSeen;
    const one = applyAny(back, again(0), at).state;
    const two = applyAny(applyAny(back, claim(0), at).state, start(0, 'h1'), at).state;
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
  });

  it('power below the tier now: the claim stands, the start is refused with its reason, the slot is idle', () => {
    const back = sentAndBack(game({ infantry: 2000 }), 0, 'h8');
    const weak = { ...back, army: { infantry: 40 } };
    expect(previewRaid(weak, 'h8').blocked).toBe('power');
    const r = applyAny(weak, again(0), weak.time.lastSeen);
    expect(of(r.events, 'RaidClaimed')).toHaveLength(1);
    expect(of(r.events, 'RaidStarted')).toHaveLength(0);
    expect(of(r.events, 'RaidAgainRefused')).toEqual([
      { type: 'RaidAgainRefused', slot: 0, tier: 'h8', reason: 'power' },
    ]);
    // Not an ActionRejected: the claim did happen.
    expect(rejected(r.events)).toBeUndefined();
    expect(r.state.raids.slots[0]?.kind).toBe('idle');
    expect(r.state.currencies.ducats.gt(weak.currencies.ducats)).toBe(true);
  });

  it('nothing back: refused like claimRaid, nothing started', () => {
    const s = game();
    const r = applyAny(s, again(0), T0);
    expect(rejected(r.events)).toBe('notReturned');
    expect(of(r.events, 'RaidStarted')).toHaveLength(0);
  });
});
