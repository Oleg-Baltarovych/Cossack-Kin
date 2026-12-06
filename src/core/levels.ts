// The one read of a farm/suburb level (M5-04, review of M5-03): land-agnostic code names a building by `BuildingId`
// (any land's), while a village holds only its own land's ids (ADR 019). Another land's building stands nowhere here:
// level 0.
import { BUILDING_IDS, type BuildingId, type VillageId } from '../content/lands.ts';
import type { SichBuildingId } from '../content/sich.ts';
import type { VillageState } from './state.ts';

/** Every land's building ids, read through one view: a village's own levels, absent = another land's id. */
export type LevelsView = Readonly<Partial<Record<BuildingId, number>>>;

/** A village of any land as land-agnostic reads see it (only the parts a quest, a bloom or a migration reads). */
export interface LandVillage {
  readonly id: VillageId;
  readonly levels: LevelsView;
  readonly sichLevels: Readonly<Record<SichBuildingId, number>>;
}

/** The level of building `id` in `village` (0 for a building of another land). */
export function levelOf(village: Pick<LandVillage, 'levels'>, id: BuildingId): number {
  return village.levels[id] ?? 0;
}

/** `village` with building `id` at `level`; another land's id stands nowhere here — the village is returned as is. */
export function withLevel(village: VillageState, id: BuildingId, level: number): VillageState {
  if (!Object.hasOwn(village.levels, id)) return village;
  // `id` is one of the village's own keys (checked above), so the record keeps its land's key set.
  return { ...village, levels: { ...village.levels, [id]: level } } as VillageState;
}

/** `village` with every level of `levels` set (`withLevel` each: another land's ids are left out). */
export function withLevels(village: VillageState, levels: LevelsView): VillageState {
  return BUILDING_IDS.reduce((v, id) => {
    const level = levels[id];
    return level === undefined ? v : withLevel(v, id, level);
  }, village);
}
