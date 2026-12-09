// What the world of a viewed land reads (plan M5-19, Q8): the game as that land shows it (core `landViewState`: its
// levels at its Bloom), through the same bridge as a played land — and no events at all, so nothing of the running game
// (a purchase of «Господар», a coin, a tier) ever plays in it. A lazy chunk: only a view loads it.
import type { VillageId } from '../content/lands.ts';
import { landViewState } from '../core/land-view.ts';
import type { GameState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import type { GameView } from '../render/index.ts';

const quiet = (): (() => void) => () => undefined;

/** The view of `land` over `store`; null when it is not a land of the kin. Follows the game's clock (the visitors). */
export function viewGame(store: Pick<GameStore, 'getState'>, land: VillageId): GameView | null {
  let seen = store.getState();
  let shown: GameState | null = landViewState(seen, land);
  if (!shown) return null;
  let last: GameState = shown;
  return {
    getState: () => {
      const s = store.getState();
      if (s !== seen) {
        seen = s;
        shown = landViewState(s, land);
        if (shown) last = shown;
      }
      return last;
    },
    onEvent: quiet,
    onEvents: quiet,
  };
}
