// The one read of a farm/suburb level (M5-04, review of M5-03): land-agnostic code names a building by `BuildingId`
// (any land's), while a village holds only its own land's ids (ADR 019). Another land's building stands nowhere here:
// level 0.
import type { BuildingId } from '../content/lands.ts';
import type { VillageState } from './state.ts';

/** Every land's building ids, read through one view: a village's own levels, absent = another land's id. */
export type LevelsView = Readonly<Partial<Record<BuildingId, number>>>;

/** The level of building `id` in `village` (0 for a building of another land). */
export function levelOf(village: Pick<VillageState, 'levels'>, id: BuildingId): number {
  const levels: LevelsView = village.levels;
  return levels[id] ?? 0;
}
