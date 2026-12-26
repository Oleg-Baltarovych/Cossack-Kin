// The bot's monetization policies and gates (plan M8-09, Q6, Q16; SPEC §2.3): the free sinks by Q6's order, the ads
// profile through the core's own offers, the pysanky ledger, and the profile gates of `--check`.
import { describe, expect, it } from 'vitest';
import { ADS, AD_PLACEMENTS, CALENDAR, SINKS } from '../../../src/content/monetization.ts';
import { PRODUCTS } from '../../../src/content/products.ts';
import { DAILY } from '../../../src/content/quests.ts';
import { PACING } from '../../../src/content/pacing.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { tick } from '../../../src/core/offline.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import {
  BASKET_PERIOD_MS,
  BOT_RIGHTS,
  nextAd,
  PAYER_BASKET,
  payerPurchases,
  pysankyKey,
  raidAdMode,
  returnAdMode,
  sinkChoice,
} from '../../../tools/lib/balance/monetization-policy.ts';
import {
  evaluate,
  evaluateAds,
  evaluatePayer,
  pysankyPerDay,
  renderAds,
  renderMonetization,
  renderPayer,
  renderPysanky,
} from '../../../tools/lib/balance/report.ts';
import { DEFAULT_EPOCH, simulate, type SimResult } from '../../../tools/lib/balance/sim.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const T0 = DEFAULT_EPOCH + 8 * HOUR;

const fresh = (): GameState => createInitialState({ seed: 1, now: T0 });
/** `s` holding `n` pysanky, as earned. */
const withPysanky = (s: GameState, n: number): GameState => ({
  ...s,
  currencies: { ...s.currencies, pysanky: n },
  stats: { ...s.stats, pysankyEarned: s.stats.pysankyEarned + n },
});
const owning = (s: GameState, ...items: GameState['shop']['owned']): GameState => ({
  ...s,
  shop: { ...s.shop, owned: [...s.shop.owned, ...items] },
});

describe('sinkChoice: the free bot spends by Q6 (slot → offline hours → «Попутний вітер»)', () => {
  it('buys the 3rd raid slot first, once it has its price', () => {
    expect(sinkChoice(withPysanky(fresh(), SINKS.raidSlot.limit.price))).toBe('raidSlot');
  });

  it('saves for the slot: pysanky short of it buy nothing, though the wind is cheaper', () => {
    expect(sinkChoice(withPysanky(fresh(), SINKS.raidSlot.limit.price - 1))).toBeNull();
  });

  it('with the slot owned, the next offline hour; short of its price it saves for it', () => {
    const [first] = SINKS.offlineHour.limit.prices;
    const slot = owning(fresh(), 'raidSlot');
    expect(sinkChoice(withPysanky(slot, first))).toBe('offlineHour');
    expect(sinkChoice(withPysanky(slot, first - 1))).toBeNull();
  });

  it('with every offline rank owned, the wind up to its day limit', () => {
    const all = owning(fresh(), 'raidSlot', 'offlineHour.1', 'offlineHour.2', 'offlineHour.3');
    const s = withPysanky(all, SINKS.tailwind.limit.price * (SINKS.tailwind.limit.perDay + 1));
    expect(sinkChoice(s)).toBe('tailwind');
    let t = s;
    for (let i = 0; i < SINKS.tailwind.limit.perDay; i += 1) {
      const r = applyAny(t, { type: 'buySink', id: 'tailwind' }, T0);
      t = r.state;
    }
    expect(t.shop.sinks.counts.tailwind).toBe(SINKS.tailwind.limit.perDay);
    expect(sinkChoice(t)).toBeNull();
  });

  it('its choice is a purchase the real action makes (the preview is the grant)', () => {
    const s = withPysanky(fresh(), SINKS.raidSlot.limit.price);
    const id = sinkChoice(s);
    expect(id).not.toBeNull();
    if (id === null) return;
    const r = applyAny(s, { type: 'buySink', id }, T0);
    expect(r.events.map((e) => e.type)).toContain('SinkBought');
    expect(r.state.currencies.pysanky).toBe(0);
  });
});

