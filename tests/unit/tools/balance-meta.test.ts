// The bot's meta policies (plan M6-11, SPEC §12.3): the stork, the visitors, the news, the achievements and the two
// M6-10 nodes, all through the core's actions and views; the start date and its holidays.
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES } from '../../../src/content/culture.ts';
import { PACING } from '../../../src/content/pacing.ts';
import { STORK } from '../../../src/content/meta.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { Big } from '../../../src/core/big.ts';
import { culturePrice } from '../../../src/core/systems/culture.ts';
import { holidayAt } from '../../../src/core/systems/meta-time.ts';
import { storkFlight, storkSlot } from '../../../src/core/systems/stork.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { achievementViews, newsView, type NewsAnswerView } from '../../../src/core/meta-selectors.ts';
import { flavourChoice } from '../../../tools/lib/balance/culture-policy.ts';
import { claimable, flightToCatch, newsPick } from '../../../tools/lib/balance/meta-policy.ts';
import { pysankyKey } from '../../../tools/lib/balance/monetization-policy.ts';
import { DEFAULT_EPOCH, KOLIADA_EPOCH, parseStartDate, simulate } from '../../../tools/lib/balance/sim.ts';

const DAY_MS = 86_400_000;
const T0 = DEFAULT_EPOCH + 8 * 3_600_000;

describe('the start date', () => {
  it('the default run (18 days) meets no holiday', () => {
    for (let h = 0; h < 18 * 24; h += 1) expect(holidayAt(DEFAULT_EPOCH + h * 3_600_000, 0)).toBeNull();
  });

  it('the Koliada start is inside Koliada, and the run keeps two weeks of it', () => {
    for (let d = 0; d < 13; d += 1) expect(holidayAt(KOLIADA_EPOCH + d * DAY_MS, 0)).toBe('koliada');
  });

  it('parses YYYY-MM-DD as UTC midnight and refuses anything else', () => {
    expect(parseStartDate('2026-12-24')).toBe(Date.UTC(2026, 11, 24));
    for (const bad of ['2026-13-01', '2026-02-30', '24.12.2026', '']) expect(() => parseStartDate(bad)).toThrow();
  });
});

describe('the stork', () => {
  const fresh = createInitialState({ seed: 1, now: T0 });
  const flight = storkFlight(1, storkSlot(T0));
  const at = (t: number, caught = -1): GameState => ({
    ...fresh,
    time: { ...fresh.time, lastSeen: t },
    stork: { slot: caught },
  });

  it('is caught while it flies, once', () => {
    expect(flightToCatch(at(flight.start))).toBe(flight.slot);
    expect(flightToCatch(at(flight.end))).toBeNull();
    expect(flightToCatch(at(flight.start, flight.slot))).toBeNull();
  });
});

describe('newsPick: the answer worth more', () => {
  const day = { ducats: 10_000, glory: 1000 };
  const s = createInitialState({ seed: 1, now: T0 });
  const money = (ducats: number): NewsAnswerView => ({
    reward: { kind: 'incomeMinutes', minutes: 10 },
    granted: { currency: 'ducats', amount: Big.from(ducats) },
    buffSec: null,
    buff: null,
    worthDouble: true,
  });
  const glory = (amount: number): NewsAnswerView => ({
    reward: { kind: 'gloryMinutes', minutes: 5 },
    granted: { currency: 'glory', amount: Big.from(amount) },
    buffSec: null,
    buff: null,
    worthDouble: true,
  });
  const pysanka: NewsAnswerView = {
    reward: { kind: 'pysanky', n: 1 },
    granted: { currency: 'pysanky', amount: 1 },
    buffSec: null,
    buff: null,
    worthDouble: true,
  };

  it('weighs each currency by the day it brings', () => {
    // 2 000 of 10 000 ducats (20 %) against 100 of 1 000 glory (10 %), then 300 (30 %).
    expect(newsPick(s, [money(2000), glory(100)], day)).toBe(0);
    expect(newsPick(s, [money(2000), glory(300)], day)).toBe(1);
  });

  it('takes a pysanka over anything: dayValue cannot price the premium currency', () => {
    expect(newsPick(s, [money(1e9), pysanka], day)).toBe(1);
  });
});

