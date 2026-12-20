// Story beats, rewards and the new stats (plan M2-22, SPEC §2.5, §3.10).
import { describe, expect, it } from 'vitest';
import { FARM, TAP } from '../../../src/content/economy.ts';
import { REWARD, type Reward } from '../../../src/content/rewards.ts';
import { STORY_BEATS, type StoryBeatId } from '../../../src/content/story.ts';
import { KHORTYTSIA_BUILDING_IDS, KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { applyAction, type CoreAction } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import { tiersOf } from '../../../src/core/economy.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { collectModifiers, farmIncomeRate } from '../../../src/core/modifiers.ts';
import { tick } from '../../../src/core/offline.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { dueBeats } from '../../../src/core/systems/story.ts';
import { grantReward, rewardAmount, rewardRates, type Granted } from '../../../src/core/systems/reward.ts';
import { weatherAt } from '../../../src/core/systems/meta-time.ts';
import { windAt } from '../../../src/core/systems/village-mechanics/wind.ts';
import { withOwnLevels } from './land1.ts';
import { land1, type Land1Village } from './land1.ts';
import { bloomed } from './prestige-states.ts';

const T0 = 1_763_400_000_000;
const SEC = 1000;
const HOUR = 3600 * SEC;

/** A game with money for anything and food for many Cossacks; no beat seen yet. */
function wealthy(seed = 5): GameState {
  const s = createInitialState({ seed, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(1e30), glory: Big.from(1e30) },
    village: {
      ...land1(s.village),
      levels: { field: 30, garden: 30, apiary: 30, windmill: 30, potter: 20, smithy: 10, tavern: 5, fair: 1 },
    },
  };
}

/** Raids won that bring the Характерник (content; M4-08). */
/** The beats of land 1, where every game here plays (another land's never fire in it, M5-04). */
const LAND1_BEATS = STORY_BEATS.filter((b) => b.land === 'khortytsia');
/** The beats a mid game can reach (the Bloom's «Вниз за пороги» needs the whole land: its own test below). */
const MID_BEATS = LAND1_BEATS.filter((b) => b.trigger.kind !== 'bloom');
const WINS = LAND1_BEATS.reduce((n, b) => (b.trigger.kind === 'raidsWon' ? Math.max(n, b.trigger.count) : n), 0);

/** A mid game whose beats (all but the start) are due but not fired: what an online or offline step must fire. */
function pending(seed = 9): GameState {
  const s = wealthy(seed);
  const levels = Object.fromEntries(KHORTYTSIA_BUILDING_IDS.map((id) => [id, 25])) as Land1Village['levels'];
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(5000), glory: Big.from(300) },
    army: { infantry: 12 },
    stats: { ...s.stats, hires: 12, raidsSent: WINS, raidsDone: WINS, raidsWon: WINS },
    village: { ...land1(s.village), levels, sichLevels: { ...s.village.sichLevels, maidan: 10, church: 1, kurins: 4 } },
  };
}

/** Relative difference (testing.md: Big values with a relative tolerance). */
const rel = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));
const TOL = 1e-9;

type Reached = Extract<GameEvent, { type: 'StoryBeatReached' }>;
const reached = (events: readonly GameEvent[]): Reached[] =>
  events.filter((e): e is Reached => e.type === 'StoryBeatReached');
const plainGrant = (g: Granted | null): unknown =>
  g === null ? null : { currency: g.currency, amount: typeof g.amount === 'number' ? g.amount : g.amount.toString() };
const summary = (events: readonly GameEvent[]): unknown[] =>
  reached(events).map((e) => ({ id: e.id, granted: plainGrant(e.granted) }));

