// The HUD's explanation windows (plan M4.5 UI-09; SPEC §3.0, §6.1 «Оболонка M4.5», §6.7).
// «Харч» and «Оборона» are derived numbers (never stored): their windows say what makes them and what they do, with
// the same functions the economy uses. Read only by the windows' lazy chunk (the tab marks live in tab-selectors.ts).
import { DEFENCE, FOOD } from '../content/economy.ts';
import type { FarmBuildingId, Village } from '../content/villages/khortytsia.ts';
import { defence, kharch, maxCossacks, villageOf } from './modifiers.ts';
import { effectPercent } from './percent.ts';
import type { GameState } from './state.ts';

export interface KharchView {
  /** Σ level × kharch per level over the food buildings (= the HUD's «Харч»). */
  readonly produced: number;
  /** What the Cossacks on the farm's food eat: those past the food places live in the kurins. */
  readonly eaten: number;
  /** produced − eaten, never below 0. */
  readonly free: number;
  readonly perCossack: number;
  readonly cossacks: number;
  /** Cossacks on the farm's food (the first `foodPlaces`); the rest live in the kurins. */
  readonly fed: number;
  /** Places the food feeds: floor(produced / perCossack). */
  readonly foodPlaces: number;
  /** Places the kurins add over the food. */
  readonly kurinPlaces: number;
  /** The hire limit = the HUD's max: food places + kurin places. */
  readonly hireLimit: number;
  /** Kharch still missing for the next food place (1…perCossack). */
  readonly toNextPlace: number;
  /** The buildings that give kharch, in content order. */
  readonly foodBuildings: readonly FarmBuildingId[];
}

/** Per land, one array (a view compared field by field stays equal across ticks). */
const FOOD_IDS = new WeakMap<Village, readonly FarmBuildingId[]>();

function foodBuildings(village: Village): readonly FarmBuildingId[] {
  let ids = FOOD_IDS.get(village);
  if (!ids) {
    ids = village.buildings.filter((b) => b.kharchPerLevel !== undefined).map((b) => b.id);
    FOOD_IDS.set(village, ids);
  }
  return ids;
}

/** «Харч» explained (UI-09): produced − eaten, and the hire limit it makes with the kurins. */
export function kharchView(state: GameState): KharchView {
  const produced = kharch(state);
  const per = FOOD.kharchPerCossack;
  const foodPlaces = Math.floor(produced / per);
  const hireLimit = maxCossacks(state);
  const cossacks = state.army.infantry;
  const fed = Math.min(cossacks, foodPlaces);
  const eaten = fed * per;
  return {
    produced,
    eaten,
    fed,
    free: produced - eaten,
    perCossack: per,
    cossacks,
    foodPlaces,
    kurinPlaces: hireLimit - foodPlaces,
    hireLimit,
    toNextPlace: per - (produced % per),
    foodBuildings: foodBuildings(villageOf(state)),
  };
}

export interface DefenceView {
  /** «Оборона» points of the open Sich buildings. */
  readonly points: number;
  /** The farm income one point adds, in percent. */
  readonly perPointPct: number;
  /** The farm income all points add, in percent (the HUD's «Оборона»). */
  readonly incomePct: number;
}

/** «Оборона» explained (UI-09): Sich points → a share of the farm income. */
export function defenceView(state: GameState): DefenceView {
  const points = defence(state);
  return {
    points,
    perPointPct: effectPercent(DEFENCE.incomePerPoint),
    incomePct: effectPercent(points * DEFENCE.incomePerPoint),
  };
}