describe('the ads profile through the core offers (`adOffer`, rights noAds: false)', () => {
  /** The game's second day, its morning session. */
  const day2 = (): GameState => tick(fresh(), T0 + DAY).state;

  it('no ad on the game’s first day (§4.5): the return and a raid are claimed plainly', () => {
    const s = fresh();
    expect(nextAd(s, T0)).toBeNull();
    expect(returnAdMode(s, T0)).toBe('plain');
    expect(raidAdMode(s, 0, T0)).toBe('plain');
  });

  it('from day 2: the calendar ×2 first, proof `rewarded`; the next ad waits for the 30-s cooldown', () => {
    const s = day2();
    const t = s.time.lastSeen;
    const ad = nextAd(s, t);
    expect(ad).toEqual({ type: 'adReward', placement: 'calendarDouble', proof: 'rewarded' });
    if (ad === null) return;
    const r = applyAny(s, ad, t, BOT_RIGHTS);
    expect(r.events.some((e) => e.type === 'AdRewarded')).toBe(true);
    expect(nextAd(r.state, t + 1000)).toBeNull();
    const later = t + ADS.cooldownSec.watched * 1000;
    expect(nextAd(tick(r.state, later).state, later)).not.toBeNull();
  });

  it('the return window: ×2 by the ad on day 2, `wait` while the ad cools down', () => {
    const s = day2();
    const t = s.time.lastSeen;
    expect(s.returnReport).not.toBeNull();
    expect(returnAdMode(s, t)).toBe('ad');
    const watched = applyAny(s, { type: 'adReward', placement: 'gift', proof: 'rewarded' }, t, BOT_RIGHTS).state;
    expect(watched.returnReport).not.toBeNull();
    expect(returnAdMode(watched, t)).toBe('wait');
  });
});

describe('pysankyKey: the ledger of the report', () => {
  it('names the source of each claim and the sink of each purchase', () => {
    expect(pysankyKey({ type: 'claimCalendar' })).toBe('calendar');
    expect(pysankyKey({ type: 'claimDailyBonus' })).toBe('daily');
    expect(pysankyKey({ type: 'claimWeeklyChest' })).toBe('weekly');
    expect(pysankyKey({ type: 'claimAllRaids' })).toBe('raids');
    expect(pysankyKey({ type: 'claimQuest', kind: 'chain' })).toBe('quests');
    expect(pysankyKey({ type: 'adReward', placement: 'gift', proof: 'rewarded' })).toBe('ads');
    // A raid's ×2: its pysanky are the roll's, not the ad's.
    expect(pysankyKey({ type: 'adReward', placement: 'raidDouble', ref: 0, proof: 'rewarded' })).toBe('raids');
    expect(pysankyKey({ type: 'buySink', id: 'raidSlot' })).toBe('raidSlot');
    expect(
      pysankyKey({ type: 'grantPurchase', productId: 'basketM', tokenHash: '0'.repeat(64), acknowledged: false }),
    ).toBe('purchases');
    expect(pysankyKey({ type: 'tap' })).toBe('other');
  });
});