describe('story beats fire once (M2-22, SPEC §2.5)', () => {
  it('the start beat fires on the first step of a new game, and never again', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    const a = advance(s, T0 + 100);
    expect(summary(a.events)).toEqual([{ id: 'khortytsia.shore', granted: null }]);
    expect(a.state.story.seen).toEqual(['khortytsia.shore']);
    const b = advance(a.state, T0 + HOUR);
    expect(reached(b.events)).toEqual([]);
    expect(b.state.story.seen).toEqual(['khortytsia.shore']);
  });

  it('a whole land played through actions: every beat fires exactly once, in the turn its trigger first holds', () => {
    let s = wealthy();
    let now = T0;
    const all: GameEvent[] = [];
    const firedBy: Partial<Record<StoryBeatId, string>> = {};
    const act = (action: CoreAction, label: string): void => {
      now += SEC;
      const r = applyAction(s, action, now);
      for (const e of reached(r.events)) firedBy[e.id] = label;
      all.push(...r.events);
      s = r.state;
    };
    act({ type: 'tap' }, 'tap');
    for (let i = 1; i <= 5; i++) act({ type: 'hire', n: 1 }, `hire ${String(i)}`);
    for (let i = 1; i <= 12; i++) act({ type: 'buySich', id: 'maidan', mode: 1 }, `maidan ${String(i)}`);
    for (const id of KHORTYTSIA_BUILDING_IDS) act({ type: 'buyBuilding', id, mode: 25 }, `farm ${id}`);
    for (let i = 1; i <= 3; i++) act({ type: 'buySich', id: 'church', mode: 1 }, `church ${String(i)}`);
    now += 8 * HOUR;
    all.push(...tick(s, now).events);

    // Every beat but «Характерник на Січі»: raids won come from raid claims (hero-beats.test.ts plays those).
    const played = MID_BEATS.filter((b) => b.trigger.kind !== 'raidsWon');
    const counts = new Map<string, number>();
    for (const e of reached(all)) counts.set(e.id, (counts.get(e.id) ?? 0) + 1);
    expect(Object.fromEntries(counts)).toEqual(Object.fromEntries(played.map((b) => [b.id, 1])));
    expect(firedBy).toEqual({
      'khortytsia.shore': 'tap',
      'khortytsia.messenger': 'hire 3',
      'khortytsia.council': 'maidan 10',
      'khortytsia.pokrova': 'church 1',
      'khortytsia.kobzar': 'farm tavern',
    });
    expect([...s.story.seen].sort()).toEqual(played.map((b) => b.id).sort());
  });

  it('a beat reward is credited at once: glory beats add their glory to the currency', () => {
    const s = pending();
    const r = advance(s, T0 + SEC);
    const granted = reached(r.events).map((e) => e.granted);
    let glory = Big.ZERO;
    for (const g of granted) if (g?.currency === 'glory') glory = glory.add(g.amount);
    expect(glory.gt(0)).toBe(true);
    const income = gloryRate(s, collectModifiers(s, T0)).mul(1);
    expect(rel(r.state.currencies.glory, s.currencies.glory.add(income).add(glory))).toBeLessThan(TOL);
  });
});

describe('«Вниз за пороги» (M5-15, SPEC §2.5): the Bloom of land 1', () => {
  it('fires once on the first step at the Bloom, with no reward (access, not a bonus)', () => {
    const s0 = bloomed(5);
    const s: GameState = { ...s0, story: { seen: s0.story.seen.filter((id) => id !== 'khortytsia.bloom') } };
    const at = s.time.lastSeen + SEC;
    const r = advance(s, at);
    expect(summary(r.events).filter((e) => (e as { id: string }).id === 'khortytsia.bloom')).toEqual([
      { id: 'khortytsia.bloom', granted: null },
    ]);
    expect(reached(advance(r.state, at + HOUR).events)).toEqual([]);
  });
});

