// The onboarding hints (plan M9-06, SPEC §10): tap → field → garden → first Cossack → scouting raid → apiary, one at a
// time, each only once the one before is done. Read from the chain and the state, so nothing of it is saved.
import { describe, expect, it } from 'vitest';
import { ONBOARDING } from '../../../src/content/hints.ts';
import { QUEST_CHAIN, type ChainStepId } from '../../../src/content/quests.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { Big } from '../../../src/core/big.ts';
import { onboardingHint } from '../../../src/core/onboarding-selectors.ts';
import { inOnboarding } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { withOwnLevels } from './land1.ts';

const T0 = 1_763_400_000_000;
const indexOf = (id: ChainStepId): number => QUEST_CHAIN.findIndex((q) => q.id === id);

/** A new game past its welcome window. */
function game(ducats = 0): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return {
    ...s,
    story: { ...s.story, seen: ['khortytsia.shore'] },
    currencies: { ...s.currencies, ducats: Big.from(ducats) },
  };
}
const tapped = (s: GameState): GameState => ({ ...s, stats: { ...s.stats, taps: 1 } });
const on = (s: GameState, id: ChainStepId, base = 0): GameState => ({
  ...s,
  quests: { ...s.quests, chain: { kind: 'listed', index: indexOf(id), base } },
});

type Own = Parameters<typeof withOwnLevels>[1];
const built = (s: GameState, levels: Own): GameState => ({ ...s, village: withOwnLevels(s.village, levels) });

describe('onboardingHint', () => {
  it('waits for the welcome window', () => {
    expect(onboardingHint(createInitialState({ seed: 5, now: T0 }))).toBeNull();
  });

  it('first the ground, even with the field’s price in the purse; then the field', () => {
    expect(onboardingHint(game(1000))).toEqual({ kind: 'tap' });
    expect(onboardingHint(tapped(game(1000)))).toEqual({ kind: 'row', target: { kind: 'farm', id: 'field' } });
  });

  it('back to the ground while the field is out of reach: nothing else earns yet', () => {
    expect(onboardingHint(tapped(game(0)))).toEqual({ kind: 'tap' });
  });

  it('a step done points at its reward', () => {
    const s = built(tapped(game(1000)), { field: 1 });
    expect(onboardingHint(s)).toEqual({ kind: 'claim' });
  });

  it('garden, first Cossack, raid and apiary, each when it can be done', () => {
    const rich = built(tapped(game(1e6)), { field: 10 });
    expect(onboardingHint(on(rich, 'khortytsia.garden1'))).toEqual({
      kind: 'row',
      target: { kind: 'farm', id: 'garden' },
    });
    expect(onboardingHint(on(rich, 'khortytsia.hire1'))).toEqual({ kind: 'row', target: { kind: 'hire' } });
    const manned = { ...rich, army: { ...rich.army, infantry: 1 } };
    expect(onboardingHint(on(manned, 'khortytsia.raid1'))).toEqual({ kind: 'row', target: { kind: 'raid', slot: 0 } });
    expect(onboardingHint(on(rich, 'khortytsia.apiary1'))).toEqual({
      kind: 'row',
      target: { kind: 'farm', id: 'apiary' },
    });
  });

  it('no food for the first Cossack: the row that feeds the most for its price', () => {
    const hungry = on(built(tapped(game(1e6)), { field: 1, garden: 1 }), 'khortytsia.hire1');
    const hint = onboardingHint(hungry);
    expect(hint).toMatchObject({ kind: 'food', target: { kind: 'farm' } });
    // Out of reach: silent, like any other step.
    expect(onboardingHint({ ...hungry, currencies: { ...hungry.currencies, ducats: Big.from(0) } })).toBeNull();
  });

  it('is silent while the step waits for money or men', () => {
    const poor = built(tapped(game(0)), { field: 1 });
    for (const id of ['khortytsia.garden1', 'khortytsia.hire1', 'khortytsia.apiary1'] as const)
      expect(onboardingHint(on(poor, id)), id).toBeNull();
    expect(onboardingHint(on(poor, 'khortytsia.raid1'))).toBeNull();
  });

  it('is silent on the chain’s other steps and after the last hint', () => {
    const rich = built(tapped(game(1e6)), { field: 1 });
    expect(onboardingHint(on(rich, 'khortytsia.field10'))).toBeNull();
    expect(onboardingHint(on(rich, 'khortytsia.hire3'))).toBeNull();
    expect(onboardingHint({ ...rich, quests: { ...rich.quests, chain: { kind: 'done' } } })).toBeNull();
  });

  it('a real first buy moves the hint on', () => {
    let s = game(10);
    s = applyAny(s, { type: 'tap' }, T0 + 1000).state;
    expect(onboardingHint(s)).toEqual({ kind: 'row', target: { kind: 'farm', id: 'field' } });
    s = applyAny(s, { type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 2000).state;
    expect(onboardingHint(s)).toEqual({ kind: 'claim' });
    s = applyAny(s, { type: 'claimQuest', kind: 'chain' }, T0 + 3000).state;
    expect(onboardingHint(s)).toBeNull();
  });
});

describe('inOnboarding: the start’s cheap gate', () => {
  it('covers every step with a hint and ends after the last', () => {
    for (const id of ONBOARDING.steps) expect(inOnboarding(on(game(), id)), id).toBe(true);
    expect(inOnboarding(on(game(), 'khortytsia.hire3'))).toBe(false);
  });

  it('ends once the player went past the last hint on their own, whatever waits unclaimed', () => {
    const late = built(tapped(game(1e6)), { field: 25, garden: 10, apiary: 5, windmill: 1 });
    expect(inOnboarding(late)).toBe(false);
    expect(onboardingHint(late)).toBeNull();
    expect(inOnboarding(built(late, { windmill: 0 }))).toBe(true);
  });

  it('the hints follow the chain’s order', () => {
    const at = ONBOARDING.steps.map(indexOf);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBe(0);
  });
});
