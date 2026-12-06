// The village of a land-1 game, narrowed (save v6: `VillageState` is a union over every land, ADR 019). The test
// states built here all start in Khortytsia; a builder that spreads or overrides land-1 levels or the wind's storms
// reads the village through `land1` so its record keeps Khortytsia's own ids.
import { STORY_BEATS } from '../../../src/content/story.ts';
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