describe('online step by step = offline in one step (M2-22 AC)', () => {
  const end = T0 + 8 * HOUR;

  it('advance: 5 s steps and one 8 h advance fire the same beats with the same rewards and the same lastSeen', () => {
    const s = pending();
    const offline = advance(s, end);
    let online = s;
    const events: GameEvent[] = [];
    for (let t = T0 + 5 * SEC; t <= end; t += 5 * SEC) {
      const r = advance(online, t);
      events.push(...r.events);
      online = r.state;
    }
    expect(summary(offline.events).length).toBe(MID_BEATS.length);
    expect(summary(events)).toEqual(summary(offline.events));
    expect(online.story.seen).toEqual(offline.state.story.seen);
    expect(online.time.lastSeen).toBe(offline.state.time.lastSeen);
    expect(online.time.lastSeen).toBe(end);
  });

  it('advance: the same purse whichever way the 8 h went (income + glory + the beat rewards)', () => {
    // A hero changes rates from his arrival on (M4-05: the otaman's power share), and a beat due across a gap fires
    // 5 s in online but at the end of one advance. Play never leaves a hero beat due across a gap — its trigger is met
    // only by an action, which checks the story at once (content test `story.test.ts`) — so the hero beats here are
    // seen and their heroes came, as after that action; every other beat is still due.
    const s0 = pending();
    const heroBeats = LAND1_BEATS.filter((b) => b.reward?.kind === 'unlock');
    expect(heroBeats.length).toBeGreaterThan(0);
    const s: GameState = {
      ...s0,
      story: { seen: [...s0.story.seen, ...heroBeats.map((b) => b.id)] },
      heroes: Object.fromEntries(heroBeats.flatMap((b) => (b.reward?.kind === 'unlock' ? [[b.reward.hero, 1]] : []))),
    };
    const offline = advance(s, end);
    let online = s;
    for (let t = T0 + 5 * SEC; t <= end; t += 5 * SEC) online = advance(online, t).state;
    expect(summary(offline.events).length).toBe(MID_BEATS.length - s.story.seen.length);
    expect(rel(online.currencies.ducats, offline.state.currencies.ducats)).toBeLessThan(TOL);
    expect(rel(online.currencies.glory, offline.state.currencies.glory)).toBeLessThan(TOL);
    expect(rel(online.village.lifetimeDucats, offline.state.village.lifetimeDucats)).toBeLessThan(TOL);
  });

  it('tick: 1 s ticks and one return after 8 h (applyOffline) fire the same beats with the same rewards', () => {
    const s = pending(13);
    const back = tick(s, end);
    expect(back.state.returnReport).not.toBeNull();
    let online = s;
    const events: GameEvent[] = [];
    for (let t = T0 + SEC; t <= end; t += SEC) {
      const r = tick(online, t);
      events.push(...r.events);
      online = r.state;
    }
    expect(summary(back.events)).toEqual(summary(events));
    expect(back.state.story.seen).toEqual(online.story.seen);
    expect(back.state.time.lastSeen).toBe(online.time.lastSeen);
    // The beat rewards are not held back in the return report: they are in the currency already.
    let glory = Big.ZERO;
    for (const e of reached(back.events)) if (e.granted?.currency === 'glory') glory = glory.add(e.granted.amount);
    expect(rel(back.state.currencies.glory, s.currencies.glory.add(glory))).toBeLessThan(TOL);
  });
});

