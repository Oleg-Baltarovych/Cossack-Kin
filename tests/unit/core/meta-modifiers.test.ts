// M6-07 (plan M6 §0, AC 2, 6, 8; ADR 026; SPEC §2.6, §3.9, §9.6): weather, the deal of the day and the holidays are
// temporary multipliers on top of the fold — `collectModifiers` only, never `steadyModifiers` — cut by `advance` at
// their boundaries, so 0.1 s ticks and one `applyOffline` agree; Koliada doubles only the pysanky of play.
import { describe, expect, it } from 'vitest';
import { ADS } from '../../../src/content/monetization.ts';
import { HOLIDAYS } from '../../../src/content/holidays.ts';
import { landOf } from '../../../src/content/lands.ts';
import { DEAL, TEMPORARY_MAX, WEATHER, WEATHER_IDS, type WeatherId } from '../../../src/content/meta-time.ts';
import { CALENDAR, DAILY, type DailyQuestId } from '../../../src/content/quests.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { advance } from '../../../src/core/advance.ts';
import type { Big } from '../../../src/core/big.ts';
import { modifierBreakdown, sourcesAmount } from '../../../src/core/sources-selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { affordApprox } from '../../../src/core/hint-selectors.ts';
import { buildingMultOf, collectModifiers, steadyModifiers } from '../../../src/core/modifiers.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { createRng } from '../../../src/core/rng.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { freshDaily } from '../../../src/core/systems/daily.ts';
import { poolNeeds, poolRoom } from '../../../src/core/systems/day-roll.ts';
import { dealAt, holidayAt, weatherAt, weatherChanges } from '../../../src/core/systems/meta-time.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';
import { rewardRates } from '../../../src/core/systems/reward.ts';
import { netBaseDucats } from '../../../src/core/systems/village-mechanics/nets.ts';
import type { RaidRoll, RaidSlot } from '../../../src/core/systems/raids.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { isWindLand, windBreakpoints, windLookAt } from '../../../src/core/systems/village-mechanics/wind.ts';
import { LAND1_BEAT_IDS, withOwnLevels } from './land1.ts';
import { bloomedLand2 } from './prestige-states.ts';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const SLOT = WEATHER.slotSec * SEC;
/** 2026-09-30 22:00 UTC: Pokrova (01.10, zone 0) and a new deal day begin two hours later. */
const EVE_OF_POKROVA = Date.UTC(2026, 8, 30, 22);
const POKROVA = Date.UTC(2026, 9, 1, 12);
const KUPALA_NIGHT = Date.UTC(2026, 5, 23, 23);
const KOLIADA = Date.UTC(2026, 11, 26, 12);
const ORDINARY = Date.UTC(2026, 10, 17, 12);
const EASTER_2026 = Date.UTC(2026, 3, 12, 12);
const IDLE: RaidSlot = { kind: 'idle' };
/** A holiday's glory multiplier from content (1 when it moves no glory). */
const gloryOf = (id: keyof typeof HOLIDAYS): number => {
  const e = HOLIDAYS[id].effect;
  return e.kind === 'gloryMult' ? e.mult : 1;
};

const relDiff = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));
const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const gate = (s: GameState): string => {
  const r = validateState(JSON.parse(JSON.stringify(s)));
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};

/** A land-1 game at `now`: every farm building levelled (the fair too: the deal is on), an army and some Sich. */
function midGame(seed: number, now: number, fair = 2): GameState {
  const s = createInitialState({ seed, now });
  return {
    ...s,
    story: { seen: [...STORY_BEAT_IDS] },
    army: { infantry: 12 },
    village: {
      ...withOwnLevels(s.village, {
        field: 40,
        garden: 35,
        apiary: 30,
        windmill: 27,
        potter: 20,
        smithy: 12,
        tavern: 8,
        fair,
      }),
      sichLevels: { ...s.village.sichLevels, walls: 6, kurins: 4, maidan: 3 },
    },
  };
}

