// What the world of a viewed land reads (plan M5-19, Q8): the game as that land shows it (core `landViewState`: its
// levels at its Bloom), through the same bridge as a played land — and no events at all, so nothing of the running game
// (a purchase of «Господар», a coin, a tier) ever plays in it. A lazy chunk: only a view loads it.
import type { VillageId } from '../content/lands.ts';
import { landPart } from '../core/land-view.ts';
import type { GameState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import type { GameView } from '../render/index.ts';

const quiet = (): (() => void) => () => undefined;

/**
 * The view of `land` over `store`; null when it is not a land of the kin. The land part is built once (M5-19 review);
 * each new state of the game is laid under it by a spread, so the view follows the game's clock (the visitors).
 * Whether the land is still a land of the kin is the board's to watch (LandView.tsx ends the view when it is not).
 */
export function viewGame(store: Pick<GameStore, 'getState' | 'subscribe'>, land: VillageId): GameView | null {
  let seen = store.getState();
  const part = landPart(seen, land);
  if (!part) return null;
  let shown: GameState = { ...seen, ...part };
  return {
    getState: () => {
      const s = store.getState();
      if (s !== seen) {
        seen = s;
        shown = { ...s, ...part };
      }
      return shown;
    },
    onEvent: quiet,
    onEvents: quiet,
    // The sky over it is the game's own (weather and season, M6-13).
    subscribe: (listener) => store.subscribe(listener),
    // The world shows it as a land on view (M5-21 Б3: its own night framing).
    view: true,
  };
}
