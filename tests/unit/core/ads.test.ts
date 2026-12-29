// Rewarded ads in core (plan M8-06; SPEC §4.3, §3.4, §3.8; ADR 021, 022): `adOffer` is the preview the UI reads and
// `applyAds` grants exactly it — every placement, through the one action skeleton. Caps hold at their edges (25 a
// day, 30 s between watched ads, each placement's own cap, the day never goes back); a `noAds` proof counts only with
// the live entitlement the platform passes in (never the save's cache); the fair is a time breakpoint of `advance`,
// outside `steadyModifiers`. Every state a step leaves passes the save gate.
import { describe, expect, it } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { landOf } from '../../../src/content/lands.ts';
import { withLevels } from '../../../src/core/levels.ts';
import { ADS, CALENDAR, type AdPlacement } from '../../../src/content/monetization.ts';
import { WEEKLY, DAILY, type PoolQuestDef } from '../../../src/content/quests.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action, AdAction } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { Big } from '../../../src/core/big.ts';
import { modifierBreakdown, sourcesAmount } from '../../../src/core/sources-selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { collectModifiers, farmIncomeRate, steadyModifiers } from '../../../src/core/modifiers.ts';
import { applyOffline, tick } from '../../../src/core/offline.ts';
import { createRng } from '../../../src/core/rng.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { createInitialState, type GameState, type Stats } from '../../../src/core/state.ts';
import { adOffer, adRefs, allRaidsDoubleOffer, applyAds, type AdRights } from '../../../src/core/systems/ads.ts';
import { rerollPick } from '../../../src/core/systems/daily-actions.ts';
import { weekOfDay, weekStartDay } from '../../../src/core/systems/daily.ts';
import { dayAt, dayStart, questDay } from '../../../src/core/systems/quests.ts';
import { previewRaid, raidTier, type RaidRoll, type RaidSlot } from '../../../src/core/systems/raids.ts';
import { rewardRates } from '../../../src/core/systems/reward.ts';
import { netBaseDucats } from '../../../src/core/systems/village-mechanics/nets.ts';
import { LAND1_BEAT_IDS, withOwnLevels } from './land1.ts';
import { moved } from './prestige-states.ts';

/** 2025-11-17 17:20 UTC — a Monday. */
const T0 = 1_763_400_000_000;
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const IDLE: RaidSlot = { kind: 'idle' };
const WATCHED: AdRights = { noAds: false };
const NO_ADS: AdRights = { noAds: true };
const FAIR = ADS.placements.fair.reward;
/** M6's placements, granted in meta-actions.test (the stork, the visitor) and news-achievements.test (the news). */
const M6_PLACEMENTS: readonly AdPlacement[] = ['stork', 'news', 'visitor'];
const RETURN = ADS.placements.return.reward;

const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v)) as unknown;
const gate = (s: GameState): string => {
  const r = validateState(json(s));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const rejected = (events: readonly GameEvent[]): string | undefined => of(events, 'ActionRejected')[0]?.reason;
const rel = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));

/** Runs an ad action and checks the state it leaves against the save gate. */
function run(s: GameState, action: AdAction, now: number, rights: AdRights = WATCHED): ReturnType<typeof applyAds> {
  const r = applyAds(s, action, now, rights);
  expect(gate(r.state), action.type).toBe('ok');
  return r;
}
type AdReward = Extract<AdAction, { type: 'adReward' }>;
const reward = (placement: AdReward['placement'], ref?: number, proof: 'rewarded' | 'noAds' = 'rewarded'): AdReward =>
  ref === undefined ? { type: 'adReward', placement, proof } : { type: 'adReward', placement, ref, proof };

const defOf = <Id extends string>(pool: readonly PoolQuestDef<Id>[], id: Id): PoolQuestDef<Id> => {
  const d = pool.find((q) => q.id === id);
  if (!d) throw new Error(id);
  return d;
};
/** `s` with every weekly quest's counter past its goal. */
function weeklyDone(s: GameState): GameState {
  const w = s.quests.weekly;
  let stats: Stats = s.stats;
  for (const i of [0, 1, 2] as const) {
    const goal = defOf(WEEKLY.pool, w.ids[i]).goal;
    stats = { ...stats, [goal.stat]: Math.max(stats[goal.stat], w.base[i] + goal.n) };
  }
  return { ...s, stats };
}
const slotRaid = (s: GameState, slot: number): RaidRoll => {
  const x = s.raids.slots[slot];
  if (!x || x.kind === 'idle') throw new Error(`slot ${String(slot)} is idle`);
  return x.raid;
};

/** A land-1 game on its 3rd day (the calendar open), the fair built, an army for any raid; nothing pending. */
function game(): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  const at = T0 + 2 * DAY;
  return advance(
    {
      ...s,
      rng: createRng(3),
      story: { seen: [...LAND1_BEAT_IDS] },
      village: withOwnLevels(s.village, { field: 30, garden: 12, windmill: 8, fair: 2 }),
      army: { infantry: 2000 },
      stats: { ...s.stats, hires: 2000 },
      raids: { slots: [IDLE, IDLE, IDLE], rumorDay: -1, pity: 0 },
    },
    at,
  ).state;
}

/**
 * `game()` with every M8 placement offerable at the returned `now`: a return report (1 h away), a raid on the road
 * (slot 0), one back (slot 1), the weekly quests ticked off (the chest waits), the calendar not yet claimed today.
 */