describe('rewards in minutes (M2-22 AC, SPEC §3.10)', () => {
  const income: Reward = { kind: 'incomeMinutes', minutes: 10 };
  const glory: Reward = { kind: 'gloryMinutes', minutes: 4 };
  const amount = (g: Granted): number => (typeof g.amount === 'number' ? g.amount : g.amount.toNumber());

  it('N minutes = N × 60 s of the rate, whatever the scale: ×1000 scale and rates give exactly ×1000', () => {
    const rates = { income: Big.from(3), glory: Big.from(0.5) };
    const big = { income: Big.from(3000), glory: Big.from(500) };
    const land1 = { scale: 1, gloryScale: 1 };
    const land5 = { scale: 1000, gloryScale: 1000 };
    expect(rewardAmount(income, rates, land1)).toMatchObject({ currency: 'ducats' });
    expect(amount(rewardAmount(income, rates, land1))).toBeCloseTo(10 * 60 * 3, 9);
    expect(amount(rewardAmount(glory, rates, land1))).toBeCloseTo(4 * 60 * 0.5, 9);
    expect(amount(rewardAmount(income, big, land5)) / amount(rewardAmount(income, rates, land1))).toBeCloseTo(1000, 9);
    expect(amount(rewardAmount(glory, big, land5)) / amount(rewardAmount(glory, rates, land1))).toBeCloseTo(1000, 9);
  });

  it('with a rate near zero the floor holds, and it scales with the land too', () => {
    const zero = { income: Big.ZERO, glory: Big.ZERO };
    expect(amount(rewardAmount(income, zero, { scale: 1, gloryScale: 1 }))).toBe(10 * REWARD.minPerMinute.ducats);
    expect(amount(rewardAmount(income, zero, { scale: 1000, gloryScale: 7 }))).toBe(
      10 * REWARD.minPerMinute.ducats * 1000,
    );
    expect(amount(rewardAmount(glory, zero, { scale: 1000, gloryScale: 7 }))).toBe(4 * REWARD.minPerMinute.glory * 7);
  });

  it('pysanky are a plain count', () => {
    expect(rewardAmount({ kind: 'pysanky', n: 3 }, rewardRates(wealthy()), KHORTYTSIA)).toEqual({
      currency: 'pysanky',
      amount: 3,
    });
    const g = grantReward(wealthy(), { kind: 'pysanky', n: 3 });
    expect(g.state.currencies.pysanky).toBe(3);
  });

  it('the rates are the steady ones: the glory rate, and the income at a breeze (the wind of the moment does not count)', () => {
    // No fair (no deal of the day), and a breeze in the fog (no weather bonus, M6-07): the steady moment.
    const w = wealthy();
    const s = { ...w, village: withOwnLevels(w.village, { fair: 0 }) };
    let breeze = T0;
    while (windAt(s.seed, breeze) !== 'breeze' || weatherAt(s.seed, breeze) !== 'fog') breeze += 60 * SEC;
    const r = rewardRates(s);
    expect(rel(r.income, farmIncomeRate(s, collectModifiers(s, breeze)))).toBeLessThan(TOL);
    expect(rel(r.glory, gloryRate(s, collectModifiers(s, breeze)))).toBeLessThan(TOL);
    // In a storm the windmill earns ×3 — the reward rate does not follow it: the same rates as at the breeze.
    let storm = T0;
    while (windAt(s.seed, storm) !== 'storm') storm += 60 * SEC;
    expect(rel(r.income, farmIncomeRate(s, collectModifiers(s, storm)))).toBeGreaterThan(0.01);
    expect(rel(r.glory, gloryRate(s, collectModifiers(s, storm)))).toBeLessThan(TOL);
    expect(rewardRates(s)).toEqual(r);
  });

  it('granting income adds the ducats to the currency and to the land lifetime', () => {
    const w = wealthy();
    const s = { ...w, currencies: { ...w.currencies, ducats: Big.from(100) } };
    const g = grantReward(s, income);
    expect(g.granted.currency).toBe('ducats');
    const got = amount(g.granted);
    expect(got).toBeCloseTo(rewardRates(s).income.toNumber() * 600, 6);
    expect(g.state.currencies.ducats.sub(s.currencies.ducats).toNumber()).toBeCloseTo(got, 0);
    expect(g.state.village.lifetimeDucats.toNumber()).toBeCloseTo(got, 6);
  });
});

