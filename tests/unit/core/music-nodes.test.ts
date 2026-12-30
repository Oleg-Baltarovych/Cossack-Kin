// The two nodes past the top of «Музика» (plan M6-10, Q11; SPEC §3.5): «Колядки» — a share of the pysanky of play in the
// winter months, «Троїсті музики» — a share of the fair day's multiplier. The share of 1–5 pysanky is a fraction: it is
// rounded by a draw fixed by (seed, pysanky earned), so many small gains bring the promised share and a preview equals
// its grant.
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES, maxRankByLand, type CultureNodeId } from '../../../src/content/culture.ts';
import { FAIR_INCOME_MULT } from '../../../src/content/economy.ts';
import type { EffectKind } from '../../../src/content/effects.ts';
import { NEWS_REWARDS, STORK, VISITOR_BUFFS } from '../../../src/content/meta.ts';
import { ADS, CALENDAR } from '../../../src/content/monetization.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { cultureView } from '../../../src/core/culture-selectors.ts';
import { modifierBreakdown, sourcesAmount } from '../../../src/core/sources-selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { newsView } from '../../../src/core/meta-selectors.ts';
import { collectModifiers, fairMultAt, steadyModifiers } from '../../../src/core/modifiers.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { adOffer } from '../../../src/core/systems/ads.ts';
import { storkPaysPysanka } from '../../../src/core/systems/meta-actions.ts';
import { holidayAt } from '../../../src/core/systems/meta-time.ts';
import { playPysanky } from '../../../src/core/systems/play-pysanky.ts';
import { earnPysanky } from '../../../src/core/systems/reward.ts';
import { storkFlight, storkSlot } from '../../../src/core/systems/stork.ts';
import { withOwnLevels } from './land1.ts';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A winter week and no holiday; a winter week inside Koliada; an autumn week (ADR 031). */
const WINTER = Date.UTC(2027, 0, 25, 12);
const KOLIADA = Date.UTC(2026, 11, 28, 12);
const AUTUMN = Date.UTC(2026, 11, 22, 12);

const perRank = (id: CultureNodeId, kind: EffectKind): number => {
  const e = CULTURE_NODES.find((n) => n.id === id)?.effects.find((x) => x.kind === kind);
  if (e === undefined) throw new Error(`${id}: no ${kind}`);
  return e.perRank;
};
const maxRank = (id: CultureNodeId): number => {
  const n = CULTURE_NODES.find((x) => x.id === id);
  if (n === undefined) throw new Error(id);
  return maxRankByLand(n, 'khortytsia');
};
const CAROLS = perRank('music.koliadky', 'pysankyMult');
const TRIO = perRank('music.troisti', 'fairMult');

function game(at: number, culture: GameState['culture'] = {}, seed = 5): GameState {
  const s = createInitialState({ seed, now: at });
  const cultureRanks = Object.values(culture).reduce((a, b) => a + b, 0);
  return {
    ...s,
    culture,
    stats: { ...s.stats, cultureRanks },
    village: withOwnLevels(s.village, { field: 30, tavern: 1, fair: 5 }),
  };
}
const earned = (s: GameState, n: number): GameState => ({
  ...s,
  currencies: { ...s.currencies, pysanky: n },
  stats: { ...s.stats, pysankyEarned: n },
});
const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
function run(s: GameState, a: Action, now: number): { state: GameState; events: readonly GameEvent[] } {
  const r = applyAny(s, a, now, { noAds: false });
  const v = validateState(JSON.parse(JSON.stringify(r.state)));
  expect(v.ok ? 'ok' : `${v.error.reason} at ${v.error.path}`, a.type).toBe('ok');
  return r;
}