function ready(): { s: GameState; now: number } {
  let s = game();
  const t = s.time.lastSeen;
  s = applyAny(s, { type: 'startRaid', slot: 1, tier: 'm5' }, t).state;
  s = applyAny(s, { type: 'startRaid', slot: 0, tier: 'h8' }, t).state;
  s = applyOffline(s, t + HOUR).state;
  s = weeklyDone(s);
  for (const i of [0, 1, 2]) s = applyAny(s, { type: 'claimWeekly', i }, s.time.lastSeen).state;
  expect(s.raids.slots[0]?.kind).toBe('running');
  expect(s.raids.slots[1]?.kind).toBe('returned');
  expect(s.returnReport).not.toBeNull();
  expect(gate(s)).toBe('ok');
  return { s, now: s.time.lastSeen };
}

/** A daily quest place that can be rerolled in `s` (not done, not claimed). */
function rerollable(s: GameState, now: number): number {
  const i = [0, 1, 2].find((x) => adOffer(s, 'dailyReroll', x, now, WATCHED).kind === 'ready');
  if (i === undefined) throw new Error('no rerollable daily quest');
  return i;
}

/** Every placement with the ref that makes it ready in `ready()`. */
function placements(s: GameState, now: number): readonly (readonly [AdReward, string])[] {
  return [
    [reward('return'), 'return'],
    [reward('fair'), 'fair'],
    [reward('raidHurry', 0), 'raidHurry'],
    [reward('raidDouble', 1), 'raidDouble'],
    [reward('dailyReroll', rerollable(s, now)), 'dailyReroll'],
    [reward('calendarDouble'), 'calendarDouble'],
    [reward('weeklyDouble'), 'weeklyDouble'],
    [reward('gift'), 'gift'],
  ] as const;
}

const withAds = (s: GameState, ads: Partial<GameState['ads']>, rewarded: number): GameState => ({
  ...s,
  ads: { day: questDay(s), total: 0, at: {}, counts: {}, ...ads },
  stats: { ...s.stats, adsRewarded: rewarded },
});

describe('preview = grant on every placement (AC 1)', () => {
  it('the offer of each placement is exactly what the reward grants, then counted', () => {
    const { s, now } = ready();
    const seen = new Set<string>();
    for (const [action, name] of placements(s, now)) {
      const offer = adOffer(s, action.placement, action.ref, now, WATCHED);
      expect(offer.kind, name).toBe('ready');
      if (offer.kind !== 'ready') continue;
      expect(offer.events.length, name).toBeGreaterThan(0);
      const r = run(s, action, now);
      expect(rejected(r.events), name).toBeUndefined();
      expect(r.events.slice(0, offer.events.length), name).toEqual(offer.events);
      expect(of(r.events, 'AdRewarded'), name).toEqual([
        { type: 'AdRewarded', placement: action.placement, proof: 'rewarded' },
      ]);
      expect(r.state.ads.total, name).toBe(1);
      expect(r.state.ads.counts[action.placement], name).toBe(1);
      expect(r.state.ads.at, name).toEqual({ [action.placement]: now });
      expect(r.state.stats.adsRewarded, name).toBe(s.stats.adsRewarded + 1);
      seen.add(action.placement);
    }
    // Every M8 placement is covered.
    expect([...seen].sort()).toEqual(
      Object.keys(ADS.placements)
        .filter((p) => !M6_PLACEMENTS.some((m) => m === p))
        .sort(),
    );
  });

  it("M6's placements with nothing to act on (no catch, no visit tapped, the news not open yet) are locked: nothing changes", () => {
    const { s, now } = ready();
    for (const placement of M6_PLACEMENTS) {
      const reason = placement === 'news' ? 'notReady' : 'locked';
      expect(adOffer(s, placement, 0, now, WATCHED), placement).toEqual({ kind: 'locked', reason });
      const r = run(s, reward(placement, 0), now);
      expect(rejected(r.events), placement).toBe(reason);
      expect(r.state.ads, placement).toEqual(s.ads);
      expect(r.state.currencies, placement).toEqual(s.currencies);
    }
  });

  it('applyAny routes the ad actions with the rights it is given', () => {
    const { s, now } = ready();
    const a: Action = reward('fair', undefined, 'noAds');
    expect(rejected(applyAny(s, a, now).events)).toBe('proof');
    expect(rejected(applyAny(s, a, now, NO_ADS).events)).toBeUndefined();
  });
});