describe('refusals do not change with the story (M2-22 AC)', () => {
  it('a refused action at lastSeen leaves the very same state and only ActionRejected, though beats are due', () => {
    const s = { ...pending(), currencies: { ...pending().currencies, ducats: Big.ZERO, glory: Big.ZERO } };
    for (const action of [
      { type: 'buyBuilding', id: 'field', mode: 1 },
      { type: 'buySich', id: 'walls', mode: 1 },
      { type: 'hire', n: 1 },
      { type: 'claimReturn' },
    ] as const) {
      const r = applyAction(s, action, T0);
      expect(r.state).toBe(s);
      expect(r.events.map((e) => e.type)).toEqual(['ActionRejected']);
    }
  });
});

describe('stats (M2-22, SPEC §3.10)', () => {
  it('levelsBought counts farm and Sich levels, hires counts Cossacks, tapIncomeSec the taps’ income share', () => {
    const w = wealthy();
    let s = w;
    s = applyAction(s, { type: 'buyBuilding', id: 'field', mode: 10 }, T0 + SEC).state;
    s = applyAction(s, { type: 'buySich', id: 'walls', mode: 25 }, T0 + 2 * SEC).state;
    s = applyAction(s, { type: 'hire', n: 2 }, T0 + 3 * SEC).state;
    s = applyAction(s, { type: 'hire', n: 1 }, T0 + 4 * SEC).state;
    s = applyAction(s, { type: 'tap' }, T0 + 5 * SEC).state;
    s = applyAction(s, { type: 'tap' }, T0 + 5 * SEC + 1).state;
    expect(s.stats).toEqual({
      taps: 2,
      purchases: 2,
      levelsBought: 35,
      hires: 3,
      tapIncomeSec: 2 * TAP.incomeShare,
      // No raid action ran (v4 counters, M3-04).
      raidsSent: 0,
      raidsDone: 0,
      raidsWon: 0,
      // Nor a culture or hero one (v5 counters, M4-04).
      cultureRanks: 0,
      heroLevels: 0,
      // Nor a resettling, legacy or nets one (v6 counters, M5-06).
      resettles: 0,
      regaliaEarned: 0,
      legacyRanks: 0,
      netsSet: 0,
      netsHauled: 0,
      // v7 (M8-04): the tiers the two buys passed; nothing else of v7 ran.
      tiersReached:
        tiersOf([land1(s.village).levels.field], [s.village.sichLevels.walls]) -
        tiersOf([land1(w.village).levels.field], [w.village.sichLevels.walls]),
      pysankyEarned: 0,
      pysankySpent: 0,
      adsRewarded: 0,
      calendarClaims: 0,
      dailyClaims: 0,
      weeklyClaims: 0,
      storms: 0,
      // v9 (M6-06): no meta action ran.
      storks: 0,
      newsAnswered: 0,
      visitorBuffs: 0,
      achievementsClaimed: 0,
    });
  });

  it('a buy capped by the level maximum counts only the levels bought', () => {
    const w = wealthy();
    const s = { ...w, village: withOwnLevels(w.village, { fair: FARM.levelMax - 3 }) };
    expect(applyAction(s, { type: 'buyBuilding', id: 'fair', mode: 25 }, T0 + SEC).state.stats.levelsBought).toBe(3);
  });

  it('refused actions and over-cap taps count nothing', () => {
    const w = wealthy();
    const poor = { ...w, currencies: { ...w.currencies, ducats: Big.ZERO, glory: Big.ZERO } };
    let s = poor;
    for (const action of [
      { type: 'buyBuilding', id: 'field', mode: 1 },
      { type: 'buySich', id: 'walls', mode: 1 },
      { type: 'hire', n: 1 },
    ] as const)
      s = applyAction(s, action, T0).state;
    expect(s.stats).toEqual(poor.stats);
    for (let i = 0; i < TAP.maxPerSec + 3; i++) s = applyAction(s, { type: 'tap' }, T0 + 10).state;
    expect(s.stats.tapIncomeSec).toBeCloseTo(TAP.maxPerSec * TAP.incomeShare, 9);
  });
});

