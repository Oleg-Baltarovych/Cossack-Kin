// The one read of a farm/suburb level (M5-04, review of M5-03): land-agnostic code names a building by `BuildingId`
// (any land's), while a village holds only its own land's ids (ADR 019). Another land's building stands nowhere here:
// level 0.
import type { BuildingId, VillageId } from '../content/lands.ts';
import type { SichBuildingId } from '../content/sich.ts';

/** Every land's building ids, read through one view: a village's own levels, absent = another land's id. */
export type LevelsView = Readonly<Partial<Record<BuildingId, number>>>;

/** A village of any land as land-agnostic reads see it (`VillageState` holds only lands of the wind until v6). */
export interface LandVillage {
  readonly id: VillageId;
  readonly levels: LevelsView;
  readonly sichLevels: Readonly<Record<SichBuildingId, number>>;
}

/** The level of building `id` in `village` (0 for a building of another land). */
export function levelOf(village: Pick<LandVillage, 'levels'>, id: BuildingId): number {
  return village.levels[id] ?? 0;
}