describe('«Без реклами»: the proof counts only with the live entitlement (ADR 021, M8-11 notes)', () => {
  it('a noAds proof without the entitlement is refused and grants nothing — even with the save cache set', () => {
    const { s, now } = ready();
    const cached: GameState = {
      ...s,
      purchases: { ...s.purchases, cache: { noAds: true, starter: false, checkedAt: now } },
    };
    for (const [action] of placements(s, now)) {
      const r = run(cached, { ...action, proof: 'noAds' }, now, WATCHED);
      expect(rejected(r.events), action.placement).toBe('proof');
      expect(r.state).toEqual(advance(cached, now).state);
    }
  });

  it('with the entitlement every placement pays at once; no 30 s between two rewards (Q10)', () => {
    const { s, now } = ready();
    const a = run(s, reward('fair', undefined, 'noAds'), now, NO_ADS);
    expect(of(a.events, 'AdRewarded')).toEqual([{ type: 'AdRewarded', placement: 'fair', proof: 'noAds' }]);
    const b = run(a.state, reward('raidHurry', 0, 'noAds'), now, NO_ADS);
    expect(rejected(b.events)).toBeUndefined();
    expect(b.state.ads.total).toBe(2);
    // A watched ad right after still waits its 30 s.
    expect(rejected(run(b.state, reward('raidHurry', 0), now + 29 * SEC).events)).toBe('cooldown');
  });

  it('«Забрати все ×2» is for «Без реклами» only; each raid counts in its own cap and in the day', () => {
    let s = game();
    const t = s.time.lastSeen;
    s = applyAny(s, { type: 'startRaid', slot: 0, tier: 'm5' }, t).state;
    s = applyAny(s, { type: 'startRaid', slot: 1, tier: 'm5' }, t).state;
    s = advance(s, t + 10 * MIN).state;
    const now = s.time.lastSeen;
    expect(allRaidsDoubleOffer(s, now, WATCHED).kind).toBe('locked');
    expect(rejected(run(s, { type: 'claimAllRaidsDouble', proof: 'noAds' }, now, WATCHED).events)).toBe('proof');
    const offer = allRaidsDoubleOffer(s, now, NO_ADS);
    expect(offer.kind).toBe('ready');
    const r = run(s, { type: 'claimAllRaidsDouble', proof: 'noAds' }, now, NO_ADS);
    if (offer.kind === 'ready') expect(r.events.slice(0, offer.events.length)).toEqual(offer.events);
    const claims = of(r.events, 'RaidClaimed');
    expect(claims.map((c) => c.slot)).toEqual([0, 1]);
    for (const c of claims) {
      const roll = slotRaid(s, c.slot);
      expect(c.granted.ducats.eq(roll.loot.ducats.mul(2))).toBe(true);
    }
    expect(r.state.ads.counts.raidDouble).toBe(2);
    expect(r.state.ads.total).toBe(2);
    expect(of(r.events, 'AdRewarded')).toHaveLength(2);
    // Not enough left of the day for both → refused whole (the per-slot ×2 still works).
    const tight: GameState = {
      ...s,
      ads: { day: questDay(s), total: ADS.dailyTotal - 1, at: {}, counts: { gift: 0, return: ADS.dailyTotal - 1 } },
      stats: { ...s.stats, adsRewarded: ADS.dailyTotal - 1 },
    };
    expect(allRaidsDoubleOffer(tight, now, NO_ADS).kind).toBe('capped');
    expect(adOffer(tight, 'raidDouble', 0, now, NO_ADS).kind).toBe('ready');
  });
});

