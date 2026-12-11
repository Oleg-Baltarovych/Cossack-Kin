// The HUD's explanation windows and the sheet's tab marks (plan M4.5 UI-09; SPEC §3.0, §6.1 «Оболонка M4.5», §6.7):
// «Харч» = produced − eaten and the hire limit, «Оборона» → % of the farm income; the returned raid's dot on «Січ» lit
// even while the sheet is open on another tab; «Культура» locked (but chosen) until a culture branch opens.
import { describe, expect, it } from 'vitest';
import { CULTURE_BRANCHES } from '../../../src/content/culture.ts';
import { DEFENCE, FOOD } from '../../../src/content/economy.ts';
import { PERCENT_STEP } from '../../../src/content/effects.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { Big } from '../../../src/core/big.ts';
import { kharchView } from '../../../src/core/hud-selectors.ts';
import { tabMarks } from '../../../src/core/tab-selectors.ts';
import { effectPercent } from '../../../src/core/percent.ts';
import { defenceView, hudView } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import type { RaidSlot } from '../../../src/core/systems/raids.ts';
import { withOwnLevels } from './land1.ts';

const T0 = 1_763_400_000_000;
const IDLE: RaidSlot = { kind: 'idle' };

function makeState(
  over: {
    levels?: Partial<GameState['village']['levels']>;
    sich?: Partial<GameState['village']['sichLevels']>;
    infantry?: number;
    slots?: readonly RaidSlot[];
  } = {},
): GameState {
  const s = createInitialState({ seed: 7, now: T0 });
  return {
    ...s,
    village: {
      ...withOwnLevels(s.village, { ...over.levels }),
      sichLevels: { ...s.village.sichLevels, ...over.sich },
    },
    army: { infantry: over.infantry ?? 0 },
    raids: { ...s.raids, slots: over.slots ?? [IDLE, IDLE, IDLE] },
  };
}

const food = KHORTYTSIA.buildings.filter((b) => b.kharchPerLevel !== undefined);
const kurins = SICH_BUILDINGS.find((b) => b.id === 'kurins');
const placesPerKurin = kurins?.effects.cossacksPerLevel ?? 0;
/** A field level that yields exactly `places` Cossack places of food (field gives kharchPerLevel per level). */
const field = food.find((b) => b.id === 'field');
const fieldKharch = field?.kharchPerLevel ?? 0;