describe('the bot plays the profiles (short runs)', () => {
  // The ledger's days and daily sets are those of 2026-01-05 without the meta (M8-15's golden): pinned here, so the
  // run's default date and the M6 sources (balance-meta.test.ts) do not move it.
  const PINNED = { epoch: Date.UTC(2026, 0, 5), meta: false };
  const free = simulate({ seed: 1, days: 3, ...PINNED });
  const ads = simulate({ seed: 1, days: 3, profile: 'ads', ...PINNED });

  it('free claims the calendar and the dailies through the real actions, and watches no ad', () => {
    expect(free.final.stats.calendarClaims).toBeGreaterThan(0);
    expect(free.final.stats.dailyClaims).toBeGreaterThan(0);
    expect(free.final.stats.adsRewarded).toBe(0);
    const earned = free.dayLog.reduce((a, d) => a + (d.pysankyBy.calendar ?? 0) + (d.pysankyBy.daily ?? 0), 0);
    expect(earned).toBeGreaterThan(0);
  });

  it('the ledger names every pysanka: nothing left to `other`, the claims pay the content amounts', () => {
    // `other` takes what no booked action explains: in a free run of these days every pysanka has its source.
    for (const d of free.dayLog) expect(d.pysankyBy.other, `day ${String(d.day)}`).toBeUndefined();
    const sumPysanky = (rewards: readonly { readonly kind: string; readonly n?: number }[]): number =>
      rewards.reduce((a, r) => a + (r.kind === 'pysanky' ? (r.n ?? 0) : 0), 0);
    const fullSet = DAILY.count * sumPysanky(DAILY.reward) + sumPysanky(DAILY.bonus);
    const [day1, day2] = free.dayLog;
    // The calendar opens on the game's day 2 (Q11): its first claim is the first step.
    expect(day1?.pysankyBy.calendar).toBeUndefined();
    expect(day2?.pysankyBy.calendar).toBe(CALENDAR.pysanky[0]);
    expect(day2?.pysankyBy.daily).toBe(fullSet);
  });

  it('golden: free’s 3-day pysanky ledger is pinned (M8-15 must not move free or ads)', () => {
    // Recorded on ed05f7b (before the payer profile): a deliberate retune re-records it.
    expect(free.dayLog.map((d) => d.pysankyBy)).toEqual([
      { daily: 8 },
      { calendar: 4, daily: 8 },
      { calendar: 4, quests: 2, daily: 8 },
    ]);
  });

  it('the ads run is deterministic, its report sections byte for byte', () => {
    const again = simulate({ seed: 1, days: 3, profile: 'ads', ...PINNED });
    expect(JSON.stringify(again)).toBe(JSON.stringify(ads));
    const render = (r: SimResult): string =>
      renderAds([r], evaluateAds([free], [r]), evaluate([r])) + renderMonetization(new Map([['ads', [r]]]));
    expect(render(again)).toBe(render(ads));
  });

  it('`daily: false` claims nothing of the calendar or the sets; `sinks: false` buys nothing', () => {
    const rich = withPysanky(fresh(), SINKS.raidSlot.limit.price);
    const r = simulate({ seed: 1, days: 3, initial: rich, daily: false, sinks: false });
    expect(r.final.stats.calendarClaims).toBe(0);
    expect(r.final.stats.dailyClaims).toBe(0);
    expect(r.final.stats.weeklyClaims).toBe(0);
    expect(r.sinks).toEqual([]);
    expect(r.final.stats.pysankySpent).toBe(0);
  });

  it('ads: none on day 1, then within every cap — the day’s total, each placement’s day cap', () => {
    expect(ads.dayLog[0]?.ads).toEqual({});
    const later = ads.dayLog.slice(1);
    expect(later.some((d) => Object.keys(d.ads).length > 0)).toBe(true);
    for (const d of later) {
      expect(Object.values(d.ads).reduce((a, n) => a + n, 0)).toBeLessThanOrEqual(ADS.dailyTotal);
      for (const p of AD_PLACEMENTS) {
        const cap = ADS.placements[p].cap;
        if (cap.per === 'day') expect(d.ads[p] ?? 0).toBeLessThanOrEqual(cap.n);
      }
    }
    expect(ads.final.stats.adsRewarded).toBe(
      ads.dayLog.reduce((a, d) => a + Object.values(d.ads).reduce((x, n) => x + n, 0), 0),
    );
  });

  it('free buys the 3rd slot as soon as it has the pysanky and fills it at once', () => {
    const rich = withPysanky(fresh(), SINKS.raidSlot.limit.price);
    const r = simulate({ seed: 1, days: 1, initial: rich });
    expect(r.sinks[0]).toMatchObject({ id: 'raidSlot', session: 1, pysanky: SINKS.raidSlot.limit.price });
    expect(r.sessions[0]?.openSlots).toBe(RAIDS.slotsBought);
    expect(r.dayLog[0]?.pysankyBy.raidSlot).toBe(-SINKS.raidSlot.limit.price);
  });
});