/** The first slot start at or after `from` whose weather is `w` (within 10 days). */
function timeOf(seed: number, w: WeatherId, from = ORDINARY): number {
  for (let t = Math.ceil(from / SLOT) * SLOT; t < from + 10 * DAY; t += SLOT) if (weatherAt(seed, t) === w) return t;
  throw new Error(`no ${w} within 10 days`);
}

/** The building's multiplier the time adds over the steady one (the windmill's wind taken out). */
function overSteady(s: GameState, now: number, id: Parameters<typeof buildingMultOf>[1]): number {
  return buildingMultOf(collectModifiers(s, now), id) / buildingMultOf(steadyModifiers(s), id);
}

describe('weather in the economy (SPEC §2.6, Q3)', () => {
  const land = landOf('khortytsia');
  const food = land.buildings.filter((b) => b.kharchPerLevel !== undefined && b.id !== 'windmill').map((b) => b.id);

  it('rain lifts every food building, clear lifts the apiary, fog changes nothing — never a penalty', () => {
    const s = midGame(1, ORDINARY, 0);
    const rain = timeOf(1, 'rain');
    const clear = timeOf(1, 'clear');
    const fog = timeOf(1, 'fog');
    for (const id of food) expect(overSteady(s, rain, id), id).toBeCloseTo(WEATHER.effects.khortytsia.rain.mult, 12);
    expect(overSteady(s, rain, 'potter')).toBe(1);
    expect(overSteady(s, clear, 'apiary')).toBeCloseTo(WEATHER.effects.khortytsia.clear.mult, 12);
    for (const id of land.buildingIds.filter((x) => x !== 'apiary' && x !== 'windmill'))
      expect(overSteady(s, clear, id), id).toBe(1);
    for (const id of land.buildingIds.filter((x) => x !== 'windmill')) expect(overSteady(s, fog, id), id).toBe(1);
  });

  it('land 2 reads its own effects (the bort on a clear day)', () => {
    const s = bloomedLand2(1);
    const clear = timeOf(s.seed, 'clear');
    expect(overSteady(s, clear, 'bort')).toBeCloseTo(WEATHER.effects['velykyi-luh'].clear.mult, 12);
    expect(overSteady(s, clear, 'hayfield')).toBe(1);
  });
});

describe('the deal of the day (SPEC §2.6, Q7)', () => {
  it("lifts the day's building × DEAL.mult while the fair stands, nothing without it", () => {
    const fog = timeOf(2, 'fog');
    const s = midGame(2, fog);
    const deal = dealAt(s.seed, fog, s.settings.tzOffsetMin, 'khortytsia');
    expect(overSteady(s, fog, deal)).toBeCloseTo(DEAL.mult, 12);
    const bare = midGame(2, fog, 0);
    expect(overSteady(bare, fog, deal)).toBe(1);
  });

  it('ends at the local midnight of the player zone', () => {
    const s = { ...midGame(3, ORDINARY), settings: { ...midGame(3, ORDINARY).settings, tzOffsetMin: 120 } };
    const day = dayAt(ORDINARY, 120);
    const midnight = (day + 1) * DAY - 120 * MIN;
    const today = dealAt(s.seed, midnight - 1, 120, 'khortytsia');
    expect(dealAt(s.seed, midnight, 120, 'khortytsia')).toBe(dealAt(s.seed, midnight + 3 * HOUR, 120, 'khortytsia'));
    // The deal's share alone (the weather divided out) is on today's building until midnight.
    const dealPart = (t: number, id: typeof today): number => {
      const bare = midGame(3, t, 0);
      return overSteady(s, t, id) / overSteady({ ...bare, settings: s.settings }, t, id);
    };
    expect(dealPart(midnight - 1, today)).toBeCloseTo(DEAL.mult, 12);
  });
});

