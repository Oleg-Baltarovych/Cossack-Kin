// The HUD's «Харч» explanation (plan M4.5 UI-09; SPEC §3.0, §6.1 «Оболонка M4.5», §6.7).
// «Харч» is a derived number (never stored): its window says what makes it and the hire limit it sets, with the same
// functions the economy uses. Read only by the window's lazy chunk («Оборона»'s view is `defenceView` in selectors.ts —
// the HUD chip reads it too; the tab marks live in tab-selectors.ts).
import { FOOD } from '../content/economy.ts';
import { landOf, type BuildingId, type LandDef } from '../content/lands.ts';
import { kharch, maxCossacks } from './modifiers.ts';
import type { GameState } from './state.ts';

export interface KharchView {
  /** Σ level × kharch per level over the food buildings (= the HUD's «Харч»). */
  readonly produced: number;
  /** Kharch per Cossack place (SPEC §3.0: kharch only sets the limit — nothing is eaten from a stock). */
  readonly perCossack: number;
  readonly cossacks: number;
  /** Places the food gives: floor(produced / perCossack). */
  readonly foodPlaces: number;
  /** Places the kurins add over the food. */
  readonly kurinPlaces: number;
  /** The hire limit = the HUD's max: food places + kurin places. */
  readonly hireLimit: number;
  /** Cossacks the hire can still take (0 when every place is taken). */
  readonly freePlaces: number;
  /** More Cossacks than places: an army carried into a new land (SPEC §3.6) — the hire waits for the kharch (M5-21). */
  readonly overLimit: boolean;
  /** Kharch still missing for a place for every Cossack (their food places past the kurins'); 0 within the limit. */
  readonly missing: number;
  /** Kharch still missing for one more food place (1…perCossack). */
  readonly toNextPlace: number;
  /** The buildings that give kharch, in content order. */
  readonly foodBuildings: readonly BuildingId[];
}

/** Per land, one array (a view compared field by field stays equal across ticks). */
const FOOD_IDS = new WeakMap<LandDef, readonly BuildingId[]>();

function foodBuildings(village: LandDef): readonly BuildingId[] {
  let ids = FOOD_IDS.get(village);
  if (!ids) {
    ids = village.buildings.filter((b) => b.kharchPerLevel !== undefined).map((b) => b.id);
    FOOD_IDS.set(village, ids);
  }
  return ids;
}

/** «Харч» explained (UI-09): produced → food places, plus the kurins' places = the hire limit. */
export function kharchView(state: GameState): KharchView {
  const produced = kharch(state);
  const per = FOOD.kharchPerCossack;
  const foodPlaces = Math.floor(produced / per);
  const hireLimit = maxCossacks(state);
  const cossacks = state.army.infantry;
  return {
    produced,
    perCossack: per,
    cossacks,
    foodPlaces,
    kurinPlaces: hireLimit - foodPlaces,
    hireLimit,
    freePlaces: Math.max(0, hireLimit - cossacks),
    overLimit: cossacks > hireLimit,
    missing: Math.max(0, (cossacks - (hireLimit - foodPlaces)) * per - produced),
    toNextPlace: per - (produced % per),
    foodBuildings: foodBuildings(landOf(state.village.id)),
  };
}
