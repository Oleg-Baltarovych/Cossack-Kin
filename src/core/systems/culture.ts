// Culture and heroes (SPEC §3.5 «Модель M4»; plan M4-05; ADR 013): prices, prerequisites and what can be bought now
// (the chores read `learnableNode` / `levellableHero`). A rank costs `base × growth^rank × cultureCostMult` glory, a
// hero level `base × growth^level`. The actions `buyCulture` / `levelHero` are the lazy culture group
// (culture-actions.ts; ADR 020, M8-02). Their effects are not read here: they are sources of `modifierSources`
// (modifiers.ts), so the engine and the UI breakdown see the same numbers.
import { CULTURE_NODES, maxRankByLand, type CultureNode } from '../../content/culture.ts';
import { HEROES, type HeroDef } from '../../content/heroes.ts';
import type { Big } from '../big.ts';
import { bulkCost, cost } from '../economy.ts';
import { cultureNodeOpen, heroLevel } from '../modifiers.ts';
import type { GameState } from '../state.ts';

/**
 * Glory price of rank `rank` → `rank + 1` (plan §0) in a land of `gloryScale` (SPEC §3.5 «M5», Q12: like the Sich, so
 * carried glory never buys a new land's culture at once; land 1's scale is 1).
 */
export function culturePrice(node: CultureNode, rank: number, gloryScale: number, cultureCostMult: number): Big {
  return cost(node, rank, gloryScale, cultureCostMult);
}

/** Glory price of `n` hero levels from `level` (the level of `level + 1` costs base × growth^level) × `gloryScale`. */
export function heroPrice(hero: HeroDef, level: number, n: number, gloryScale: number): Big {
  return bulkCost(hero, level, n, gloryScale);
}

/** Whether `node`'s prerequisites hold: the root always, any/all of the listed nodes at rank ≥ 1. */
export function culturePrereqMet(node: CultureNode, state: Pick<GameState, 'culture'>): boolean {
  const r = node.requires;
  switch (r.kind) {
    case 'root':
      return true;
    case 'anyOf':
      return r.ids.some((id) => (state.culture[id] ?? 0) >= 1);
    case 'allOf':
      return r.ids.every((id) => (state.culture[id] ?? 0) >= 1);
  }
}

/**
 * The first node, in content order (roots first in each branch), a rank of which can be learned now — glory aside: an
 * open branch, its prerequisites held, a rank left. null when none (the «learn a rank» chore is then not offered).
 */
export function learnableNode(state: GameState): CultureNode | null {
  return (
    CULTURE_NODES.find(
      (n) =>
        cultureNodeOpen(n, state) &&
        (state.culture[n.id] ?? 0) < maxRankByLand(n, state.village.id) &&
        culturePrereqMet(n, state),
    ) ?? null
  );
}

/** The first hero, in content order, who came and has a level left — glory aside; null when none. */
export function levellableHero(state: Pick<GameState, 'heroes' | 'story'>): HeroDef | null {
  return HEROES.find((h) => heroLevel(h.id, state) > 0 && heroLevel(h.id, state) < h.levelMax) ?? null;
}