describe('a hero beat (M4-04, SPEC §2.5, ADR 013)', () => {
  /** maidan 10 and nothing else due: «Рада на майдані» is the beat the next check fires. */
  function atCouncil(seed = 4): GameState {
    const s = createInitialState({ seed, now: T0 });
    return {
      ...s,
      story: { seen: ['khortytsia.shore'] },
      village: { ...land1(s.village), sichLevels: { ...s.village.sichLevels, maidan: 10 } },
    };
  }
  type Joined = Extract<GameEvent, { type: 'HeroJoined' }>;
  const joined = (events: readonly GameEvent[]): Joined[] => events.filter((e): e is Joined => e.type === 'HeroJoined');

  it('Q16: «Рада на майдані» rewards the otaman himself, no glory', () => {
    expect(STORY_BEATS.find((b) => b.id === 'khortytsia.council')?.reward).toEqual({ kind: 'unlock', hero: 'otaman' });
  });

  it('the beat brings its hero at level 1 and emits HeroJoined right after StoryBeatReached (granted null)', () => {
    const s = atCouncil();
    const r = advance(s, T0 + SEC);
    expect(r.state.heroes).toEqual({ otaman: 1 });
    expect(r.state.stats.heroLevels).toBe(0);
    const story = r.events.filter((e) => e.type === 'StoryBeatReached' || e.type === 'HeroJoined');
    expect(story).toEqual([
      { type: 'StoryBeatReached', id: 'khortytsia.council', granted: null },
      { type: 'HeroJoined', id: 'otaman' },
    ]);
    // No glory beyond the second of passive glory.
    const income = gloryRate(s, collectModifiers(s, T0)).mul(1);
    expect(rel(r.state.currencies.glory, s.currencies.glory.add(income))).toBeLessThan(TOL);
    // Once: the next check fires nothing.
    const again = advance(r.state, T0 + HOUR);
    expect(joined(again.events)).toEqual([]);
    expect(again.state.heroes).toEqual({ otaman: 1 });
  });

  it('from an absence too: one 8 h advance and 5 s steps bring the same hero with the same events', () => {
    const s = atCouncil(6);
    const end = T0 + 8 * HOUR;
    const offline = advance(s, end);
    let online = s;
    const events: GameEvent[] = [];
    for (let t = T0 + 5 * SEC; t <= end; t += 5 * SEC) {
      const r = advance(online, t);
      events.push(...r.events);
      online = r.state;
    }
    expect(joined(offline.events)).toEqual([{ type: 'HeroJoined', id: 'otaman' }]);
    expect(joined(events)).toEqual(joined(offline.events));
    expect(online.heroes).toEqual(offline.state.heroes);
  });

  it('a hero already there (a crafted save with the beat unseen) keeps his level and does not join twice', () => {
    const s = { ...atCouncil(), heroes: { otaman: 5 } };
    const r = advance(s, T0 + SEC);
    expect(r.state.heroes).toEqual({ otaman: 5 });
    expect(joined(r.events)).toEqual([]);
    expect(r.state.story.seen).toContain('khortytsia.council');
  });
});

describe('beats of another land never fire here (M5-04, SPEC §2.5)', () => {
  it('a land-1 game, every land-1 beat met, sees only land-1 beats — never land 2’s (its start beat neither)', () => {
    const s = createInitialState({ seed: 3, now: T0 });
    const other = STORY_BEATS.filter((b) => b.land !== s.village.id).map((b) => b.id);
    expect(other.length).toBeGreaterThan(0);
    const due = dueBeats(wealthy(), []).map((b) => b.id);
    expect(due.length).toBeGreaterThan(0);
    for (const id of other) expect(due, id).not.toContain(id);
    const fired = advance(s, T0 + HOUR).events.flatMap((e) => (e.type === 'StoryBeatReached' ? [e.id] : []));
    expect(fired).toEqual(['khortytsia.shore']);
  });
});