describe('the profile gates of `--check`', () => {
  const base = simulate({ seed: 1, days: 1 });
  const session = base.sessions[0];
  if (!session) throw new Error('no session');
  /** A run of `n` sessions whose S2+ have `acts` raid actions and `slots` open slots. */
  const raidRun = (acts: number, slots: number): SimResult => ({
    ...base,
    sessions: Array.from({ length: 6 }, (_, i) => ({
      ...session,
      index: i + 1,
      raids: { starts: acts, claims: 0, again: 0, claimAll: 0 },
      openSlots: i === 0 ? RAIDS.slots : slots,
    })),
  });
  const raidRow = (r: SimResult) => evaluate([r]).find((c) => c.id === 'raidActions (max, S2+)');
  const perSlot = PACING.raidActionsMax / RAIDS.slots;

  it('raid actions: 2 × open slots per session (Q6) — 6 pass with the 3rd slot, not with two', () => {
    const six = perSlot * RAIDS.slotsBought;
    expect(raidRow(raidRun(six, RAIDS.slotsBought))).toMatchObject({ ok: true, gate: true });
    expect(raidRow(raidRun(six, RAIDS.slots))).toMatchObject({ ok: false, gate: true });
    expect(raidRow(raidRun(PACING.raidActionsMax, RAIDS.slots))).toMatchObject({
      ok: true,
      actual: String(PACING.raidActionsMax),
    });
  });

  it('another profile’s corridor rows are reported, never gated', () => {
    const rows = evaluate([{ ...raidRun(99, RAIDS.slots), profile: 'ads' }]);
    expect(rows.every((c) => !c.gate)).toBe(true);
  });

  it('pysanky a day and the 3rd slot day are gated only for a run that spends', () => {
    const ids = (r: SimResult) => evaluate([r]).map((c) => c.id);
    expect(ids({ ...base, spends: false })).not.toContain('raidSlotDay (3rd slot bought)');
    const rows = evaluate([{ ...base, spends: true, sinks: [] }]);
    expect(rows.find((c) => c.id === 'raidSlotDay (3rd slot bought)')).toMatchObject({ actual: 'never', ok: false });
    const perDay = pysankyPerDay(base);
    expect(rows.find((c) => c.id.startsWith('pysankyPerDay'))?.ok).toBe(
      perDay !== null && perDay >= PACING.pysankyPerDay.min && perDay <= PACING.pysankyPerDay.max,
    );
  });

  it('ads ≤ free / 1.5 per land, seed by seed: faster fails, no Bloom fails', () => {
    const lands = (d1: number, d2: number): SimResult['lands'] => [
      {
        id: 'khortytsia',
        enteredSec: 0,
        enteredSession: 1,
        bloomSec: d1 * 86_400,
        bloomSession: 10,
        earnedDucats: 0,
        raidDucats: 0,
      },
      {
        id: 'velykyi-luh',
        enteredSec: d1 * 86_400,
        enteredSession: 10,
        bloomSec: (d1 + d2) * 86_400,
        bloomSession: 24,
        earnedDucats: 0,
        raidDucats: 0,
      },
    ];
    const free = { ...base, lands: lands(6, 8) };
    const ok = evaluateAds([free], [{ ...base, profile: 'ads', lands: lands(4, 6) }]);
    expect(ok.map((c) => c.ok)).toEqual([true, true]);
    const fast = evaluateAds([free], [{ ...base, profile: 'ads', lands: lands(3.5, 8) }]);
    expect(fast.map((c) => c.ok)).toEqual([false, true]);
    const none = evaluateAds([free], [{ ...base, profile: 'ads', lands: lands(4, 6).slice(0, 1) }]);
    expect(none[1]).toMatchObject({ actual: 'no Bloom', ok: false, gate: true });
  });
});

