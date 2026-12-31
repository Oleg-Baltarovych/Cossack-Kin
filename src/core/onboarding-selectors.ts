// The onboarding hints (plan M9-06, SPEC §10): what the arrow points at now. Read from the chain and the state — nothing
// is saved, so a reset starts them over and an old save past the last step never sees one. Only the lazy Hints reads
// this; the start's gate is `inOnboarding` (selectors.ts).
import { FARM } from '../content/economy.ts';
import { ONBOARDING } from '../content/hints.ts';
import { landOf, type BuildingId } from '../content/lands.ts';
import { offer } from './economy.ts';
import { levelOf } from './levels.ts';
import { collectModifiers } from './modifiers.ts';
import { inOnboarding, questTarget, type QuestTarget } from './selectors.ts';
import type { GameState } from './state.ts';
import { canHire } from './systems/army.ts';
import { chainQuest } from './systems/quests.ts';
import { dueBeats } from './systems/story.ts';

export type OnboardingHint =
  /** The open ground: a tap earns. */
  | { readonly kind: 'tap' }
  /** The step is done: its reward waits in the strip. */
  | { readonly kind: 'claim' }
  /** The control that does the step. */
  | { readonly kind: 'row'; readonly target: Extract<QuestTarget, { kind: 'farm' | 'hire' | 'raid' }> }
  /** The first Cossack has nothing to eat: a farm row that feeds him. */
  | { readonly kind: 'food'; readonly target: Extract<QuestTarget, { kind: 'farm' }> };

const STEPS: readonly string[] = ONBOARDING.steps;

/** The land's farm offers for one level that the purse covers, with the food a level gives. */
function buyable(state: GameState): { readonly id: BuildingId; readonly price: number; readonly food: number }[] {
  const land = landOf(state.village.id);
  const { costMult } = collectModifiers(state, state.time.lastSeen);
  return land.buildings.flatMap((b) => {
    const level = levelOf(state.village, b.id);
    const o = offer(b, level, FARM.levelMax, state.currencies.ducats, land.scale, 1, costMult);
    return o.affordable ? [{ id: b.id, price: o.price.toNumber(), food: b.kharchPerLevel ?? 0 }] : [];
  });
}

/** The hint of the active chain step, or null: no hint for it, or it waits for money or men (an arrow
 * never points at a button that refuses). */
export function onboardingHint(state: GameState): OnboardingHint | null {
  const quest = inOnboarding(state) ? chainQuest(state) : null;
  if (!quest || !STEPS.includes(quest.id) || dueBeats(state, state.story.seen).length > 0) return null;
  if (quest.done) return { kind: 'claim' };
  const target = questTarget(state, 'chain');
  if (target.kind !== 'farm' && target.kind !== 'hire' && target.kind !== 'raid') return null;
  const first = quest.id === STEPS[0];
  if (first && state.stats.taps === 0) return { kind: 'tap' };
  switch (target.kind) {
    case 'farm':
      if (buyable(state).some((b) => b.id === target.id)) return { kind: 'row', target };
      // Before the first field only taps earn.
      return first ? { kind: 'tap' } : null;
    case 'hire': {
      const check = canHire(state, 1);
      if (check.ok) return { kind: 'row', target };
      if (check.reason !== 'kharch') return null;
      // Ten food feed a Cossack and the step's own words never say so: the most food for the price.
      const [best] = buyable(state).sort((a, b) => b.food / b.price - a.food / a.price);
      return best && best.food > 0 ? { kind: 'food', target: { kind: 'farm', id: best.id } } : null;
    }
    case 'raid':
      return state.army.infantry > 0 ? { kind: 'row', target } : null;
  }
}
