// The bot of lands 1–2 (plan M5-10, SPEC §12.3 «Краї 1–2 у боті»): the move on the first session with Bloom, the legacy
// tree by payback, the nets, the new novelties and the land-2 gates of `--check`. The bot plays the real core (no copy of a
// formula): the assertions read what the core did.
import { beforeAll, describe, expect, it } from 'vitest';
import { landOf } from '../../../src/content/lands.ts';
import { LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { CALENDAR_LAND2, PACING, type CalendarEntry } from '../../../src/content/pacing.ts';
import { NETS } from '../../../src/content/villages/velykyi-luh.ts';
import { createInitialState, freshVillage } from '../../../src/core/state.ts';
import { Big } from '../../../src/core/big.ts';
import { regaliaFor } from '../../../src/core/systems/prestige.ts';
import { emptySplit } from '../../../tools/lib/balance/income-split.ts';
import { legacyChoice } from '../../../tools/lib/balance/legacy-policy.ts';
import { calendarSessions, evaluate, landDays, renderReport } from '../../../tools/lib/balance/report.ts';
import { parseSeeds } from '../../../tools/lib/balance/seeds.ts';
import { DEFAULT_EPOCH, netTone, simulate, type LandLog, type SimResult } from '../../../tools/lib/balance/sim.ts';

const DAY_SEC = 86_400;

describe('parseSeeds (`--seeds 1…12`)', () => {
  it('a list, a range with …, .. or -, and mixes of them', () => {
    expect(parseSeeds('1,2,3')).toEqual([1, 2, 3]);
    expect(parseSeeds('1…4')).toEqual([1, 2, 3, 4]);
    expect(parseSeeds('1..3')).toEqual([1, 2, 3]);
    expect(parseSeeds('2-4,9')).toEqual([2, 3, 4, 9]);
  });
  it('refuses nonsense and a reversed range', () => {
    expect(() => parseSeeds('a')).toThrow();
    expect(() => parseSeeds('5…1')).toThrow();
    expect(() => parseSeeds('')).toThrow();
  });
});

describe('netTone: the longest тоня that is back before the next session', () => {
  const HOUR_S = 3600;
  const longest = (step: number) =>
    NETS.tones.filter((t) => t.fromStep <= step).reduce((a, t) => (t.durationSec > a.durationSec ? t : a));
  const step2 = NETS.steps[1].fromCatch;
  const hours = (sec: number): number => (sec / HOUR_S) * 3600_000;
  it('each step sets the longest тоня its step opens', () => {
    expect(netTone(0, hours(24 * HOUR_S))).toBe(longest(1).id);
    expect(netTone(step2, hours(24 * HOUR_S))).toBe(longest(2).id);
  });
  it('a тоня that would not be back before the session is not set', () => {
    const open = NETS.tones.filter((t) => t.fromStep <= 2).sort((x, y) => x.durationSec - y.durationSec);
    const [short, next] = open;
    if (!short || !next) throw new Error('need two open тоні');
    // Room for the shorter only: the shorter one; room for none: nothing.
    expect(netTone(step2, hours(next.durationSec) - 1)).not.toBe(next.id);
    expect(netTone(step2, hours(short.durationSec))).toBe(short.id);
    expect(netTone(step2, hours(short.durationSec) - 1)).toBeNull();
  });
});

describe('legacyChoice: the best payback in days', () => {
  const ctx = { landDays: 5, firstDayDucats: 1e4, offlineShare: 0.9, gapSec: 12 * 3600 };
  const withRegalia = (regalia: number) => {
    const s0 = createInitialState({ seed: 1, now: DEFAULT_EPOCH });
    return { ...s0, currencies: { ...s0.currencies, regalia } };
  };
  const firstPrices = LEGACY_NODES.map((n) => legacyPrice(n, 0));
  it('with fewer regalia than the cheapest rank it buys nothing', () => {
    expect(legacyChoice(withRegalia(Math.min(...firstPrices) - 1), ctx)).toBeNull();
  });
  it('picks an affordable rank, never one it cannot pay', () => {
    const regalia = Math.min(...firstPrices) + 1;
    const pick = legacyChoice(withRegalia(regalia), ctx);
    expect(pick).not.toBeNull();
    const node = LEGACY_NODES.find((n) => n.id === pick?.id);
    expect(node && legacyPrice(node, 0)).toBeLessThanOrEqual(regalia);
  });
  it('values the purse of «Скриня» as the core pays it, by what the first day earns', () => {
    const rich = withRegalia(1e6);
    const chestOnly = { ...ctx, firstDayDucats: 1 };
    // A first day that earns almost nothing makes any purse worth the whole land: «Скриня» is the best payback.
    expect(legacyChoice(rich, chestOnly)?.id).toBe('chest');
  });
});

describe('two lands in one run (seed 1)', () => {
  let r: SimResult;
  let none: SimResult;
  let fixed: SimResult;
  let steward: SimResult;
  let waited: SimResult;
  const fixedPlan = ['chest', 'chest'] as const;
  beforeAll(() => {
    r = simulate({ seed: 1, days: 16, resettle: true });
    none = simulate({ seed: 1, days: 8, resettle: true, legacy: 'none' });
    fixed = simulate({ seed: 1, days: 8, resettle: true, legacy: fixedPlan });
    steward = simulate({ seed: 1, days: 10, resettle: true, legacy: ['steward'] });
    waited = simulate({ seed: 1, days: 9, resettle: true, resettleDelaySessions: PACING.sessionsPerDay });
  }, 240_000);

  it('moves to land 2 in the session that has the Bloom, with the regalia of the formula', () => {
    const [one, two] = r.lands;
    expect(one?.id).toBe('khortytsia');
    expect(two?.id).toBe('velykyi-luh');
    expect(one?.bloomSession).not.toBeNull();
    expect(two?.enteredSession).toBe(one?.bloomSession);
    const move = r.resettles[0];
    expect(move?.regalia).toBeGreaterThan(0);
    expect(move?.regalia).toBe(regaliaFor(Big.from(move?.lifetime ?? 0), landOf('khortytsia')));
    expect(r.final.completedVillages.map((c) => c.id)).toEqual(['khortytsia']);
  });

  it('spends the regalia on the tree and logs each rank', () => {
    const bought = r.legacy.reduce((a, l) => a + l.price, 0);
    expect(r.legacy.length).toBeGreaterThan(0);
    expect(bought).toBeLessThanOrEqual(r.resettles[0]?.regalia ?? 0);
    expect(Object.values(r.final.legacyTree).reduce((a, n) => a + n, 0)).toBe(r.legacy.length);
  });

  it('`--legacy none` buys nothing and a fixed list buys exactly that list (the policy changes the choice)', () => {
    expect(none.legacy).toHaveLength(0);
    expect(fixed.legacy.map((l) => l.id)).toEqual([...fixedPlan]);
    expect(fixed.legacy.map((l) => l.id)).not.toEqual(r.legacy.map((l) => l.id));
  });

  it('sets and hauls nets in land 2, apart from the economy actions', () => {
    expect(r.final.stats.netsSet).toBeGreaterThan(0);
    expect(r.final.stats.netsHauled).toBeGreaterThan(0);
    const second = r.sessions.filter((s) => s.index > (r.lands[1]?.enteredSession ?? Infinity));
    expect(second.some((s) => s.nets.sets > 0)).toBe(true);
    // The report's own corridor gate (median), not every session: one busy session is the pacing, not a bug (owner 2026-12-19).
    const gate = evaluate([r]).find((c) => c.id === 'sessionActions land 2 (median, after the entry session)');
    expect(gate?.ok).toBe(true);
  });

  it('never counts a net set or haul as an economy action', () => {
    // Land 2 with nothing to buy (no ducats, no taps, no claims): the only thing the bot can do is set a net.
    const base = createInitialState({ seed: 1, now: DEFAULT_EPOCH });
    const initial = {
      ...base,
      village: freshVillage('velykyi-luh'),
      currencies: { ...base.currencies, ducats: Big.ZERO },
    };
    const first = simulate({
      seed: 1,
      days: 1,
      initial,
      taps: false,
      daily: false,
      sinks: false,
      autoBuy: false,
      meta: false,
    }).sessions[0];
    expect(first?.nets.sets).toBeGreaterThan(0);
    expect(first?.actions).toBe(0);
  });

  it('the day log keeps the move day whole: no day earns less than its raid loot or below zero (M6-02)', () => {
    const moveDay = Math.ceil((r.resettles[0]?.session ?? Infinity) / PACING.sessionsPerDay);
    expect(r.dayLog.some((d) => d.day === moveDay)).toBe(true);
    for (const d of r.dayLog) {
      expect(d.earnedDucats).toBeGreaterThanOrEqual(0);
      expect(d.raidDucats).toBeLessThanOrEqual(d.earnedDucats);
    }
  });

  it('raidLootShare is reported per land, each a share of that land’s own ducats to its Bloom (M6-02)', () => {
    const rows = evaluate([r]).filter((c) => c.id.startsWith('raidLootShare'));
    expect(rows.map((c) => c.id)).toEqual(r.lands.map((l) => `raidLootShare ${l.id} (to bloom)`));
    expect(rows.every((c) => !c.gate)).toBe(true);
    for (const l of r.lands) {
      expect(l.earnedDucats).toBeGreaterThan(0);
      expect(l.raidDucats).toBeGreaterThan(0);
      expect(l.raidDucats).toBeLessThan(l.earnedDucats);
    }
  });

  it('claims the tribute of the lands of the kin when a session opens', () => {
    const entered = r.lands[1]?.enteredSession ?? Infinity;
    expect(r.tribute.length).toBeGreaterThan(0);
    expect(r.tribute.every((t) => t.session > entered && t.glory > 0)).toBe(true);
  });

  it('«Господар» buys while a session is open, counted apart from the economy actions', () => {
    const autos = steward.sessions.reduce((a, s) => a + s.auto, 0);
    expect(autos).toBeGreaterThan(0);
    // Off: the same run buys none; the default run (no «Господар» rank bought) buys none either.
    expect(r.sessions.reduce((a, s) => a + s.auto, 0)).toBe(0);
    const off = simulate({ seed: 1, days: 7, resettle: true, legacy: ['steward'], autoBuy: false });
    expect(off.sessions.reduce((a, s) => a + s.auto, 0)).toBe(0);
  });

  it('«якби чекав день»: the move comes a day (two sessions) after the Bloom, with more regalia', () => {
    const bloom = r.lands[0]?.bloomSession ?? Infinity;
    expect(waited.resettles[0]?.session).toBe(bloom + PACING.sessionsPerDay);
    expect(waited.resettles[0]?.regalia ?? 0).toBeGreaterThan(r.resettles[0]?.regalia ?? Infinity);
  });

  it('logs the new novelties once each: resettle, landEntered, legacyNode, mechanicStep (steps 2 and 3), netsFirst', () => {
    const kinds = new Set(r.novelties.map((n) => n.kind));
    for (const k of ['resettle', 'landEntered', 'legacyNode', 'mechanicStep', 'netsFirst'] as const)
      expect(kinds.has(k)).toBe(true);
    const steps = r.novelties.filter((n) => n.kind === 'mechanicStep').map((n) => n.ref);
    expect(new Set(steps).size).toBe(steps.length);
    for (const step of NETS.steps) expect(steps).toContain(`step${String(step.step)}`);
    expect(r.novelties.filter((n) => n.kind === 'netsFirst')).toHaveLength(1);
  });

  it('reaches land 2 Bloom within the run and the report shows the days to Bloom of each land, and the regalia', () => {
    expect(r.lands[1]?.bloomSec).not.toBeNull();
    const [d1, d2] = landDays(r);
    const n = (x: number | null | undefined): string => String(Number((x ?? NaN).toFixed(2)));
    const text = renderReport([r], evaluate([r]));
    const row = text.split('\n').find((l) => l.startsWith(`| ${String(r.seed)} | ${n(d1)} |`));
    expect(row).toBeDefined();
    expect(row).toContain(`| ${n(d2)} |`);
    expect(row).toContain(`| ${String(r.resettles[0]?.regalia)} |`);
    expect(text).toContain('regalia');
  });

  it('is deterministic, byte for byte', () => {
    const again = simulate({ seed: 1, days: 16, resettle: true });
    expect(JSON.stringify(again.lands)).toBe(JSON.stringify(r.lands));
    expect(JSON.stringify(again.legacy)).toBe(JSON.stringify(r.legacy));
  });

  it('every land-2 calendar entry is seen, inside its window (the gated «calendar» rows)', () => {
    const rows = evaluate([r]).filter((c) => CALENDAR_LAND2.some((e) => c.id === `calendar ${e.id}`));
    expect(rows).toHaveLength(CALENDAR_LAND2.length);
    for (const row of rows) expect(row, row.id).toMatchObject({ ok: true, gate: true });
    expect(calendarSessions(r, CALENDAR_LAND2).every((x) => x !== null)).toBe(true);
  });
});

describe('--check: the land-2 gates', () => {
  const sessions = Array.from({ length: 30 }, (_, i) => ({
    index: i + 1,
    start: i * 43_200,
    actions: 8,
    culture: 0,
    heroPresses: {},
    noticeable: 3,
    noticeableAtOpen: 3,
    claims: { chain: 0, chore: 0 },
    choreRewards: 0,
    raids: { starts: 0, claims: 0, again: 0, claimAll: 0 },
    nets: { sets: 0, hauls: 0 },
    auto: 0,
    openSlots: 2,
    ads: 0,
  }));
  const land = (id: LandLog['id'], enteredSession: number, bloomSession: number | null, days: number): LandLog => ({
    id,
    enteredSec: 0,
    enteredSession,
    bloomSec: bloomSession === null ? null : days * DAY_SEC,
    bloomSession,
    earnedDucats: 0,
    raidDucats: 0,
  });
  const run = (days1: number, days2: number): SimResult => ({
    seed: 5,
    profile: 'free',
    spends: false,
    sinks: [],
    metaFirsts: {},
    income: emptySplit(),
    days: 30,
    firstPurchaseSec: 0,
    firstRaidSec: 0,
    bloomSec: days1 * DAY_SEC,
    bloomSession: 10,
    sessions,
    novelties: sessions.map((s) => ({
      session: s.index,
      t: s.start,
      kind: 'building' as const,
      ref: `b${String(s.index)}`,
    })),
    milestones: {},
    offlineShare: 0.5,
    raidClaims: [],
    dayLog: [],
    lands: [land('khortytsia', 1, 10, days1), { ...land('velykyi-luh', 10, 24, days2), enteredSec: days1 * DAY_SEC }],
    resettles: [],
    legacy: [],
    tribute: [],
    final: createInitialState({ seed: 5, now: DEFAULT_EPOCH }),
  });
  const slow = (r: SimResult) => evaluate([r]).find((c) => c.id === 'nextLandSlowdown');

  it('nextLandSlowdown: land 2 days / land 1 days in [1.3, 1.5]', () => {
    const [min, max] = [PACING.nextLandSlowdown.min, PACING.nextLandSlowdown.max];
    // Land 2's days run from the move: bloom2 − enter2.
    expect(slow(run(5, 5 + 5 * ((min + max) / 2)))).toMatchObject({ ok: true, gate: true });
    expect(slow(run(5, 5 + 5 * 1.2))).toMatchObject({ ok: false, gate: true });
    expect(slow(run(5, 5 + 5 * 1.6))).toMatchObject({ ok: false, gate: true });
  });

  it('a run that never reaches land 2 does not invent a ratio (and does not gate it)', () => {
    const r: SimResult = { ...run(5, 5), lands: [land('khortytsia', 1, 10, 5)] };
    expect(evaluate([r]).find((c) => c.id === 'nextLandSlowdown')).toBeUndefined();
  });

  it('a run that moved but never bloomed in land 2 fails the ratio', () => {
    const r: SimResult = {
      ...run(5, 5),
      lands: [land('khortytsia', 1, 10, 5), { ...land('velykyi-luh', 10, null, 0) }],
    };
    expect(slow(r)).toMatchObject({ ok: false, gate: true });
  });
});

describe('land-2 calendar rows with a handmade run (windows counted from the entry session)', () => {
  const entered = 10;
  const sessions = Array.from({ length: 30 }, (_, i) => ({
    index: i + 1,
    start: i * 43_200,
    actions: 8,
    culture: 0,
    heroPresses: {},
    noticeable: 3,
    noticeableAtOpen: 3,
    claims: { chain: 0, chore: 0 },
    choreRewards: 0,
    raids: { starts: 0, claims: 0, again: 0, claimAll: 0 },
    nets: { sets: 0, hauls: 0 },
    auto: 0,
    openSlots: 2,
    ads: 0,
  }));
  const at = (session: number, ref: string) => ({
    session,
    t: session,
    kind: 'storyBeat' as const,
    ref,
  });
  const run: SimResult = {
    seed: 5,
    profile: 'free',
    spends: false,
    sinks: [],
    metaFirsts: {},
    income: emptySplit(),
    days: 30,
    firstPurchaseSec: 0,
    firstRaidSec: 0,
    bloomSec: 5 * DAY_SEC,
    bloomSession: entered,
    sessions,
    novelties: [at(entered, 'in-entry-session'), at(entered + 4, 'five-in'), at(entered + 1, 'second-session')],
    milestones: {},
    offlineShare: 0.5,
    raidClaims: [],
    dayLog: [],
    lands: [
      {
        id: 'khortytsia',
        enteredSec: 0,
        enteredSession: 1,
        bloomSec: 5 * DAY_SEC,
        bloomSession: entered,
        earnedDucats: 0,
        raidDucats: 0,
      },
      {
        id: 'velykyi-luh',
        enteredSec: 5 * DAY_SEC,
        enteredSession: entered,
        bloomSec: 12 * DAY_SEC,
        bloomSession: 24,
        earnedDucats: 0,
        raidDucats: 0,
      },
    ],
    resettles: [],
    legacy: [],
    tribute: [],
    final: createInitialState({ seed: 5, now: DEFAULT_EPOCH }),
  };
  const entry = (id: string, ref: string, min: number, max: number): CalendarEntry => ({
    id,
    kind: 'storyBeat',
    ref,
    sessions: { min, max },
    fromEntry: true,
  });
  const rows = evaluate(
    [run],
    PACING,
    [],
    [
      entry('a', 'in-entry-session', 1, 1),
      entry('b', 'five-in', 1, 2),
      entry('c', 'five-in-ok', 1, 2),
      entry('d', 'second-session', 2, 2),
    ],
  ).filter((c) => c.id.startsWith('calendar '));
  const row = (id: string) => rows.find((c) => c.id === `calendar ${id}`);

  it('a beat in the entry session counts as session 1 (at − entered + 1)', () => {
    expect(row('a')).toMatchObject({ actual: 'S1', ok: true, gate: true });
    expect(row('d')).toMatchObject({ actual: 'S2', ok: true });
  });

  it('an entry outside its window fails the gate; one never seen is «never»', () => {
    expect(row('b')).toMatchObject({ actual: 'S5', ok: false, gate: true });
    expect(row('c')).toMatchObject({ actual: 'never', ok: false, gate: true });
  });
});