describe('the payer profile (M8-15): ads, the starter set once, basket M monthly, every pysanka into the sinks', () => {
  const day2 = (): GameState => tick(fresh(), T0 + DAY).state;
  const starter = PRODUCTS.starter.grants.find((g) => g.kind === 'pysanky')?.n ?? 0;
  const basket = PRODUCTS.basketM.grants.reduce((a, g) => a + g.n, 0);

  it('buys nothing before the game’s day 2', () => {
    expect(payerPurchases(fresh(), T0, null)).toEqual([]);
  });

  it('from day 2: the starter set (grant, then Play’s rights) and basket M, through the real actions', () => {
    const s = day2();
    const t = s.time.lastSeen;
    const bought = payerPurchases(s, t, null);
    expect(bought.flatMap((a) => (a.type === 'grantPurchase' ? [a.productId] : []))).toEqual(['starter', PAYER_BASKET]);
    let state = s;
    for (const a of bought) {
      const r = applyAny(state, a, t, BOT_RIGHTS);
      expect(r.events.some((e) => e.type === 'ActionRejected')).toBe(false);
      state = r.state;
    }
    expect(state.currencies.pysanky - s.currencies.pysanky).toBe(starter + basket);
    expect(state.purchases.cache.starter).toBe(true);
    expect(state.purchases.cache.noAds).toBe(false);
    // The starter is had once: only the basket is due again, a month after the last one.
    expect(payerPurchases(state, t + BASKET_PERIOD_MS, t).map((a) => a.type)).toEqual(['grantPurchase']);
    expect(payerPurchases(state, t + BASKET_PERIOD_MS - 1, t)).toEqual([]);
  });

  it('never buys anything but the starter set and basket M (no «Казна», no «Без реклами»)', () => {
    const run = simulate({ seed: 1, days: 33, profile: 'payer' });
    // The starter and one basket on day 2, the next basket a month on; each a distinct token.
    expect(run.final.purchases.granted).toHaveLength(3);
    const day2State = tick(fresh(), T0 + DAY).state;
    const emitted = [null, 0, BASKET_PERIOD_MS].flatMap((last) =>
      payerPurchases(day2State, day2State.time.lastSeen + (last ?? 0), last === null ? null : day2State.time.lastSeen),
    );
    const ids = emitted.flatMap((a) => (a.type === 'grantPurchase' ? [a.productId] : []));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(['starter', 'basketM']).toContain(id);
    expect(new Set(run.final.purchases.granted).size).toBe(3);
    expect(run.final.purchases.cache.noAds).toBe(false);
    const bought = run.dayLog.map((d) => d.pysankyBy.purchases ?? 0);
    expect(bought[1]).toBe(starter + basket);
    expect(bought.filter((n) => n > 0)).toEqual([starter + basket, basket]);
  });

  it('spends the pysanky on the sinks (ads watched too), and never leaves one it can pay for', () => {
    const run = simulate({ seed: 1, days: 6, profile: 'payer' });
    expect(run.sinks.length).toBeGreaterThan(0);
    expect(run.sinks[0]?.id).toBe('raidSlot');
    expect(run.final.stats.adsRewarded).toBeGreaterThan(0);
    expect(run.final.stats.pysankySpent).toBeGreaterThan(0);
    // Whatever is held is short of every sink still for sale.
    expect(sinkChoice(run.final, true)).toBeNull();
  });

  it('spendAll goes down Q6’s order past an item it cannot pay for; free saves for it', () => {
    const [first] = SINKS.offlineHour.limit.prices;
    const s = withPysanky(owning(fresh(), 'raidSlot'), SINKS.tailwind.limit.price);
    expect(SINKS.tailwind.limit.price).toBeLessThan(first);
    expect(sinkChoice(s)).toBeNull();
    expect(sinkChoice(s, true)).toBe('tailwind');
  });

  it('the payer gate: ≤ free / payerMaxSpeedup per land, seed by seed', () => {
    const base = simulate({ seed: 1, days: 1 });
    const lands = (d1: number, d2: number): SimResult['lands'] => [
      {
        id: 'khortytsia',
        enteredSec: 0,
        enteredSession: 1,
        bloomSec: d1 * 86_400,
        bloomSession: 10,
        earnedDucats: 0,
        raidDucats: 0,
      },
      {
        id: 'velykyi-luh',
        enteredSec: d1 * 86_400,
        enteredSession: 10,
        bloomSec: (d1 + d2) * 86_400,
        bloomSession: 24,
        earnedDucats: 0,
        raidDucats: 0,
      },
    ];
    const free = { ...base, lands: lands(7, 8) };
    // Land days that make each land `ratio` times faster than free's.
    const faster = (ratio: number): SimResult['lands'] => lands(7 / ratio, 8 / ratio);
    const payerAt = (ratio: number): boolean[] =>
      evaluatePayer([free], [{ ...base, profile: 'payer', lands: faster(ratio) }]).map((c) => c.ok);
    const adsAt = (ratio: number): boolean[] =>
      evaluateAds([free], [{ ...base, profile: 'ads', lands: faster(ratio) }]).map((c) => c.ok);
    const inside = PACING.adsMaxSpeedup * 0.9;
    const between = (PACING.adsMaxSpeedup + PACING.payerMaxSpeedup) / 2;
    const beyond = PACING.payerMaxSpeedup * 1.1;
    expect(payerAt(inside)).toEqual([true, true]);
    expect(payerAt(beyond)).toEqual([false, false]);
    // Ads' bound is tighter than the payer's: a speedup between the two fails ads only.
    expect(adsAt(between)).toEqual([false, false]);
    expect(payerAt(between)).toEqual([true, true]);
    expect(evaluatePayer([free], [{ ...base, profile: 'payer', lands: lands(4, 8).slice(0, 1) }])[1]).toMatchObject({
      actual: 'no Bloom',
      ok: false,
      gate: true,
    });
  });

  it('the report: payer section says the 2-month criterion is n/a; pysanky by land, per profile', () => {
    const run = simulate({ seed: 1, days: 5, profile: 'payer' });
    const text = renderPayer([run], [], []) + renderPysanky(new Map([['payer', [run]]]));
    expect(text).toContain('**n/a**');
    expect(text).toContain('| khortytsia |');
    expect(text).toContain('purchases');
    expect(text).toContain('raidSlot');
    expect(renderPysanky(new Map([['payer', [run]]]))).toBe(renderPysanky(new Map([['payer', [run]]])));
  });
});