describe('holidays (SPEC §3.9, Q1)', () => {
  it('Pokrova doubles glory for the local day, Kupala night ×1.5, Koliada leaves glory alone', () => {
    const s = midGame(4, ORDINARY);
    const steady = steadyModifiers(s).gloryMult;
    expect(gloryOf('pokrova')).toBeGreaterThan(1);
    expect(gloryOf('kupala')).toBeGreaterThan(1);
    expect(collectModifiers(s, POKROVA).gloryMult / steady).toBeCloseTo(gloryOf('pokrova'), 12);
    expect(collectModifiers(s, KUPALA_NIGHT).gloryMult / steady).toBeCloseTo(gloryOf('kupala'), 12);
    expect(collectModifiers(s, KOLIADA).gloryMult).toBe(steady);
    expect(collectModifiers(s, ORDINARY).gloryMult).toBe(steady);
  });
});

describe('the sources window shows them (SPEC §9.6)', () => {
  it('weather and deal fields on a building = the multiplier the economy uses; holiday on glory', () => {
    const rain = timeOf(5, 'rain');
    const s = midGame(5, rain);
    const deal = dealAt(s.seed, rain, 0, 'khortytsia');
    const b = modifierBreakdown(s, { building: 'garden' });
    expect(b.weather).toBeCloseTo(WEATHER.effects.khortytsia.rain.mult, 12);
    expect(b.deal).toBe(deal === 'garden' ? DEAL.mult : 1);
    expect(b.value).toBe(buildingMultOf(collectModifiers(s, rain), 'garden'));
    const d = modifierBreakdown(s, { building: deal });
    expect(d.deal).toBe(DEAL.mult);
    expect(d.value).toBe(buildingMultOf(collectModifiers(s, rain), deal));
    expect(modifierBreakdown(s, 'incomeMult')).toMatchObject({ weather: 1, deal: 1, holiday: 1 });

    const p = { ...midGame(5, POKROVA), time: { lastSeen: POKROVA, maxSeen: POKROVA, created: POKROVA } };
    const g = modifierBreakdown(p, 'gloryMult');
    expect(g.holiday).toBe(gloryOf('pokrova'));
    expect(g.value).toBe(collectModifiers(p, POKROVA).gloryMult);
    // The holiday has its own row (M6-15): without × (1 + Σ) + its gain = now.
    const a = sourcesAmount(p, 'gloryMult');
    if (a.unit !== 'gloryPerSec') throw new Error('glory expected');
    const [row] = a.temporary;
    expect(a.temporary).toHaveLength(1);
    expect(row).toMatchObject({ kind: 'holiday', id: 'pokrova', percent: 100, until: Date.UTC(2026, 9, 2) });
    const steady = a.without.mul(1 + g.shownTotal / 100);
    expect(relDiff(steady.add(row?.gain ?? 0), a.now)).toBeLessThan(1e-9);
    expect(relDiff(row?.gain ?? steady.mul(0), steady)).toBeLessThan(1e-9);
  });
});

describe('steadyModifiers never sees them (ADR 026: nets and rewards stay as they were)', () => {
  it('rain or clear, Pokrova or not: the same steady fold, the same net ducats, the same minutes of income', () => {
    const s = bloomedLand2(6);
    const rain = timeOf(s.seed, 'rain');
    const clear = timeOf(s.seed, 'clear');
    const at = (t: number): GameState => ({ ...s, time: { ...s.time, lastSeen: t, maxSeen: t } });
    expect(buildingMultOf(collectModifiers(s, rain), 'hayfield')).not.toBe(
      buildingMultOf(collectModifiers(s, clear), 'hayfield'),
    );
    expect(steadyModifiers(at(rain))).toEqual(steadyModifiers(at(clear)));
    expect(steadyModifiers(at(POKROVA))).toEqual(steadyModifiers(at(ORDINARY)));
    expect(netBaseDucats(at(rain), 'h1').eq(netBaseDucats(at(clear), 'h1'))).toBe(true);
    const [r1, r2] = [rewardRates(at(rain)), rewardRates(at(clear))];
    expect(r1.income.eq(r2.income) && r1.glory.eq(r2.glory)).toBe(true);
  });
});

