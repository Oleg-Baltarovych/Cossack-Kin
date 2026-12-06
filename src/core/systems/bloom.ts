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

/** The land's own goal (SPEC §3.7): storms weathered (land 1) or catch hauled (land 2), read from its mechanic state. */
function goalMet(village: BloomFacts['village'], goal: LandDef['bloomGoal']): boolean {
  const m = village.mechanic;
  switch (goal.kind) {
    case 'storms':
      return m.kind === 'wind' && m.stormsSurvived >= goal.storms;
    case 'catch':
      return m.kind === 'nets' && m.catchTotal >= goal.n;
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