describe('caps at their edges (SPEC §4.3)', () => {
  it('24 of 25 today → one more; 25 → capped', () => {
    const { s, now } = ready();
    const at24 = withAds(s, { total: 24, counts: { return: 24 } }, 24);
    expect(adOffer(at24, 'fair', undefined, now, WATCHED).kind).toBe('ready');
    const r = run(at24, reward('fair'), now);
    expect(r.state.ads.total).toBe(25);
    expect(adOffer(r.state, 'gift', undefined, now + HOUR, WATCHED)).toEqual({ kind: 'capped' });
    expect(rejected(run(r.state, reward('gift'), now + HOUR).events)).toBe('cap');
  });

  it('a new day starts the counts again; the day never goes back (a zone moved west)', () => {
    const { s, now } = ready();
    const full = withAds(s, { total: 25, counts: { return: 25 } }, 25);
    expect(adOffer(full, 'fair', undefined, now, WATCHED).kind).toBe('capped');
    const tomorrow = advance(full, now + DAY).state;
    expect(adOffer(tomorrow, 'fair', undefined, now + DAY, WATCHED).kind).toBe('ready');
    const r = run(tomorrow, reward('fair'), now + DAY);
    expect(r.state.ads).toMatchObject({ day: questDay(tomorrow), total: 1, counts: { fair: 1 } });
    // The day's 25 taken in the easternmost zone, then the zone moved west: no new day (nor the day before).
    const east = withAds(
      { ...s, settings: { ...s.settings, tzOffsetMin: 14 * 60 } },
      { total: 25, counts: { return: 25 } },
      25,
    );
    const west: GameState = { ...east, settings: { ...east.settings, tzOffsetMin: -12 * 60 } };
    expect(dayAt(west.time.maxSeen, -12 * 60)).toBeLessThan(east.ads.day);
    expect(adOffer(west, 'fair', undefined, now, WATCHED).kind).toBe('capped');
  });

  it('30 s between watched ads: blocked until the last ad + 30 s, and while the clock is behind it', () => {
    const { s, now } = ready();
    const last = withAds(s, { total: 1, counts: { gift: 1 }, at: { gift: now - 3 * HOUR, fair: now - 29_999 } }, 1);
    expect(adOffer(last, 'fair', undefined, now, WATCHED)).toEqual({ kind: 'cooldown', until: now + 1 });
    expect(rejected(run(last, reward('fair'), now).events)).toBe('cooldown');
    expect(adOffer(last, 'fair', undefined, now + 1, WATCHED).kind).toBe('ready');
    expect(rejected(run(last, reward('fair'), now + 1).events)).toBeUndefined();
    // The clock set back before the last ad: blocked (for «Без реклами» too), whatever the gap was.
    const old = withAds(s, { total: 1, counts: { gift: 1 }, at: { fair: now - HOUR } }, 1);
    expect(adOffer(old, 'fair', undefined, now - HOUR - 1, WATCHED).kind).toBe('cooldown');
    expect(adOffer(old, 'fair', undefined, now - HOUR - 1, NO_ADS).kind).toBe('cooldown');
    expect(rejected(run(old, reward('fair'), now - HOUR - 1).events)).toBe('cooldown');
    expect(rejected(run(old, reward('fair', undefined, 'noAds'), now - HOUR - 1, NO_ADS).events)).toBe('cooldown');
  });

  it("the gift's 2 h run from the last gift only: another ad 30 s ago leaves it ready (M8-06b)", () => {
    const { s, now } = ready();
    const fair = run(s, reward('fair'), now).state;
    expect(adOffer(fair, 'gift', undefined, now + 29 * SEC, WATCHED)).toEqual({
      kind: 'cooldown',
      until: now + 30 * SEC,
    });
    expect(adOffer(fair, 'gift', undefined, now + 30 * SEC, WATCHED).kind).toBe('ready');
    const r = run(fair, reward('gift'), now + 30 * SEC);
    expect(rejected(r.events)).toBeUndefined();
    expect(r.state.ads.at).toEqual({ fair: now, gift: now + 30 * SEC });
  });

  it('a gift at T holds the next gift until T + 2 h; a fair at T + 1 min is not held and does not move it (M8-06b)', () => {
    const { s, now } = ready();
    const cd = ADS.placements.gift.reward.cooldownSec * SEC;
    const gifted = run(s, reward('gift'), now).state;
    expect(adOffer(gifted, 'fair', undefined, now + MIN, WATCHED).kind).toBe('ready');
    const fair = run(gifted, reward('fair'), now + MIN).state;
    expect(fair.ads.at).toEqual({ gift: now, fair: now + MIN });
    expect(adOffer(fair, 'gift', undefined, now + cd - 1, WATCHED)).toEqual({ kind: 'cooldown', until: now + cd });
    expect(rejected(run(fair, reward('gift'), now + cd - 1).events)).toBe('cooldown');
    expect(adOffer(fair, 'gift', undefined, now + cd, WATCHED).kind).toBe('ready');
    expect(rejected(run(fair, reward('gift'), now + cd).events)).toBeUndefined();
  });

  it('the clock behind the last gift blocks the gift, for «Без реклами» too (M8-06b)', () => {
    const { s, now } = ready();
    const cd = ADS.placements.gift.reward.cooldownSec * SEC;
    const old = withAds(s, { total: 1, counts: { gift: 1 }, at: { gift: now - 3 * HOUR } }, 1);
    expect(adOffer(old, 'gift', undefined, now, WATCHED).kind).toBe('ready');
    const behind = now - 3 * HOUR - 1;
    expect(adOffer(old, 'gift', undefined, behind, WATCHED)).toEqual({ kind: 'cooldown', until: now - 3 * HOUR + cd });
    expect(adOffer(old, 'gift', undefined, behind, NO_ADS).kind).toBe('cooldown');
    expect(rejected(run(old, reward('gift'), behind).events)).toBe('cooldown');
  });

  it('per-placement caps: fair 8, gift 3 a day (2 h apart), reroll 1, calendar and weekly once, hurry 2 a raid', () => {
    const { s, now } = ready();
    expect(adOffer(withAds(s, { total: 7, counts: { fair: 7 } }, 7), 'fair', undefined, now, WATCHED).kind).toBe(
      'ready',
    );
    expect(adOffer(withAds(s, { total: 8, counts: { fair: 8 } }, 8), 'fair', undefined, now, WATCHED).kind).toBe(
      'capped',
    );
    expect(
      adOffer(withAds(s, { total: 3, counts: { gift: 3 } }, 3), 'gift', undefined, now + 3 * HOUR, WATCHED).kind,
    ).toBe('capped');
    // The gift's 2 h hold for «Без реклами» as well.
    const gifted = run(s, reward('gift', undefined, 'noAds'), now, NO_ADS).state;
    const cd = ADS.placements.gift.reward.cooldownSec * SEC;
    expect(adOffer(gifted, 'gift', undefined, now + cd - 1, NO_ADS)).toEqual({ kind: 'cooldown', until: now + cd });
    expect(adOffer(gifted, 'gift', undefined, now + cd, NO_ADS).kind).toBe('ready');

    const i = rerollable(s, now);
    const rerolled = run(s, reward('dailyReroll', i), now).state;
    expect(rerolled.quests.daily.rerolls.ad).toBe(1);
    const j = [0, 1, 2].find((x) => x !== i) ?? 0;
    expect(adOffer(rerolled, 'dailyReroll', j, now + MIN, WATCHED).kind).toBe('capped');

    const cal = run(s, reward('calendarDouble'), now).state;
    expect(adOffer(cal, 'calendarDouble', undefined, now + MIN, WATCHED).kind).toBe('capped');
    const week = run(s, reward('weeklyDouble'), now).state;
    expect(adOffer(week, 'weeklyDouble', undefined, now + MIN, WATCHED).kind).toBe('capped');

    const h1 = run(s, reward('raidHurry', 0), now).state;
    const h2 = run(h1, reward('raidHurry', 0), now + MIN).state;
    expect(slotRaid(h2, 0).hurries).toBe(2);
    expect(adOffer(h2, 'raidHurry', 0, now + 2 * MIN, WATCHED).kind).toBe('capped');
    expect(rejected(run(h2, reward('raidHurry', 0), now + 2 * MIN).events)).toBe('cap');
  });

  it('nothing to act on → locked with the reason', () => {
    const s = game();
    const now = s.time.lastSeen;
    expect(adOffer(s, 'return', undefined, now, WATCHED)).toEqual({ kind: 'locked', reason: 'noReport' });
    expect(adOffer(s, 'raidHurry', 0, now, WATCHED)).toEqual({ kind: 'locked', reason: 'locked' });
    expect(adOffer(s, 'raidDouble', 0, now, WATCHED)).toEqual({ kind: 'locked', reason: 'notReturned' });
    expect(adOffer(s, 'raidHurry', 7, now, WATCHED)).toEqual({ kind: 'locked', reason: 'range' });
    expect(adOffer(s, 'raidHurry', undefined, now, WATCHED)).toEqual({ kind: 'locked', reason: 'range' });
    expect(adOffer(s, 'weeklyDouble', undefined, now, WATCHED)).toEqual({ kind: 'locked', reason: 'notDone' });
    const noFair: GameState = { ...s, village: withOwnLevels(s.village, { fair: 0 }) };
    expect(adOffer(noFair, 'fair', undefined, now, WATCHED)).toEqual({ kind: 'locked', reason: 'locked' });
    // The calendar opens on the game's 2nd day (Q11).
    const first = createInitialState({ seed: 5, now: T0 });
    expect(adOffer(first, 'calendarDouble', undefined, T0, WATCHED)).toEqual({ kind: 'locked', reason: 'notToday' });
  });
});

