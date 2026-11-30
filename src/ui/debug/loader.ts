// Dev/test debug code — the game presets (gameDebug.ts) and the URL params (render/debug/params.ts) — is its own chunk,
// not part of the start scripts (budget: check:dist, startup.spec). main.tsx awaits `loadDebug()` behind `__CK_DEBUG__`
// before anything reads it (prefs, motion, the game, the sky phase), so presets and `?freeze` still apply before the
// first frame and `data-ready`. Production never calls it: the import and both modules are dropped.
import type * as RenderParams from '../../render/debug/params.ts';
import type * as GameDebug from './gameDebug.ts';

export interface DebugModules {
  readonly game: typeof GameDebug;
  readonly params: typeof RenderParams;
}

let loaded: DebugModules | null = null;

export async function loadDebug(): Promise<DebugModules> {
  const [game, params] = await Promise.all([import('./gameDebug.ts'), import('../../render/debug/params.ts')]);
  loaded = { game, params };
  return loaded;
}

/** The debug modules once main.tsx has loaded them; null before that, in production and in unit tests. */
export function debugModules(): DebugModules | null {
  return loaded;
}
