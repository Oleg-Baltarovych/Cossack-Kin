// The view of a land of the kin (plan M5-19, SPEC §3.6 Q8): the world of a land left behind, as it stood at its Bloom
// — its recorded levels — for render only. Nothing of the game changes; the state it returns is never saved.
import { describe, expect, it } from 'vitest';
import { landOf } from '../../../src/content/lands.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { landPart, landViewState } from '../../../src/core/land-view.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { raidSceneView } from '../../../src/core/raid-selectors.ts';
import { visualTiers } from '../../../src/core/selectors.ts';
import { bloomed, moved } from './prestige-states.ts';

const LAND1 = landOf('khortytsia');

describe('landViewState', () => {
  it.each([1, 2, 3])('shows land 1 at the levels it bloomed with (seed %i)', (seed) => {
    const before = bloomed(seed);
    const s = moved(seed);
    const view = landViewState(s, 'khortytsia');
    expect(view).not.toBeNull();
    if (!view) return;
    expect(view.village.id).toBe('khortytsia');
    for (const id of LAND1.buildingIds) expect(levelOf(view.village, id)).toBe(levelOf(before.village, id));
    for (const id of SICH_BUILDING_IDS) expect(view.village.sichLevels[id]).toBe(before.village.sichLevels[id]);
    // What render reads: the tiers of the bloomed game itself, a field among them above the first.
    expect(visualTiers(view)).toEqual(visualTiers(before));
    expect(visualTiers(view).field).toBeGreaterThan(1);
    // Its mechanic at rest: no storm counted.
    expect(view.village.mechanic).toEqual({ kind: 'wind', stormsSurvived: 0 });
  });

  it('is the land as it was: no land after it, no squad on its road, no report waiting, the clock of the game', () => {
    const s = moved(2);
    const view = landViewState(s, 'khortytsia');
    expect(view?.completedVillages).toEqual([]);
    expect(raidSceneView(view ?? s).slots.every((x) => x === 'idle')).toBe(true);
    expect(view?.returnReport).toBeNull();
    expect(view?.time).toBe(s.time);
  });

  it('changes nothing of the game', () => {
    const s = moved(1);
    const copy = structuredClone(s);
    landViewState(s, 'khortytsia');
    expect(s).toEqual(copy);
  });

  it('is null for the land the kin lives in and for a land not left behind', () => {
    const s = moved(1);
    expect(landViewState(s, 'velykyi-luh')).toBeNull();
    expect(landViewState(bloomed(1), 'khortytsia')).toBeNull();
  });
});

describe('landPart (M5-19 review: built once per view, spread per tick)', () => {
  it('is what landViewState lays over the game; null for a land not left behind', () => {
    const s = moved(1);
    const part = landPart(s, 'khortytsia');
    expect(part).not.toBeNull();
    expect({ ...s, ...part }).toEqual(landViewState(s, 'khortytsia'));
    expect(landPart(s, 'velykyi-luh')).toBeNull();
  });
});