describe('claimable achievements', () => {
  it('lists the done and unclaimed ones only', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(claimable(s)).toEqual([]);
    const tapped: GameState = { ...s, stats: { ...s.stats, taps: 100 } };
    expect(claimable(tapped)).toEqual(['taps100']);
    expect(claimable({ ...tapped, achievements: ['taps100'] })).toEqual([]);
    expect(achievementViews(tapped).length).toBeGreaterThan(1);
  });
});

describe('the pysanky ledger', () => {
  it('books the meta sources apart', () => {
    expect(pysankyKey({ type: 'catchStork', slot: 1 })).toBe('stork');
    expect(pysankyKey({ type: 'answerNews', n: 0, pick: 0 })).toBe('news');
    expect(pysankyKey({ type: 'adReward', placement: 'news', ref: 0, proof: 'rewarded' })).toBe('news');
    expect(pysankyKey({ type: 'claimAchievement', id: 'taps100' })).toBe('achievements');
  });
});

describe('flavourChoice: the M6-10 nodes (dayValue cannot see them)', () => {
  const node = CULTURE_NODES.find((n) => n.id === 'music.koliadky');
  if (!node) throw new Error('no music.koliadky');
  const price = culturePrice(node, 0, 1, 1).toNumber();
  /** «Музика» learned up to «Велика дума», the purse holding the node's price. */
  const ready = (infantry: number): GameState => {
    const s = createInitialState({ seed: 1, now: T0 });
    return {
      ...s,
      story: { seen: [...STORY_BEAT_IDS] },
      village: { ...s.village, levels: { ...s.village.levels, tavern: 1 } } as GameState['village'],
      army: { ...s.army, infantry },
      currencies: { ...s.currencies, glory: s.currencies.glory.add(price) },
      culture: { 'music.great': 1 },
    };
  };

  it('buys nothing while the price is more than half a day of glory, and buys after the Bloom', () => {
    const s = ready(1);
    expect(flavourChoice(s, false)).toBeNull();
    expect(flavourChoice(s, true)).toEqual({ type: 'buyCulture', id: 'music.koliadky' });
  });

  it('buys a node that costs at most half a day of glory income', () => {
    expect(flavourChoice(ready(1_000_000), false)).toEqual({ type: 'buyCulture', id: 'music.koliadky' });
  });
});

describe('the bot plays the meta', () => {
  const days = 5;
  const r = simulate({ seed: 1, days });
  const off = simulate({ seed: 1, days, meta: false });

  it('catches the stork of every session window', () => {
    // A session starts on a stork slot and its flight lies in the slot's first 5 minutes.
    expect(STORK.spanSec).toBeLessThan(PACING.sessionSec);
    expect(r.final.stats.storks).toBe(days * PACING.sessionsPerDay);
    expect(off.final.stats.storks).toBe(0);
  });

  it('takes visitor buffs, answers the news and claims achievements; --no-meta does none', () => {
    expect(r.final.stats.visitorBuffs).toBeGreaterThan(0);
    expect(r.final.stats.newsAnswered).toBeGreaterThan(0);
    expect(r.final.stats.achievementsClaimed).toBeGreaterThan(0);
    expect(off.final.stats.visitorBuffs).toBe(0);
    expect(off.final.stats.newsAnswered).toBe(0);
    expect(off.final.stats.achievementsClaimed).toBe(0);
    expect(newsView(off.final)).not.toBeNull();
  });

  it('records the first of each M6 system and the share of income from the temporary multipliers', () => {
    for (const id of ['stork', 'weather', 'visitor', 'news', 'achievement'] as const)
      expect(r.metaFirsts[id]).toBeGreaterThan(0);
    expect(r.income.ducats).toBeGreaterThan(0);
    expect(r.income.weather).toBeGreaterThan(0);
    expect(r.income.weather).toBeLessThan(r.income.ducats);
  });

  it('the ads profile watches the stork, the visitor and the news placements within their caps', () => {
    const ads = simulate({ seed: 1, days, profile: 'ads' });
    const used = (p: 'stork' | 'news' | 'visitor'): number => ads.dayLog.reduce((a, d) => a + (d.ads[p] ?? 0), 0);
    expect(used('stork')).toBeGreaterThan(0);
    expect(used('visitor')).toBeGreaterThan(0);
    expect(used('news')).toBeGreaterThan(0);
    for (const d of ads.dayLog) expect(d.ads.news ?? 0).toBeLessThanOrEqual(1);
  });
});