describe('kharchView — «Харч» explained (UI-09, SPEC §3.0: kharch only sets the Cossack limit)', () => {
  it('a new game: nothing produced, no places, nothing to hire; the food buildings are the content ones', () => {
    const v = kharchView(makeState());
    expect([v.produced, v.cossacks, v.hireLimit, v.foodPlaces, v.kurinPlaces, v.freePlaces]).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
    expect(v.perCossack).toBe(FOOD.kharchPerCossack);
    expect(v.toNextPlace).toBe(FOOD.kharchPerCossack);
    expect(v.foodBuildings).toEqual(food.map((b) => b.id));
    // One array per land: the window's view compares field by field and stays equal across ticks.
    expect(kharchView(makeState({ infantry: 3 })).foodBuildings).toBe(v.foodBuildings);
  });

  it('produced = Σ level × kharch per level → food places; free places = the limit − the Cossacks', () => {
    expect(fieldKharch).toBeGreaterThan(0);
    const levels = Object.fromEntries(food.map((b, i) => [b.id, 3 + i]));
    const produced = food.reduce((sum, b, i) => sum + (3 + i) * (b.kharchPerLevel ?? 0), 0);
    const places = Math.floor(produced / FOOD.kharchPerCossack);
    expect(places).toBeGreaterThan(2);
    const v = kharchView(makeState({ levels, infantry: 2 }));
    expect(v.produced).toBe(produced);
    expect(v.cossacks).toBe(2);
    expect(v.foodPlaces).toBe(places);
    expect(v.freePlaces).toBe(places - 2);
    expect(v.toNextPlace).toBe(FOOD.kharchPerCossack - (produced % FOOD.kharchPerCossack));
  });

  it('kharch exactly at a place boundary: the next place needs a whole share', () => {
    const levels = { field: FOOD.kharchPerCossack } as const;
    const v = kharchView(makeState({ levels }));
    expect(v.produced % FOOD.kharchPerCossack).toBe(0);
    expect(v.produced).toBeGreaterThan(0);
    expect(v.toNextPlace).toBe(FOOD.kharchPerCossack);
  });

  it('the hire limit is the HUD’s: food places plus the kurins’ places', () => {
    expect(placesPerKurin).toBeGreaterThan(0);
    const s = makeState({ levels: { field: 40 }, sich: { kurins: 3 } });
    const v = kharchView(s);
    expect(v.kurinPlaces).toBe(3 * placesPerKurin);
    expect(v.foodPlaces).toBe(Math.floor((40 * fieldKharch) / FOOD.kharchPerCossack));
    expect(v.hireLimit).toBe(v.foodPlaces + v.kurinPlaces);
    expect(v.hireLimit).toBe(hudView(s).maxCossacks);
  });

  it('every place taken: no free place; a crafted army past the limit never reads below 0', () => {
    const s = makeState({ levels: { field: 40 }, sich: { kurins: 2 } });
    const limit = kharchView(s).hireLimit;
    expect(kharchView(makeState({ levels: { field: 40 }, sich: { kurins: 2 }, infantry: limit })).freePlaces).toBe(0);
    expect(kharchView(makeState({ levels: { field: 40 }, sich: { kurins: 2 }, infantry: limit + 5 })).freePlaces).toBe(
      0,
    );
  });

  // M5-21 #2: the army is a carry of the move (SPEC §3.6), the limit is the new land's — «40/0» is honest; the chip
  // marks it and the window says why, from this one flag.
  it('over the limit only while the Cossacks outnumber the places (an army carried into a land with no kharch)', () => {
    const s = makeState({ levels: { field: 40 }, sich: { kurins: 2 } });
    const limit = kharchView(s).hireLimit;
    const at = makeState({ levels: { field: 40 }, sich: { kurins: 2 }, infantry: limit });
    const over = makeState({ levels: { field: 40 }, sich: { kurins: 2 }, infantry: limit + 1 });
    expect(kharchView(at).overLimit).toBe(false);
    expect(kharchView(over).overLimit).toBe(true);
    expect(kharchView(makeState()).overLimit).toBe(false);
    const carried = makeState({ infantry: 40 });
    expect(kharchView(carried).hireLimit).toBe(0);
    expect(kharchView(carried).overLimit).toBe(true);
    // `missing`: the kharch the whole army still needs (its food places past the kurins' — 0 within the limit).
    expect(kharchView(carried).missing).toBe(40 * FOOD.kharchPerCossack);
    expect(kharchView(at).missing).toBe(0);
    const o = kharchView(over);
    expect(o.missing).toBe((o.cossacks - o.kurinPlaces) * FOOD.kharchPerCossack - o.produced);
    expect(o.missing).toBeGreaterThan(0);
    expect(o.missing).toBeLessThanOrEqual(FOOD.kharchPerCossack);
    // The HUD chip reads the same flag from its own view.
    expect([hudView(at).overLimit, hudView(over).overLimit, hudView(carried).overLimit]).toEqual([false, true, true]);
  });
});

