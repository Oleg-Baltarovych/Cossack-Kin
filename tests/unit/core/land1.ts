// The village of a land-1 game, narrowed (save v6: `VillageState` is a union over every land, ADR 019). The test
// states built here all start in Khortytsia; a builder that spreads or overrides land-1 levels or the wind's storms
// reads the village through `land1` so its record keeps Khortytsia's own ids.
import { STORY_BEATS } from '../../../src/content/story.ts';
import { withLevels, type LevelsView } from '../../../src/core/levels.ts';
import type { VillageState } from '../../../src/core/state.ts';

export type Land1Village = Extract<VillageState, { readonly id: 'khortytsia' }>;

/** `village` as a Khortytsia village; another land's is a broken test setup. */
export function land1(village: VillageState): Land1Village {
  if (village.id !== 'khortytsia') throw new Error(`test setup: a land-1 village expected, got ${village.id}`);
  return village;
}

/** Storms weathered by a land-1 village (its wind's mechanic state). */
export const stormsOf = (village: VillageState): number => land1(village).mechanic.stormsSurvived;

/** Every beat of land 1 (save v6: a land-2 beat cannot be seen in land 1 — the gate refuses it, M5-06). */
export const LAND1_BEAT_IDS = STORY_BEATS.filter((b) => b.land === 'khortytsia').map((b) => b.id);

/**
 * `withLevels` for test builders, strict: a building id that is not the village's own throws (the core's `withLevels`
 * drops it silently, so a builder naming another land's building would quietly set nothing).
 */
export function withOwnLevels(village: VillageState, levels: LevelsView): VillageState {
  for (const id of Object.keys(levels))
    if (!Object.hasOwn(village.levels, id)) throw new Error(`test setup: ${id} is not a building of ${village.id}`);
  return withLevels(village, levels);
}