/** Land 2 just entered, every building at level 20 (an income to double). */
function luhWithIncome(): GameState {
  const s = moved(1);
  const levels = Object.fromEntries(landOf(s.village.id).buildingIds.map((id) => [id, 20]));
  return { ...s, village: withLevels(s.village, levels) };
}

describe('the return window ×2 (SPEC §3.8, Q16)', () => {
  it('doubles the report: ducats ≤ returnDoubleCapSec of the rate the report used; glory never past its store', () => {
    for (const [s0, hours] of [
      [game(), 1],
      [game(), 8],
      // Land 2: «тиха вода» raises offlineMult (the report's own rate).
      [luhWithIncome(), 8],
    ] as const) {
      const t = s0.time.lastSeen;
      const s = applyOffline(s0, t + hours * HOUR).state;
      const r = s.returnReport;
      if (!r) throw new Error('no report');
      const mods = steadyModifiers(s);
      const rates = rewardRates(s);
      const more = RETURN.mult - 1;
      const extra = Big.min(r.ducats.mul(more), rates.income.mul(mods.offlineMult * RETURN.returnDoubleCapSec));
      const store = rates.glory.mul(mods.gloryCapSec);
      const room = Big.max(Big.ZERO, store.sub(r.glory));
      const extraGlory = Big.min(Big.min(r.glory.mul(more), rates.glory.mul(RETURN.returnDoubleCapSec)), room);
      const out = run(s, reward('return'), s.time.lastSeen);
      const claimed = of(out.events, 'ReturnClaimed')[0];
      if (!claimed) throw new Error('not claimed');
      expect(rel(claimed.ducats, r.ducats.add(extra))).toBeLessThan(1e-12);
      expect(rel(claimed.glory, r.glory.add(extraGlory))).toBeLessThan(1e-12);
      expect(claimed.glory.lte(Big.max(store, r.glory).mul(1 + 1e-12))).toBe(true);
      expect(out.state.returnReport).toBeNull();
      if (hours === 8) {
        expect(extra.lt(r.ducats)).toBe(true);
        // Eight hours fill the glory store: ×2 adds no glory past it.
        expect(rel(claimed.glory, Big.max(store, r.glory))).toBeLessThan(1e-9);
      } else expect(rel(extraGlory, r.glory)).toBeLessThan(1e-12);
    }
  });

  it('only after ≥ 15 min away; never on a clock set back', () => {
    const s0 = game();
    const t = s0.time.lastSeen;
    const short = applyOffline(s0, t + RETURN.returnMinAwaySec * SEC - SEC).state;
    expect(short.returnReport).not.toBeNull();
    expect(adOffer(short, 'return', undefined, short.time.lastSeen, WATCHED)).toEqual({
      kind: 'locked',
      reason: 'locked',
    });
    const back = applyOffline(s0, t - DAY).state;
    expect(back.returnReport?.reason).toBe('clockBack');
    expect(adOffer(back, 'return', undefined, t, WATCHED)).toEqual({ kind: 'locked', reason: 'locked' });
    const enough = applyOffline(s0, t + RETURN.returnMinAwaySec * SEC).state;
    expect(adOffer(enough, 'return', undefined, enough.time.lastSeen, WATCHED).kind).toBe('ready');
  });
});