describe('«Колядки»: the pysanky of play in winter (M6-10)', () => {
  /** Gains `sizes` in turn until `count` of them, each credited; `extra` pysanky come from elsewhere between them. */
  function bonusShare(s0: GameState, sizes: readonly number[], count: number, extra: (i: number) => number): number {
    let s = s0;
    let base = 0;
    let got = 0;
    for (let i = 0; i < count; i++) {
      const n = sizes[i % sizes.length] ?? 0;
      const g = playPysanky(s, n);
      base += n;
      got += g;
      s = earnPysanky(s, g + extra(i));
    }
    return got / base - 1;
  }

  it.each([1, maxRank('music.koliadky')])('rank %i: many small gains bring the promised share', (rank) => {
    const share = CAROLS * rank;
    const patterns: readonly (readonly [string, readonly number[], (i: number) => number])[] = [
      ['one at a time', [1], () => 0],
      ['raid loot 1–3', [1, 3, 2], () => 0],
      ['between quests and the calendar', [1, 2, 5], (i) => (i % 3 === 0 ? 5 : i % 7)],
    ];
    for (const [name, sizes, extra] of patterns) {
      const got = [1, 2, 3].map((seed) =>
        bonusShare(game(WINTER, { 'music.koliadky': rank }, seed), sizes, 4000, extra),
      );
      const mean = got.reduce((a, b) => a + b, 0) / got.length;
      expect(Math.abs(mean / share - 1), `${name}: ${String(mean)} of ${String(share)}`).toBeLessThan(0.05);
    }
  });

  it('a gain is never less than as written nor more than one over its share; none stays none', () => {
    const s = game(WINTER, { 'music.koliadky': 2 });
    for (let e = 0; e < 200; e++)
      for (const n of [0, 1, 2, 5]) {
        const g = playPysanky(earned(s, e), n);
        const exact = n * (1 + 2 * CAROLS);
        expect(g).toBeGreaterThanOrEqual(n === 0 ? 0 : Math.floor(exact));
        expect(g).toBeLessThanOrEqual(n === 0 ? 0 : Math.floor(exact) + 1);
      }
  });

  it('only in the winter week of the player’s zone, by the time of the gain', () => {
    const s = game(WINTER, { 'music.koliadky': maxRank('music.koliadky') });
    const n = 100; // the share is whole pysanky here: no rounding
    const more = Math.round(n * (1 + CAROLS * maxRank('music.koliadky')));
    const at = (t: number, tz = 0): number => playPysanky({ ...s, settings: { ...s.settings, tzOffsetMin: tz } }, n, t);
    expect(at(WINTER)).toBe(more);
    expect(at(Date.UTC(2027, 0, 31, 23))).toBe(more);
    expect(at(Date.UTC(2027, 1, 1))).toBe(n);
    expect(at(Date.UTC(2027, 0, 24, 23))).toBe(n);
    expect(at(Date.UTC(2027, 0, 25))).toBe(more);
    expect(at(Date.UTC(2027, 0, 24, 23), 120)).toBe(more); // 01:00 on Monday, 25 January
    expect(playPysanky(game(WINTER), n)).toBe(n);
  });

  it('Koliada doubles on top of it', () => {
    expect(holidayAt(KOLIADA, 0)).toBe('koliada');
    const s = game(KOLIADA, { 'music.koliadky': 1 });
    expect(playPysanky(s, 50)).toBe(Math.round(50 * 2 * (1 + CAROLS)));
  });

  it('the calendar and «Дарунок» pay as written', () => {
    const s = game(WINTER, { 'music.koliadky': 3 });
    const later = WINTER + DAY;
    const cal = run(s, { type: 'claimCalendar' }, later);
    expect(cal.state.stats.pysankyEarned).toBe(CALENDAR.pysanky[0]);
    const gift = run(s, { type: 'adReward', placement: 'gift', proof: 'rewarded' }, later);
    expect(gift.state.stats.pysankyEarned).toBe(ADS.placements.gift.reward.pysanky);
  });

  it('the stork: catches over many slots bring the share, the event says what was credited', () => {
    let caught = 0;
    let got = 0;
    for (let seed = 1; caught < 60; seed++) {
      const from = storkSlot(WINTER) + 1;
      const slot = Array.from({ length: 40 }, (_, i) => from + i).find((x) => storkPaysPysanka(seed, x));
      if (slot === undefined) continue;
      const { start } = storkFlight(seed, slot);
      const s = earned(game(start, { 'music.koliadky': 3 }, seed), caught);
      const r = run(s, { type: 'catchStork', slot }, start);
      const g = of(r.events, 'StorkCaught')[0]?.granted;
      const gain = r.state.stats.pysankyEarned - s.stats.pysankyEarned;
      expect(g).toEqual({ currency: 'pysanky', amount: gain });
      got += gain;
      caught += 1;
    }
    expect(got).toBeGreaterThan(caught * STORK.pysanky);
  });

  it('the news: the preview is what the answer pays, and «▶ ×2» pays twice the preview', () => {
    let bonuses = 0;
    let seen = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = advance({ ...game(WINTER, { 'music.koliadky': 3 }, seed) }, WINTER + 4 * DAY).state;
      const now = s.time.lastSeen;
      const view = newsView(s);
      if (view === null) continue;
      for (const pick of [0, 1] as const) {
        const granted = view.answers[pick].granted;
        if (granted?.currency !== 'pysanky') continue;
        seen += 1;
        const plain = run(s, { type: 'answerNews', n: s.news.n, pick }, now);
        const gain = plain.state.stats.pysankyEarned - s.stats.pysankyEarned;
        expect(granted.amount).toBe(gain);
        const ref = s.news.n * 2 + pick;
        const offer = adOffer(s, 'news', ref, now, { noAds: false });
        const doubled = run(s, { type: 'adReward', placement: 'news', ref, proof: 'rewarded', shownAt: now }, now);
        expect(offer.kind).toBe('ready');
        expect(doubled.state.stats.pysankyEarned - s.stats.pysankyEarned).toBe(gain * ADS.placements.news.reward.mult);
        if (gain > 1) bonuses += 1;
      }
    }
    expect(Object.values(NEWS_REWARDS).some((r) => r.kind === 'pysanky')).toBe(true);
    expect(seen).toBeGreaterThan(5);
    expect(bonuses).toBeGreaterThan(0);
  });

  it('a raid rolled in autumn and claimed in winter: the claim’s season, and the other way round; «Забрати все» rounds each on its own count', () => {
    const base = game(AUTUMN, { 'music.koliadky': 3 });
    const { state } = applyAny(
      { ...base, army: { infantry: 2000 }, stats: { ...base.stats, hires: 2000 } },
      { type: 'startRaid', slot: 0, tier: 'm5' },
      AUTUMN,
    );
    const x = state.raids.slots[0];
    if (x?.kind !== 'running') throw new Error('test setup: the raid did not start');
    const raid = { ...x.raid, success: true, loot: { ...x.raid.loot, pysanky: 3, relic: null } };
    const back = { kind: 'returned', raid } as const;
    const at = (now: number): GameState => ({
      ...state,
      time: { ...state.time, lastSeen: now },
      raids: { ...state.raids, slots: [back, back, { kind: 'idle' }] },
    });
    const autumn = applyAny(at(AUTUMN), { type: 'claimAllRaids' }, AUTUMN);
    expect(of(autumn.events, 'RaidClaimed').map((e) => e.granted.pysanky)).toEqual([3, 3]);
    const s = at(WINTER);
    const all = applyAny(s, { type: 'claimAllRaids' }, WINTER);
    const claims = of(all.events, 'RaidClaimed').map((e) => e.granted.pysanky);
    const first = playPysanky(s, 3);
    expect(claims).toEqual([first, playPysanky(earned(s, first), 3)]);
    expect((claims[0] ?? 0) + (claims[1] ?? 0)).toBeGreaterThan(6);
    expect(all.state.stats.pysankyEarned).toBe(claims[0] === undefined ? -1 : claims[0] + (claims[1] ?? 0));
  });
});