describe('breakpoints: offline stays analytic (AC 2)', () => {
  /** A seed whose 8 h from the eve of Pokrova hold ≥ 10 weather changes. */
  const seed = (() => {
    for (let x = 1; x < 200; x++)
      if (weatherChanges(x, EVE_OF_POKROVA, EVE_OF_POKROVA + 8 * HOUR).length >= 10) return x;
    throw new Error('no seed with 10 weather changes');
  })();

  /** M6-08: a visitor's buff running from the start, ending inside the window (one more cut of the rates). */
  const buffed = (id: 'hanchar' | 'kobzar'): GameState => {
    const s = midGame(seed, EVE_OF_POKROVA);
    const visitor = { id, until: EVE_OF_POKROVA + 25 * MIN, doubled: false };
    return { ...s, boosts: { ...s.boosts, visitor }, stats: { ...s.stats, visitorBuffs: 1 } };
  };

  it('8 h of 0.1 s ticks = one applyOffline over ≥ 10 weather changes, a deal day, the Pokrova boundary and a buff end', () => {
    const s = buffed('hanchar');
    const end = EVE_OF_POKROVA + 8 * HOUR;
    expect(holidayAt(EVE_OF_POKROVA, 0)).toBeNull();
    expect(holidayAt(end, 0)).toBe('pokrova');
    expect(dayAt(end, 0)).toBe(dayAt(EVE_OF_POKROVA, 0) + 1);
    const off = applyOffline(s, end).state;
    const report = off.returnReport;
    if (report === null) throw new Error('a return report expected');
    expect(report.countedSec).toBe(8 * 3600);
    const cap = collectModifiers(s, EVE_OF_POKROVA).gloryCapSec * SEC;
    let ticked = s;
    let gloryAtCap: Big | null = null;
    for (let t = EVE_OF_POKROVA + 100; t <= end; t += 100) {
      ticked = advance(ticked, t).state;
      if (t === EVE_OF_POKROVA + cap) gloryAtCap = ticked.currencies.glory;
    }
    if (gloryAtCap === null) throw new Error('the glory cap falls inside the window');
    const ducats = ticked.currencies.ducats.sub(s.currencies.ducats);
    expect(relDiff(report.ducats, ducats.mul(collectModifiers(s, EVE_OF_POKROVA).offlineMult))).toBeLessThan(1e-3);
    // The glory store fills in its first `gloryCapSec` (Pokrova begins inside it, at 2 h).
    expect(relDiff(report.glory, gloryAtCap.sub(s.currencies.glory))).toBeLessThan(1e-3);
    // The holiday really counted: more glory than the rate before it would give over the store's span.
    const before = gloryRate(s, collectModifiers(s, EVE_OF_POKROVA)).mul(cap / SEC);
    expect(report.glory.gt(before.mul(1.1))).toBe(true);
  });

  it('one advance = 288 000 ticks of income and glory across the same boundaries (and a glory buff end)', () => {
    const s = buffed('kobzar');
    const end = EVE_OF_POKROVA + 8 * HOUR;
    const once = advance(s, end).state;
    let ticked = s;
    for (let t = EVE_OF_POKROVA + 100; t <= end; t += 100) ticked = advance(ticked, t).state;
    expect(relDiff(ticked.currencies.ducats, once.currencies.ducats)).toBeLessThan(1e-3);
    expect(relDiff(ticked.currencies.glory, once.currencies.glory)).toBeLessThan(1e-3);
  });

  it('WeatherChanged { at, from, to } at every weather change, in time order', () => {
    const s = midGame(seed, EVE_OF_POKROVA);
    const end = EVE_OF_POKROVA + 8 * HOUR;
    const changes = of(advance(s, end).events, 'WeatherChanged');
    expect(changes.map((e) => e.at)).toEqual(weatherChanges(seed, EVE_OF_POKROVA, end));
    for (const e of changes) {
      expect(e.from).toBe(weatherAt(seed, e.at - 1));
      expect(e.to).toBe(weatherAt(seed, e.at));
      expect(e.from).not.toBe(e.to);
    }
  });

  it('a clock set back changes nothing; forward again counts the holiday once', () => {
    const s = midGame(seed, POKROVA);
    const later = advance(s, POKROVA + HOUR).state;
    const back = applyOffline(later, POKROVA - 3 * HOUR);
    expect(back.state.currencies).toEqual(later.currencies);
    expect(back.state.time).toEqual(later.time);
    const ticked = advance(back.state, POKROVA - 2 * HOUR);
    expect(ticked.state.currencies).toEqual(later.currencies);
    const fwd = advance(back.state, POKROVA + 2 * HOUR).state;
    const straight = advance(s, POKROVA + 2 * HOUR).state;
    expect(relDiff(fwd.currencies.glory, straight.currencies.glory)).toBeLessThan(1e-9);
    expect(relDiff(fwd.currencies.ducats, straight.currencies.ducats)).toBeLessThan(1e-9);
  });
});