describe('an ad is not offered on what may be gone before it ends (`ADS.closingSec`)', () => {
  const closing = ADS.closingSec * SEC;
  /** `s` moved so that `end` is `left` ms after its last tick. */
  const before = (s: GameState, end: number, left: number): GameState => advance(s, end - left).state;
  const nextDay = (s: GameState): number => dayStart(questDay(s) + 1, s.settings.tzOffsetMin);

  it('a raid about to return: hurried up to the margin, then no offer; «Без реклами» (no show) still', () => {
    const { s } = ready();
    const back = slotRaid(s, 0).returnAt;
    const open = before(s, back, closing);
    expect(adOffer(open, 'raidHurry', 0, back - closing, WATCHED).kind).toBe('ready');
    const shut = before(s, back, closing - 1);
    expect(adOffer(shut, 'raidHurry', 0, back - closing + 1, WATCHED)).toEqual({ kind: 'locked', reason: 'locked' });
    expect(adOffer(shut, 'raidHurry', 0, back - closing + 1, NO_ADS).kind).toBe('ready');
  });

  it('the margin only hides the offer: a watched ad is paid while its raid is on the road, however long it ran', () => {
    const { s } = ready();
    const back = slotRaid(s, 0).returnAt;
    // Begun in time; tapped just past the margin (the button a tick old); a show past `showLimitSec`; no start given.
    const tooLong = back - SEC - (ADS.showLimitSec + 60) * SEC;
    for (const shownAt of [back - closing, back - closing + 50, tooLong, undefined]) {
      const action = { ...reward('raidHurry', 0), ...(shownAt === undefined ? {} : { shownAt }) };
      expect(of(run(s, action, back - SEC).events, 'RaidHurried'), String(shownAt)).toHaveLength(1);
    }
  });

  it('inside the margin a used-up day still says so', () => {
    const { s } = ready();
    const back = slotRaid(s, 0).returnAt;
    const shut = withAds(before(s, back, closing - 1), { total: ADS.dailyTotal, counts: {} }, ADS.dailyTotal);
    expect(adOffer(shut, 'raidHurry', 0, back - closing + 1, WATCHED).kind).toBe('capped');
  });

  it('the day’s places close before midnight, the weekly chest only before the week’s last one', () => {
    const { s, now } = ready();
    const end = nextDay(s);
    const late = before(s, end, closing - 1);
    const at = end - closing + 1;
    const i = rerollable(s, now);
    expect(adOffer(before(s, end, closing), 'calendarDouble', undefined, end - closing, WATCHED).kind).toBe('ready');
    expect(adOffer(late, 'calendarDouble', undefined, at, WATCHED).kind).toBe('locked');
    expect(adOffer(late, 'dailyReroll', i, at, WATCHED).kind).toBe('locked');
    expect(adOffer(late, 'calendarDouble', undefined, at, NO_ADS).kind).toBe('ready');
    // Not the week's last day yet: the chest stays offered through this midnight.
    const week = s.quests.weekly.week;
    expect(weekOfDay(questDay(s) + 1)).toBe(week);
    expect(adOffer(late, 'weeklyDouble', undefined, at, WATCHED).kind).toBe('ready');
    const monday = dayStart(weekStartDay(week + 1), s.settings.tzOffsetMin);
    expect(adOffer(before(s, monday, closing), 'weeklyDouble', undefined, monday - closing, WATCHED).kind).toBe(
      'ready',
    );
    expect(adOffer(before(s, monday, closing - 1), 'weeklyDouble', undefined, monday - closing + 1, WATCHED).kind).toBe(
      'locked',
    );
  });
});

describe('raids: «Швидше» and ×2 (SPEC §3.4, ADR 022)', () => {
  it('halves what is left of the way; the plan of notifications sees the new returnAt; the gate takes it', () => {
    const { s, now } = ready();
    const before = slotRaid(s, 0).returnAt;
    const r = run(s, reward('raidHurry', 0), now);
    const keep = 1 - ADS.placements.raidHurry.reward.cut;
    const want = now + Math.ceil((before - now) * keep);
    expect(slotRaid(r.state, 0)).toMatchObject({ returnAt: want, hurries: 1 });
    expect(of(r.events, 'RaidHurried')).toEqual([{ type: 'RaidHurried', slot: 0, returnAt: want, hurries: 1 }]);
    // Hurried right at the start, twice: the gate's window (startedAt < returnAt ≤ startedAt + dur) holds.
    let g = game();
    g = applyAny(g, { type: 'startRaid', slot: 0, tier: 'm5' }, g.time.lastSeen).state;
    g = run(g, reward('raidHurry', 0, 'noAds'), g.time.lastSeen, NO_ADS).state;
    g = run(g, reward('raidHurry', 0, 'noAds'), g.time.lastSeen, NO_ADS).state;
    const dur = raidTier('m5').durationSec * SEC;
    expect(slotRaid(g, 0).returnAt).toBe(g.time.lastSeen + Math.ceil(Math.ceil(dur * keep) * keep));
    // It comes back at the new time.
    const back = advance(g, slotRaid(g, 0).returnAt);
    expect(of(back.events, 'RaidReturned')).toHaveLength(1);
  });

  it('×2 of a raid that brought no ducats nor glory (a failure with none) is locked: nothing to double', () => {
    const { s, now } = ready();
    const roll = slotRaid(s, 1);
    const empty: RaidSlot = {
      kind: 'returned',
      raid: { ...roll, success: false, loot: { ducats: Big.ZERO, glory: Big.ZERO, pysanky: 0, relic: null } },
    };
    const slots = s.raids.slots.map((x, i) => (i === 1 ? empty : x));
    const nothing: GameState = { ...s, raids: { ...s.raids, slots } };
    expect(adOffer(nothing, 'raidDouble', 1, now, WATCHED)).toEqual({ kind: 'locked', reason: 'nothing' });
    expect(rejected(run(nothing, reward('raidDouble', 1), now).events)).toBe('nothing');
    // The plain claim still takes it.
    expect(of(applyAny(nothing, { type: 'claimRaid', slot: 1 }, now).events, 'RaidClaimed')).toHaveLength(1);
  });

  it('×2 doubles the ducats and glory rolled (pysanky and relic as rolled) and frees the slot', () => {
    const { s, now } = ready();
    const roll = slotRaid(s, 1);
    const r = run(s, reward('raidDouble', 1), now);
    const c = of(r.events, 'RaidClaimed')[0];
    expect(c?.granted.ducats.eq(roll.loot.ducats.mul(2))).toBe(true);
    expect(c?.granted.glory.eq(roll.loot.glory.mul(2))).toBe(true);
    expect(c?.granted.pysanky).toBe(roll.loot.pysanky);
    expect(c?.relic).toBe(roll.loot.relic);
    expect(r.state.raids.slots[1]).toEqual(IDLE);
  });
});

