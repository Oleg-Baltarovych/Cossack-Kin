// Render entry used by the UI shell.
import { createWorldApp, type WorldApp } from './App.ts';
import { connectWorld, type GameView, type TiersOf, type VariantsOf, type VisitorsOf } from './bridge.ts';
import { installDebugTools } from './debug/index.ts';
import { parseDebugParams, toRenderSettings } from './debug/params.ts';
import { seasonAt } from '../core/systems/season.ts';
import { DEFAULT_RENDER_SETTINGS, type Season } from './settings.ts';
import { showWorld } from './onScreen.ts';
import { buildWorld } from './world.ts';

const seasonNow = (game: GameView): Season => {
  const { time, settings } = game.getState();
  return seasonAt(time.lastSeen, settings.tzOffsetMin);
};

export type { WorldApp, WorldTap } from './App.ts';
export type { GameView, TiersOf, VariantsOf, VisitorsOf } from './bridge.ts';
export type { SoundScene, WorldCue } from './scene.ts';
// The audio chunk imports this entry lazily for the world on screen (M7-09: 0 start bytes) and its cues (M7-10).
export { listenCues, soundSceneOnScreen } from './onScreen.ts';

/**
 * Creates the world app inside `host`. Dev/test builds read debug URL params and install the debug
 * tools; in production `__CK_DEBUG__` is `false`, both branches are removed and the debug modules are
 * tree-shaken (checked by `pnpm check:dist`). With `game` the scene follows it from the very first frame
 * (render/bridge.ts); its tap listener comes first, so a tap's coin knows where to pop. `tiersOf` is a dev/test
 * override of the plots' tiers (`?state=tiers`), `variantsOf` of their cosmetic variants (`?state=showcase` pins none),
 * `visitorsOf` of the visitors' seed (`?state=showcase`: none); production passes none of them. `lessMotion` is the
 * page's «менше руху» at start (ui/motion.ts, which already folds in `?still`); later flips go to `setLessMotion`.
 * The world is the game's land's (M5-14, render/world.ts: another land's layout is its own lazy chunk); a move to another
 * land starts a new world (the UI restarts it when the land changes, ui/App.tsx), never a rebuild in place. `signal`
 * aborts a start the UI no longer wants: `null`, and no app is left behind.
 */
export async function startWorld(
  host: HTMLElement,
  game?: GameView,
  tiersOf?: TiersOf,
  variantsOf?: VariantsOf,
  visitorsOf?: VisitorsOf,
  lessMotion = false,
  signal?: AbortSignal,
): Promise<WorldApp | null> {
  const base = __CK_DEBUG__
    ? toRenderSettings(parseDebugParams(window.location.search, import.meta.env.MODE))
    : DEFAULT_RENDER_SETTINGS;
  const settings = { ...base, lessMotion: base.lessMotion || lessMotion };
  let world: WorldApp | null;
  try {
    const land = game ? game.getState().village.id : (settings.land ?? 'khortytsia');
    // The season the first frame shows (M6-14); from then on it comes with the scene (render/bridge.ts).
    const season = game ? seasonNow(game) : 'summer';
    world = await buildWorld(
      land,
      (w) => createWorldApp(host, settings, w, { view: game?.view === true, season }),
      signal,
    );
  } catch (error) {
    // Fail loudly for screenshots/e2e: `data-ready="error"` instead of a page that never becomes ready.
    document.body.dataset.ready = 'error';
    throw error;
  }
  if (!world) return null;
  const disconnect = game ? connectWorld(world, game, tiersOf, variantsOf, visitorsOf) : () => undefined;
  let disposeDebug = (): void => undefined;
  if (__CK_DEBUG__) {
    try {
      disposeDebug = installDebugTools(world, settings);
    } catch (error) {
      disconnect();
      world.destroy();
      throw error;
    }
  }
  // The world on screen for the sound (M7-09, `onScreen.ts`).
  const releaseLand = showWorld(world);
  return {
    ...world,
    destroy: () => {
      releaseLand();
      disconnect();
      disposeDebug();
      world.destroy();
    },
  };
}