describe('breakpoints at the local edges of the player zone (review M6-07)', () => {
  /** Each side of the edge (short: the wind must hold still over it). */
  const SPAN = 15 * MIN;
  /** A land-1 game in zone `tz` at `from`: a seed whose deal moves at the local midnight `edge`, the weather and wind steady. */
  function zoned(tz: number, from: number, edge: number): GameState {
    for (let seed = 1; seed < 2000; seed++) {
      if (dealAt(seed, edge - 1, tz, 'khortytsia') === dealAt(seed, edge, tz, 'khortytsia')) continue;
      // No weather or wind change in the span: their cuts would hide a missing local edge.
      if (weatherChanges(seed, from, edge + SPAN).length + windBreakpoints(seed, from, edge + SPAN).length > 0)
        continue;
      const s = midGame(seed, from);
      return { ...s, settings: { ...s.settings, tzOffsetMin: tz } };
    }
    throw new Error('no seed whose deal moves at the edge');
  }

  /** One `advance` from `s` to `to`, and 0.1 s ticks over the same span. */
  function onceAndTicked(s: GameState, to: number): { once: GameState; ticked: GameState } {
    const once = advance(s, to).state;
    let ticked = s;
    for (let t = s.time.lastSeen + 100; t <= to; t += 100) ticked = advance(ticked, t).state;
    return { once, ticked };
  }

  function expectSame({ once, ticked }: { once: GameState; ticked: GameState }): void {
    expect(relDiff(ticked.currencies.ducats, once.currencies.ducats)).toBeLessThan(1e-3);
    expect(relDiff(ticked.currencies.glory, once.currencies.glory)).toBeLessThan(1e-3);
    expect(ticked.daily).toEqual(once.daily);
  }

  it('UTC+2 across the end of Koliada (07.01 00:00 local = 06.01 22:00 UTC): ticks = one advance', () => {
    const edge = Date.UTC(2027, 0, 6, 22);
    const s = zoned(120, edge - SPAN, edge);
    expect(holidayAt(edge - 1, 120)).toBe('koliada');
    expect(holidayAt(edge, 120)).toBeNull();
    expectSame(onceAndTicked(s, edge + SPAN));
  });

  it('UTC−5 across the start of Pokrova (01.10 00:00 local = 01.10 05:00 UTC): ticks = one advance', () => {
    const edge = Date.UTC(2026, 9, 1, 5);
    const s = zoned(-300, edge - SPAN, edge);
    expect(holidayAt(edge - 1, -300)).toBeNull();
    expect(holidayAt(edge, -300)).toBe('pokrova');
    expectSame(onceAndTicked(s, edge + SPAN));
  });

  it('UTC+3 across the end of Easter week (19.04.2026 00:00 local = 18.04 21:00 UTC): ticks = one advance', () => {
    const edge = Date.UTC(2026, 3, 18, 21);
    const s = zoned(180, edge - SPAN, edge);
    expect(holidayAt(edge - 1, 180)).toBe('easter');
    expect(holidayAt(edge, 180)).toBeNull();
    expectSame(onceAndTicked(s, edge + SPAN));
  });
});

