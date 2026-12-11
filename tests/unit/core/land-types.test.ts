// Building ids are typed per land (M5-03, ADR 019): `pnpm typecheck` runs this file, so each `@ts-expect-error` below
// fails the check the day a land's village accepts an id that is not its own; the save gate refuses the same at runtime.
import { describe, expect, it } from 'vitest';
import { landOf, type BuildingIdOf } from '../../../src/content/lands.ts';
import { createInitialState, type VillageState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { land1 } from './land1.ts';

type KhortytsiaVillage = Extract<VillageState, { readonly id: 'khortytsia' }>;

describe('building ids typed per land (M5-03)', () => {
  it("a land's village names only that land's buildings", () => {
    const state = createInitialState({ seed: 1, now: 1_763_400_000_000 });
    const fresh: KhortytsiaVillage = land1(state.village);
    // @ts-expect-error -- a Sich building is not one of Khortytsia's farm/suburb buildings
    const sich: BuildingIdOf<'khortytsia'> = 'kurins';
    // @ts-expect-error -- no Khortytsia building is called so: another land's id must not fit a Khortytsia village
    const levels: KhortytsiaVillage['levels'] = { ...fresh.levels, fishery: 1 };

    expect(landOf('khortytsia').buildingIds).not.toContain(sich);
    const save = JSON.parse(JSON.stringify({ ...state, village: { ...fresh, levels } })) as unknown;
    const r = validateState(save);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.error.path).toBe('village.levels.fishery');
  });
});