describe('calendar, weekly chest, reroll, gift', () => {
  it('calendar ×2 claims the day if needed and pays its step once more; pysanky through earnPysanky', () => {
    const { s, now } = ready();
    const step = s.daily.step;
    const r = run(s, reward('calendarDouble'), now);
    const pysanky = CALENDAR.pysanky[step] ?? 0;
    expect(of(r.events, 'CalendarClaimed')).toEqual([{ type: 'CalendarClaimed', step, pysanky }]);
    expect(of(r.events, 'CalendarDoubled')).toEqual([{ type: 'CalendarDoubled', step, pysanky }]);
    expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky + 2 * pysanky);
    expect(r.state.stats.pysankyEarned).toBe(s.stats.pysankyEarned + 2 * pysanky);
    expect(r.state.daily.doubledDay).toBe(r.state.daily.claimedDay);
    // Claimed first by «Забрати», then ×2: the same total.
    const claimed = applyAny(s, { type: 'claimCalendar' }, now).state;
    const after = run(claimed, reward('calendarDouble'), now);
    expect(after.state.currencies.pysanky).toBe(r.state.currencies.pysanky);
  });

  it('weekly ×2 opens the chest if needed and grants it once more', () => {
    const { s, now } = ready();
    const r = run(s, reward('weeklyDouble'), now);
    const opened = of(r.events, 'WeeklyChestOpened')[0];
    const doubled = of(r.events, 'WeeklyChestDoubled')[0];
    expect(doubled?.granted).toEqual(opened?.granted);
    expect(r.state.quests.weekly).toMatchObject({ chest: true, doubled: true });
    expect(WEEKLY.chest.length).toBeGreaterThan(0);
  });

  it('the ad reroll swaps by the same pick as the pysanky one, spending nothing', () => {
    const { s, now } = ready();
    const i = rerollable(s, now);
    const want = rerollPick(s);
    const r = run(s, reward('dailyReroll', i), now);
    expect(of(r.events, 'DailyRerolled')[0]?.to).toBe(want?.id);
    expect(r.state.currencies.pysanky).toBe(s.currencies.pysanky);
    expect(r.state.stats.pysankySpent).toBe(s.stats.pysankySpent);
    expect(r.state.quests.daily.rerolls).toEqual({ ad: 1, pysanky: 0 });
    expect(DAILY.count).toBe(3);
  });

  it('the gift pays its pysanky as earned', () => {
    const { s, now } = ready();
    const r = run(s, reward('gift'), now);
    const n = ADS.placements.gift.reward.pysanky;
    expect(of(r.events, 'GiftReceived')).toEqual([{ type: 'GiftReceived', pysanky: n }]);
    expect(r.state.stats.pysankyEarned - r.state.stats.pysankySpent).toBe(r.state.currencies.pysanky);
  });
});