describe('defenceView — «Оборона» explained (UI-09)', () => {
  it('no Sich: no points, no bonus; the per-point share is the content’s', () => {
    const v = defenceView(makeState());
    expect(v.points).toBe(0);
    expect(v.incomePct).toBe(0);
    expect(v.perPointPct).toBe(effectPercent(DEFENCE.incomePerPoint));
  });

  it('points = Σ level × defence per level of the open Sich buildings → % of the farm income; the HUD reads it', () => {
    const walls = SICH_BUILDINGS.find((b) => b.id === 'walls');
    const maidan = SICH_BUILDINGS.find((b) => b.id === 'maidan');
    if (!walls || !maidan) throw new Error('content: no walls/maidan');
    const s = makeState({ sich: { walls: 4, maidan: 3 } });
    const v = defenceView(s);
    const points = 4 * walls.effects.defencePerLevel + 3 * maidan.effects.defencePerLevel;
    expect(v.points).toBe(points);
    expect(v.incomePct).toBe(effectPercent(points * DEFENCE.incomePerPoint));
    // One formula: the HUD chip shows the window's total.
    expect(hudView(s).defencePct).toBe(v.incomePct);
  });

  it('per point × points = the total: the per-point share is a whole number of shown steps (no floor drift)', () => {
    const steps = (DEFENCE.incomePerPoint * 100) / PERCENT_STEP;
    expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
    for (const walls of [1, 3, 7, 19, 40]) {
      const v = defenceView(makeState({ sich: { walls } }));
      expect(v.incomePct).toBeCloseTo(v.points * v.perPointPct, 9);
    }
  });

  it('a locked Sich building gives no points', () => {
    const church = SICH_BUILDINGS.find((b) => b.id === 'church');
    expect(church?.unlock.kind).not.toBe('start');
    expect(defenceView(makeState({ sich: { church: 5 } })).points).toBe(0);
  });
});

describe('tabMarks — the red dots and the culture lock (SPEC §6.7, decision 2026-11-28; Q15)', () => {
  const returned: RaidSlot = {
    kind: 'returned',
    raid: {
      region: 'porohy',
      tier: 'm5',
      startedAt: T0 - 600_000,
      returnAt: T0 - 300_000,
      success: true,
      rumor: false,
      hurries: 0,
      loot: { ducats: Big.from(10), glory: Big.from(1), pysanky: 0, relic: null },
    },
  };
  const back = makeState({ infantry: 5, slots: [returned, IDLE, IDLE] });

  it('a returned raid lights «Січ» with the sheet down and with the sheet open on «Хутір»', () => {
    expect(RAIDS.slots).toBeGreaterThan(0);
    expect(tabMarks(back, true).sich).toBe(true);
    expect(tabMarks(back, false).sich).toBe(true);
  });

  it('no raid back: no dot on «Січ» either way', () => {
    expect(tabMarks(makeState(), true).sich).toBe(false);
    expect(tabMarks(makeState(), false).sich).toBe(false);
  });

  it('the other dots stay as they were: only while the sheet is down', () => {
    // A tavern at level 1 opens «Музика»; with the glory its root costs, «Культура» has something new.
    const open = makeState({ levels: { tavern: 1 } });
    const rich: GameState = { ...open, currencies: { ...open.currencies, glory: Big.from(1e9) } };
    expect(tabMarks(rich, true).culture).toBe(true);
    expect(tabMarks(rich, false).culture).toBe(false);
  });

  it('«Ще»: a quest to claim lights it only while the sheet is down', () => {
    const fresh = makeState();
    // The chain's first step done (its target level reached) — read from the strip's own rule, not a hand number.
    const done = Array.from({ length: 50 }, (_, n) => makeState({ levels: { field: n + 1 } })).find(
      (x) => tabMarks(x, true).more,
    );
    expect(tabMarks(fresh, true).more).toBe(false);
    expect(done).toBeDefined();
    if (!done) return;
    expect(tabMarks(done, true).more).toBe(true);
    expect(tabMarks(done, false).more).toBe(false);
  });

  it('«Культура» shows the first branch’s condition until a branch opens, then no lock', () => {
    const first = CULTURE_BRANCHES[0];
    if (!first) throw new Error('content: no branch');
    expect(tabMarks(makeState(), true).cultureLock).toBe(first.id);
    expect(tabMarks(makeState({ levels: { tavern: 1 } }), true).cultureLock).toBeNull();
  });
});
