// What the scene shows of the shop and the fair day (plan M8-14): read only by the render bridge (a lazy chunk), never
// by the start. Looks only — nothing here touches the economy.
import type { CosmeticId } from '../content/monetization.ts';
import type { GameState } from './state.ts';

/**
 * Whether the fair day runs at the state's clock (`boosts.fairUntil`, M8-06). Read from the state, not only from
 * `FairEnded`: that event is missing when the end falls past an offline window the game did not count.
 */
export const fairRunning = (s: Pick<GameState, 'time' | 'boosts'>): boolean => s.time.lastSeen < s.boosts.fairUntil;

/**
 * The cosmetics worn (`shop.equipped`, one per slot), sorted: the same set is the same list whatever the order they
 * were put on (the bridge compares lists). Which of them a land's world can show is the world's business (render).
 */
export function wornCosmetics(s: Pick<GameState, 'shop'>): readonly CosmeticId[] {
  return Object.values(s.shop.equipped)
    .filter((id): id is CosmeticId => id !== undefined)
    .sort();
}