describe('the largest stack of temporary multipliers (review M6-04 b)', () => {
  it('over 20 days × 3 seeds × both lands: no building past TEMPORARY_MAX.building, income past .income, glory past .glory', () => {
    // Every effect and the bounds from content: the largest product the content allows is within the bound.
    for (const land of ['khortytsia', 'velykyi-luh'] as const) {
      const effects: Readonly<Partial<Record<WeatherId, { readonly mult: number }>>> = WEATHER.effects[land];
      const weather = Math.max(1, ...WEATHER_IDS.map((w) => effects[w]?.mult ?? 1));
      expect(weather * DEAL.mult).toBeLessThanOrEqual(TEMPORARY_MAX.building + 1e-12);
    }
    const glory = Math.max(...Object.values(HOLIDAYS).map((h) => (h.effect.kind === 'gloryMult' ? h.effect.mult : 1)));
    expect(glory).toBeLessThanOrEqual(TEMPORARY_MAX.glory);
    const pysanky = Math.max(
      ...Object.values(HOLIDAYS).map((h) => (h.effect.kind === 'pysankyMult' ? h.effect.mult : 1)),
    );
    expect(pysanky).toBeLessThanOrEqual(TEMPORARY_MAX.pysanky);
    // And what the engine really folds, sampled each 30 min (a holiday-rich stretch: Pokrova 2026).
    for (const s of [midGame(1, ORDINARY), midGame(2, ORDINARY), bloomedLand2(3)]) {
      const steady = steadyModifiers(s);
      const fair = { ...s, boosts: { ...s.boosts, fairUntil: Infinity } };
      for (let t = Date.UTC(2026, 8, 25); t < Date.UTC(2026, 9, 15); t += SLOT) {
        const m = collectModifiers(fair, t);
        for (const id of landOf(s.village.id).buildingIds) {
          // The wind of the moment on the windmill is no M6 multiplier: taken out.
          const land = landOf(s.village.id);
          const wind = isWindLand(land) && id === land.mechanic.building ? windLookAt(s.seed, t, land).windmillMult : 1;
          expect(buildingMultOf(m, id) / buildingMultOf(steady, id) / wind).toBeLessThanOrEqual(
            TEMPORARY_MAX.building + 1e-12,
          );
        }
        expect(m.incomeMult / steady.incomeMult).toBeLessThanOrEqual(TEMPORARY_MAX.income + 1e-12);
        expect(m.gloryMult / steady.gloryMult).toBeLessThanOrEqual(TEMPORARY_MAX.glory + 1e-12);
      }
    }
  });
});

