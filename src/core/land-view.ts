// The view of a land of the kin (plan M5-19, SPEC §3.6 «Перегляд землі», Q8): «Подивитися» shows the world of a land
// left behind as it stood at its Bloom — the levels `completedVillages` recorded on the move. A pure view for render
// only: the state it returns is never dispatched to, never saved, and the game's own state is left as it is. Lazy: only
// the view's chunk imports it (never a start module).
import { landOf, type VillageId } from '../content/lands.ts';
import { SICH_BUILDING_IDS } from '../content/sich.ts';
import { withLevel } from './levels.ts';
import { freshVillage, type GameState } from './state.ts';

/** What the view of a land lays over the game: everything but the clock and the rest the game carries. */
export type LandPart = Pick<GameState, 'village' | 'completedVillages' | 'raids' | 'returnReport'>;

/**
 * The land part of the view of `land` (M5-19 review: built once per view, laid over each new state by a spread): that
 * land's village at its recorded levels (its mechanic at rest — no net in the water, no storm counted), only the lands
 * before it, no squad on its road (the kin's squads ride from the land it lives in now) and no report waiting. Null for
 * a land not left behind (the current one included).
 */
export function landPart(state: GameState, land: VillageId): LandPart | null {
  const index = state.completedVillages.findIndex((c) => c.id === land);
  if (index < 0) return null;
  const done = state.completedVillages[index];
  if (!done) return null;
  // The record's order is the land's `buildingIds` (prestige.ts `appendLand`).
  let village = freshVillage(land);
  landOf(land).buildingIds.forEach((id, i) => {
    village = withLevel(village, id, done.levels[i] ?? 0);
  });
  const sichLevels = { ...village.sichLevels };
  SICH_BUILDING_IDS.forEach((id, i) => {
    sichLevels[id] = done.sichLevels[i] ?? 0;
  });
  return {
    village: { ...village, sichLevels },
    completedVillages: state.completedVillages.slice(0, index),
    raids: { ...state.raids, slots: state.raids.slots.map(() => ({ kind: 'idle' })) },
    returnReport: null,
  };
}

/** The game as the world of `land` shows it: the land part over the game (the clock, the seed, the army, the heroes). */
export function landViewState(state: GameState, land: VillageId): GameState | null {
  const part = landPart(state, land);
  return part && { ...state, ...part };
}
