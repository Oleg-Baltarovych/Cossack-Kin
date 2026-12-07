// The bot of lands 1–2 (plan M5-10, SPEC §12.3 «Краї 1–2 у боті»): the move on the first session with Bloom, the legacy
// tree by payback, the nets, the new novelties and the land-2 gates of `--check`. The bot plays the real core (no copy of a
// formula): the assertions read what the core did.
import { beforeAll, describe, expect, it } from 'vitest';
import { LANDS } from '../../../src/content/lands.ts';
import { LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { CALENDAR_LAND2, PACING } from '../../../src/content/pacing.ts';
import { NETS } from '../../../src/content/villages/velykyi-luh.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { Big } from '../../../src/core/big.ts';
import { regaliaFor } from '../../../src/core/systems/prestige.ts';
import { legacyChoice } from '../../../tools/lib/balance/legacy-policy.ts';
import { calendarSessions, evaluate, renderReport } from '../../../tools/lib/balance/report.ts';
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
  const state = (catchTotal: number) => {
    const s = createInitialState({ seed: 1, now: DEFAULT_EPOCH });
    return { catchTotal, s };
  };
  const step1 = state(0).catchTotal;
  const step2 = NETS.steps[1]?.fromCatch ?? Infinity;
  const hours = (h: number): number => h * 3600_000;
  it('step 1 knows 1 h and 2 h; step 2 opens 4 h', () => {
    expect(netTone(step1, hours(12))).toBe('h2');
    expect(netTone(step2, hours(12))).toBe('h4');
  });
  it('a tоня that would not be back before the session is not set', () => {
    expect(netTone(step2, hours(3))).toBe('h2');
    expect(netTone(step2, hours(1.5))).toBe('h1');
    expect(netTone(step2, hours(0.5))).toBeNull();
  });
});

describe('legacyChoice: the best payback in days', () => {
  const land2 = LANDS[1];
  it('with too few regalia it buys nothing', () => {
    if (!land2) throw new Error('no land 2');
    const s = {
      ...createInitialState({ seed: 1, now: DEFAULT_EPOCH }),
      currencies: { ...createInitialState({ seed: 1, now: DEFAULT_EPOCH }).currencies, regalia: 1 },
    };
    const ctx = { landDays: 5, firstDayDucats: 1e4, offlineShare: 0.9, gapSec: 12 * 3600 };
    expect(legacyChoice(s, ctx)).toBeNull();
  });
  it('picks an affordable rank, never one it cannot pay', () => {
    const s0 = createInitialState({ seed: 1, now: DEFAULT_EPOCH });
    const s = { ...s0, currencies: { ...s0.currencies, regalia: 30 } };
    const ctx = { landDays: 5, firstDayDucats: 1e4, offlineShare: 0.9, gapSec: 12 * 3600 };
    const pick = legacyChoice(s, ctx);
    expect(pick).not.toBeNull();
    const node = LEGACY_NODES.find((n) => n.id === pick?.id);
    expect(node && legacyPrice(node, 0)).toBeLessThanOrEqual(30);
  });
});

describe('two lands in one run (seed 1)', () => {
  let r: SimResult;
  beforeAll(() => {
    r = simulate({ seed: 1, days: 16, resettle: true });
  }, 60_000);

  it('moves to land 2 in the session that has the Bloom, with the regalia of the formula', () => {
    const [one, two] = r.lands;
    expect(one?.id).toBe('khortytsia');
    expect(two?.id).toBe('velykyi-luh');
    expect(one?.bloomSession).not.toBeNull();
    expect(two?.enteredSession).toBe(one?.bloomSession);
    const move = r.resettles[0];
    expect(move?.regalia).toBeGreaterThan(0);
    expect(move?.regalia).toBe(regaliaFor(Big.from(move?.lifetime ?? 0), LANDS[0] ?? LANDS[0]!));
    expect(r.final.completedVillages.map((c) => c.id)).toEqual(['khortytsia']);
  });

  it('spends the regalia on the tree and logs each rank', () => {
    const bought = r.legacy.reduce((a, l) => a + l.price, 0);
    expect(r.legacy.length).toBeGreaterThan(0);
    expect(bought).toBeLessThanOrEqual(r.resettles[0]?.regalia ?? 0);
    expect(Object.values(r.final.legacyTree).reduce((a, n) => a + (n ?? 0), 0)).toBe(r.legacy.length);
  });

  it('sets and hauls nets in land 2, apart from the economy actions', () => {
    expect(r.final.stats.netsSet).toBeGreaterThan(0);
    expect(r.final.stats.netsHauled).toBeGreaterThan(0);
    const second = r.sessions.filter((s) => s.index > (r.lands[1]?.enteredSession ?? Infinity));
    expect(second.some((s) => s.nets.sets > 0)).toBe(true);
    expect(second.every((s) => s.actions <= 40)).toBe(true);
  });

  it('logs the new novelties once each: resettle, landEntered, legacyNode, mechanicStep, netsFirst', () => {
    const kinds = new Set(r.novelties.map((n) => n.kind));
    for (const k of ['resettle', 'landEntered', 'legacyNode', 'netsFirst'] as const) expect(kinds.has(k)).toBe(true);
    const steps = r.novelties.filter((n) => n.kind === 'mechanicStep').map((n) => n.ref);
    expect(new Set(steps).size).toBe(steps.length);
    expect(r.novelties.filter((n) => n.kind === 'netsFirst')).toHaveLength(1);
  });

  it('reaches land 2 Bloom within the run and the report shows both lands and the regalia', () => {
    expect(r.lands[1]?.bloomSec).not.toBeNull();
    const text = renderReport([r], evaluate([r]));
    expect(text).toContain('Lands');
    expect(text).toContain('regalia');
  });

  it('is deterministic, byte for byte', () => {
    const again = simulate({ seed: 1, days: 16, resettle: true });
    expect(JSON.stringify(again.lands)).toBe(JSON.stringify(r.lands));
    expect(JSON.stringify(again.legacy)).toBe(JSON.stringify(r.legacy));
  });

  it('every land-2 calendar entry is looked up (none «never» for the kinds the bot does)', () => {
    const seen = calendarSessions(r, CALENDAR_LAND2);
    expect(seen).toHaveLength(CALENDAR_LAND2.length);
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
  }));
  const land = (id: LandLog['id'], enteredSession: number, bloomSession: number | null, days: number): LandLog => ({
    id,
    enteredSec: 0,
    enteredSession,
    bloomSec: bloomSession === null ? null : days * DAY_SEC,
    bloomSession,
  });
  const run = (days1: number, days2: number): SimResult => ({
    seed: 5,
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