describe('Koliada ×2 — only the pysanky of play (Q1, review M6-04 a)', () => {
  /** A land-1 game at `at` with a returned raid that brings pysanky. */
  function raidBack(at: number): { s: GameState; raid: RaidRoll } {
    for (let rngSeed = 1; rngSeed < 400; rngSeed++) {
      const base = createInitialState({ seed: 5, now: at });
      const s0: GameState = {
        ...base,
        rng: createRng(rngSeed),
        story: { seen: [...LAND1_BEAT_IDS] },
        village: withOwnLevels(base.village, { field: 30, garden: 12, windmill: 8 }),
        army: { infantry: 2000 },
        stats: { ...base.stats, hires: 2000 },
        raids: { slots: [IDLE, IDLE, IDLE], rumorDay: -1, pity: 0 },
      };
      const sent = applyAny(s0, { type: 'startRaid', slot: 0, tier: 'h8' }, at).state;
      const x = sent.raids.slots[0];
      if (x?.kind !== 'running' || !x.raid.success || x.raid.loot.pysanky === 0) continue;
      return { s: advance(sent, x.raid.returnAt).state, raid: x.raid };
    }
    throw new Error('no raid with pysanky');
  }

  it('a raid claimed in Koliada grants twice its pysanky (the chest shows it); outside — as rolled; the gate accepts', () => {
    for (const [at, mult] of [
      [KOLIADA - 10 * HOUR, 2],
      [ORDINARY, 1],
    ] as const) {
      const { s, raid } = raidBack(at);
      expect(holidayAt(s.time.lastSeen, 0) === 'koliada').toBe(mult === 2);
      const r = applyAny(s, { type: 'claimRaid', slot: 0 }, s.time.lastSeen);
      expect(r.state.currencies.pysanky - s.currencies.pysanky).toBe(raid.loot.pysanky * mult);
      expect(r.state.stats.pysankyEarned - s.stats.pysankyEarned).toBe(raid.loot.pysanky * mult);
      expect(of(r.events, 'RaidClaimed')[0]?.granted.pysanky).toBe(raid.loot.pysanky * mult);
      expect(gate(r.state)).toBe('ok');
    }
  });

  it('the calendar and «Дарунок» pay as written in Koliada', () => {
    const s0 = createInitialState({ seed: 1, now: KOLIADA - DAY });
    const s = advance(s0, KOLIADA).state;
    expect(holidayAt(KOLIADA, 0)).toBe('koliada');
    const cal = applyAny(s, { type: 'claimCalendar' }, KOLIADA);
    expect(cal.state.currencies.pysanky - s.currencies.pysanky).toBe(CALENDAR.pysanky[0]);
    const gift = applyAny(s, { type: 'adReward', placement: 'gift', proof: 'rewarded' }, KOLIADA, { noAds: false });
    expect(gift.state.currencies.pysanky - s.currencies.pysanky).toBe(ADS.placements.gift.reward.pysanky);
    expect(gate(gift.state)).toBe('ok');
  });
});

describe('«≈» on the time of a row the weather or the deal moves (AC 6)', () => {
  it('land 2: a standing food building or a standing fish market makes the ducats time an estimate', () => {
    const s = bloomedLand2(7);
    const only = (levels: Record<string, number>): GameState => {
      const zero = Object.fromEntries(landOf('velykyi-luh').buildingIds.map((id) => [id, 0]));
      return { ...s, village: withOwnLevels(s.village, { ...zero, ...levels }) };
    };
    expect(affordApprox(only({ reeds: 10, ferry: 5 }), 'ducats')).toBe(false);
    expect(affordApprox(only({ reeds: 10, hayfield: 1 }), 'ducats')).toBe(true);
    expect(affordApprox(only({ reeds: 10, fishmarket: 1 }), 'ducats')).toBe(true);
    expect(affordApprox(only({ hayfield: 1 }), 'glory')).toBe(false);
  });
});

describe('Easter: 3 rows of the daily pool (Q1, review M6-04 c)', () => {
  const easterIds = DAILY.pool.filter((q) => q.requires === 'easter').map((q) => q.id);

  it('the pool holds 3 Easter rows, needed only in Easter week', () => {
    expect(easterIds).toHaveLength(3);
    const at = (t: number): GameState => createInitialState({ seed: 1, now: t });
    expect(poolNeeds(at(EASTER_2026))).toContain('easter');
    expect(poolNeeds(at(EASTER_2026 + 6 * DAY))).toContain('easter');
    expect(poolNeeds(at(EASTER_2026 + 7 * DAY))).not.toContain('easter');
    expect(poolNeeds(at(ORDINARY))).not.toContain('easter');
  });

  it('an Easter day may pick them; any other day never does (the pick of a day outside Easter does not move)', () => {
    const picked = new Set<DailyQuestId>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = createInitialState({ seed, now: EASTER_2026 });
      for (const id of freshDaily(seed, s.stats, dayAt(EASTER_2026, 0), poolNeeds(s), poolRoom(s)).ids) picked.add(id);
      const o = createInitialState({ seed, now: ORDINARY });
      const ids = freshDaily(seed, o.stats, dayAt(ORDINARY, 0), poolNeeds(o), poolRoom(o)).ids;
      for (const id of ids) expect(easterIds).not.toContain(id);
    }
    expect(easterIds.some((id) => picked.has(id))).toBe(true);
  });
});
