// «Розквіт» of a land (SPEC §3.6; plan Q6 — M1 counts conditions 1–2 and the land goal, the button and the move are
// M5): every farm building ≥ BLOOM.farmLevel, every Sich building that is open in this land ≥ BLOOM.sichLevel, and the
// land's own goal (Khortytsia: storms weathered with the windmill ≥ 25, counted by `advance`).
import { BLOOM } from '../../content/economy.ts';
import { SICH_BUILDINGS } from '../../content/sich.ts';
import { landOf, type LandDef } from '../../content/lands.ts';
import { levelOf } from '../levels.ts';
import { sichUnlocked } from '../modifiers.ts';
import type { VillageState } from '../state.ts';

export interface BloomStatus {
  readonly farm: boolean;
  readonly sich: boolean;
  readonly goal: boolean;
  readonly reached: boolean;
}

/** What bloom reads: the land only (the v1 → v2 migration checks it on a raw save). */
export type BloomFacts = { readonly village: Pick<VillageState, 'id' | 'levels' | 'sichLevels' | 'mechanic'> };

/** The land's own goal (SPEC §3.7), by its kind. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-arguments -- one land until land 2 joins the registry (M5-04)
function goalMet(village: BloomFacts['village'], goal: LandDef<BloomFacts['village']['id']>['bloomGoal']): boolean {
  switch (goal.kind) {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- one land until land 2 joins the registry (M5-04)
    case 'storms':
      return village.mechanic.stormsSurvived >= goal.storms;
  }
}

export function bloomStatus(state: BloomFacts): BloomStatus {
  const village = landOf(state.village.id);
  const farm = village.buildings.every((b) => levelOf(state.village, b.id) >= BLOOM.farmLevel);
  // «Відкриті» = open in this land at all (the cannon foundry of land 5 is not); the church opens at farm 25.
  const sich = SICH_BUILDINGS.filter((b) => b.unlock.kind !== 'land' || village.number >= b.unlock.land).every(
    (b) => sichUnlocked(b, state) && state.village.sichLevels[b.id] >= BLOOM.sichLevel,
  );
  const goal = goalMet(state.village, village.bloomGoal);
  return { farm, sich, goal, reached: farm && sich && goal };
}