describe('«Троїсті музики»: the fair day’s multiplier (M6-10)', () => {
  const RANK = maxRank('music.troisti');
  const fairFor = (s: GameState, ms: number): GameState => ({
    ...s,
    boosts: { ...s.boosts, fairUntil: s.time.lastSeen + ms },
  });

  it('× (1 + share) while the fair runs, nothing without one; never in the steady rate', () => {
    const plain = game(AUTUMN);
    const s = game(AUTUMN, { 'music.troisti': RANK });
    expect(fairMultAt(s, AUTUMN)).toBe(1);
    expect(collectModifiers(s, AUTUMN).incomeMult).toBe(collectModifiers(plain, AUTUMN).incomeMult);
    const fair = fairFor(s, HOUR);
    expect(fairMultAt(fair, AUTUMN)).toBeCloseTo(FAIR_INCOME_MULT * (1 + TRIO * RANK), 12);
    expect(collectModifiers(fair, AUTUMN).incomeMult / steadyModifiers(fair).incomeMult).toBeCloseTo(
      FAIR_INCOME_MULT * (1 + TRIO * RANK),
      12,
    );
    expect(steadyModifiers(fair).incomeMult).toBe(steadyModifiers(plain).incomeMult);
    expect(fairMultAt(fairFor(plain, HOUR), AUTUMN)).toBe(FAIR_INCOME_MULT);
  });

  it('the potter’s buff neither adds to the raised fair nor lowers it', () => {
    const fair = fairFor(game(AUTUMN, { 'music.troisti': RANK }), HOUR);
    const both: GameState = {
      ...fair,
      boosts: { ...fair.boosts, visitor: { id: 'hanchar', until: AUTUMN + HOUR, doubled: false } },
    };
    expect(VISITOR_BUFFS.buffs.hanchar.kind).toBe('income');
    expect(collectModifiers(both, AUTUMN).incomeMult).toBe(collectModifiers(fair, AUTUMN).incomeMult);
  });

  it('0.1 s ticks across its end = one advance; the absence pays the same rate', () => {
    const plain = game(AUTUMN);
    const s = fairFor(game(AUTUMN, { 'music.troisti': RANK }), 5 * MIN);
    const end = AUTUMN + 10 * MIN;
    const once = advance(s, end).state;
    let ticked = s;
    for (let t = AUTUMN + 100; t <= end; t += 100) ticked = advance(ticked, t).state;
    const a = ticked.currencies.ducats.toNumber();
    const b = once.currencies.ducats.toNumber();
    expect(Math.abs(a / b - 1)).toBeLessThan(1e-9);
    const away = applyOffline(s, end).state.returnReport?.ducats.toNumber() ?? 0;
    const awayPlain = applyOffline(fairFor(plain, 5 * MIN), end).state.returnReport?.ducats.toNumber() ?? 0;
    // Half the time at the fair's rate: (2·(1+x) + 1) / (2 + 1).
    const expected = (FAIR_INCOME_MULT * (1 + TRIO * RANK) + 1) / (FAIR_INCOME_MULT + 1);
    expect(away / awayPlain).toBeCloseTo(expected, 2);
  });

  it('the breakdown: the fair field is the raised one, its own field names the node', () => {
    const fair = fairFor(game(AUTUMN, { 'music.troisti': RANK }), HOUR);
    const b = modifierBreakdown(fair, 'incomeMult');
    expect(b.fair).toBeCloseTo(FAIR_INCOME_MULT * (1 + TRIO * RANK), 12);
    expect(b.value).toBeCloseTo((b.base + b.sources.reduce((n, x) => n + x.share, 0)) * b.fair, 12);
    const f = modifierBreakdown(fair, 'fairMult');
    expect(f.sources).toEqual([
      { source: { kind: 'culture', id: 'music.troisti' }, share: TRIO * RANK, shown: Math.round(TRIO * RANK * 100) },
    ]);
    const amount = sourcesAmount(fair, 'incomeMult');
    if (amount.unit !== 'ducatsPerSec') throw new Error(amount.unit);
    const ratio = amount.now.div(amount.without).toNumber();
    expect(ratio).toBeCloseTo((b.base + b.sources.reduce((n, x) => n + x.share, 0)) * b.fair, 9);
    expect(amount.temporary.find((x) => x.kind === 'fair')?.percent).toBe(
      Math.round((FAIR_INCOME_MULT * (1 + TRIO * RANK) - 1) * 100),
    );
  });
});

describe('the nodes in the tree (M6-10)', () => {
  it('both wait for «Велика дума», then either can be learned; the save gate takes their ranks', () => {
    const rich = (culture: GameState['culture']): GameState => {
      const s = game(AUTUMN, culture);
      return { ...s, currencies: { ...s.currencies, glory: s.currencies.ducats.add(1e9) } };
    };
    for (const id of ['music.koliadky', 'music.troisti'] as const) {
      const closed = applyAny(rich({}), { type: 'buyCulture', id }, AUTUMN);
      expect(of(closed.events, 'ActionRejected')[0]?.reason).toBe('prereq');
      const open = applyAny(rich({ 'music.great': 1 }), { type: 'buyCulture', id }, AUTUMN);
      expect(open.state.culture[id]).toBe(1);
      const kept = validateState(JSON.parse(JSON.stringify(open.state)));
      expect(kept.ok && kept.state.culture[id]).toBe(1);
      const view = cultureView(open.state)
        .branches.flatMap((b) => b.nodes)
        .find((n) => n.id === id);
      expect(view?.rank).toBe(1);
      expect(view?.effects[0]?.amount).toBeNull();
    }
  });
});