describe('the fair day: a breakpoint of advance, outside steadyModifiers (ADR 022)', () => {
  it('starts for fairSec, stacks up to fairMaxSec, then is full', () => {
    const { s, now } = ready();
    const a = run(s, reward('fair'), now);
    expect(a.state.boosts.fairUntil).toBe(now + FAIR.fairSec * SEC);
    expect(of(a.events, 'FairStarted')).toEqual([{ type: 'FairStarted', until: now + FAIR.fairSec * SEC }]);
    const nearFull: GameState = { ...s, boosts: { fairUntil: now + FAIR.fairMaxSec * SEC - 10 * MIN, visitor: null } };
    const b = run(nearFull, reward('fair'), now);
    expect(b.state.boosts.fairUntil).toBe(now + FAIR.fairMaxSec * SEC);
    // Stacked to the top: its own reason, not the day's cap.
    expect(adOffer(b.state, 'fair', undefined, now + MIN, WATCHED)).toEqual({ kind: 'locked', reason: 'full' });
    expect(rejected(run(b.state, reward('fair', undefined, 'noAds'), now, NO_ADS).events)).toBe('full');
  });

  it('income ×incomeMult while it runs; ends exactly at fairUntil (FairEnded)', () => {
    const { s, now } = ready();
    const plain = advance(s, now + HOUR).state.currencies.ducats.sub(s.currencies.ducats);
    const fair = run(s, reward('fair'), now).state;
    const half = advance(fair, now + FAIR.fairSec * SEC).state;
    const halfPlain = advance(s, now + FAIR.fairSec * SEC).state.currencies.ducats.sub(s.currencies.ducats);
    expect(rel(half.currencies.ducats.sub(fair.currencies.ducats), halfPlain.mul(FAIR.incomeMult))).toBeLessThan(1e-9);
    const full = advance(fair, now + HOUR);
    const gain = full.state.currencies.ducats.sub(fair.currencies.ducats);
    expect(rel(gain, plain.add(halfPlain.mul(FAIR.incomeMult - 1)))).toBeLessThan(1e-9);
    expect(of(full.events, 'FairEnded')).toEqual([{ type: 'FairEnded', at: now + FAIR.fairSec * SEC }]);
    expect(collectModifiers(full.state, now + HOUR).incomeMult).toBe(collectModifiers(s, now + HOUR).incomeMult);
  });

  it('ticks = advance = applyOffline across fairUntil; the fair never extends the offline cap', () => {
    const { s, now } = ready();
    const fair = run(s, reward('fair'), now).state;
    const end = now + 2 * HOUR;
    let ticked = fair;
    for (let t = now + 2 * SEC; t <= end; t += 2 * SEC) ticked = tick(ticked, t).state;
    const once = advance(fair, end).state;
    expect(rel(ticked.currencies.ducats, once.currencies.ducats)).toBeLessThan(1e-9);
    const away = applyOffline(fair, end).state.returnReport;
    const gain = once.currencies.ducats.sub(fair.currencies.ducats);
    expect(away && rel(away.ducats, gain.mul(OFFLINE.mult))).toBeLessThan(1e-9);
    // A day away with the fair on: still the cap, and only the fair's own half hour doubled.
    const long = applyOffline(fair, now + DAY).state.returnReport;
    const capSec = collectModifiers(fair, now).offlineCapSec;
    expect(long?.countedSec).toBe(capSec);
    const capped = advance(fair, now + capSec * SEC).state.currencies.ducats.sub(fair.currencies.ducats);
    expect(long && rel(long.ducats, capped.mul(OFFLINE.mult))).toBeLessThan(1e-9);
  });

  it('rewards, raid loot and nets are not doubled (steadyModifiers has no fair)', () => {
    const { s, now } = ready();
    const fair = run(s, reward('fair'), now).state;
    expect(steadyModifiers(fair)).toEqual(steadyModifiers(s));
    expect(rewardRates(fair).income.eq(rewardRates(s).income)).toBe(true);
    expect(previewRaid(fair, 'h1').success.ducats.eq(previewRaid(s, 'h1').success.ducats)).toBe(true);
    const luh = moved(1);
    const luhFair: GameState = { ...luh, boosts: { fairUntil: luh.time.lastSeen + HOUR, visitor: null } };
    expect(netBaseDucats(luhFair, 'h1').eq(netBaseDucats(luh, 'h1'))).toBe(true);
    expect(collectModifiers(luhFair, luh.time.lastSeen).incomeMult).toBe(
      collectModifiers(luh, luh.time.lastSeen).incomeMult * FAIR.incomeMult,
    );
  });

  it('the sources window shows the fair as its own field; without × (1 + Σ) + the fair’s row = now (M6-15)', () => {
    const { s, now } = ready();
    const fair = run(s, reward('fair'), now).state;
    const b = modifierBreakdown(fair, 'incomeMult');
    expect(b.fair).toBe(FAIR.incomeMult);
    expect(modifierBreakdown(s, 'incomeMult').fair).toBe(1);
    expect(modifierBreakdown(fair, 'gloryMult').fair).toBe(1);
    expect(b.value).toBeCloseTo((b.base + b.sources.reduce((n, x) => n + x.share, 0)) * FAIR.incomeMult, 12);
    const amount = sourcesAmount(fair, 'incomeMult');
    if (amount.unit !== 'ducatsPerSec') throw new Error(amount.unit);
    expect(rel(amount.now, farmIncomeRate(fair, collectModifiers(fair, now)))).toBeLessThan(1e-12);
    const plain = sourcesAmount(s, 'incomeMult');
    if (plain.unit !== 'ducatsPerSec') throw new Error(plain.unit);
    // «Without these bonuses» is the steady number (M6-15): the fair has its own row, as large as the steady rate.
    expect(rel(amount.without, plain.without)).toBeLessThan(1e-12);
    const row = amount.temporary.find((x) => x.kind === 'fair');
    if (!row) throw new Error('no fair row');
    expect(row).toMatchObject({ percent: 100, until: fair.boosts.fairUntil, idle: false });
    expect(rel(row.gain, plain.now)).toBeLessThan(1e-9);
    expect(plain.temporary.some((x) => x.kind === 'fair')).toBe(false);
  });
});

describe('adRefs: what each placement is offered on (M8-07 review)', () => {
  const NOW = 1_780_315_800_000;

  it('raid placements: every raid slot; the reroll: every daily quest; the rest: no ref', () => {
    const s = createInitialState({ seed: 1, now: NOW });
    const slots = s.raids.slots.map((_, i) => i);
    expect(adRefs(s, 'raidHurry')).toEqual(slots);
    expect(adRefs(s, 'raidDouble')).toEqual(slots);
    expect(adRefs(s, 'dailyReroll')).toEqual(s.quests.daily.ids.map((_, i) => i));
    for (const p of ['return', 'fair', 'calendarDouble', 'weeklyDouble', 'gift'] as const)
      expect(adRefs(s, p)).toEqual([undefined]);
  });

  it('a ref adRefs gives is one adOffer reads (a ready reroll on a fresh game)', () => {
    const s = createInitialState({ seed: 1, now: NOW });
    expect(adRefs(s, 'dailyReroll').some((ref) => adOffer(s, 'dailyReroll', ref, NOW, WATCHED).kind === 'ready')).toBe(
      true,
    );
  });
});
