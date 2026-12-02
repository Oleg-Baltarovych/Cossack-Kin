// The UI's one reader of the device prefs (ADR 016, plan UI-03): an external store over `PrefsService` that the
// effects follow — `html[data-motion]` (ui/motion.ts), `html[data-text]` + `uiScale` (ui/theme.ts), the world's
// `setLessMotion` (App.tsx) and, from UI-04, the haptics gate. Core never sees prefs. Debug pages (`?state=`,
// `?freeze`) play prefs in memory: they start from the player's record and never write it.
import { useSyncExternalStore } from 'react';
import { memoryPrefs, validPrefs, webPrefs, type Prefs, type PrefsService } from '../platform/prefs.ts';
import type { TabClaim } from '../platform/singleTab.ts';
import { debugModules } from './debug/loader.ts';

export type PrefsPatch = Partial<Omit<Prefs, 'v'>>;

export interface PrefsStore {
  readonly get: () => Prefs;
  /** Applies a patch: listeners hear it and the record is saved once; a no-op or an invalid patch does neither. */
  readonly set: (patch: PrefsPatch) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createPrefsStore(service: PrefsService): PrefsStore {
  let current = service.load();
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (patch) => {
      // Re-validated: the dev/test hook passes page input through here.
      const next = validPrefs({ ...current, ...patch });
      if (!next || (Object.keys(next) as (keyof Prefs)[]).every((k) => next[k] === current[k])) return;
      current = next;
      service.save(next);
      for (const l of [...listeners]) l();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Where a page keeps its prefs. Memory (read the player's record once, keep changes in memory) for a debug page and for
 * a second tab: `OtherTab` runs no game, and the «never over a newer record» guarantee rests on the one read the owner
 * tab makes under the Web Lock (platform/prefs.ts) — a second tab's write could land over the owner's later choice.
 */
export function prefsServiceFor(
  page: { readonly owner: boolean; readonly memoryOnly: boolean },
  web: PrefsService,
): PrefsService {
  return !page.owner || page.memoryOnly ? memoryPrefs(web.load()) : web;
}

let app: PrefsStore | null = null;

/**
 * Makes the page's prefs in main.tsx from the tab claim, before the first render (the UI scale is right at once). Only
 * `'owner'` writes `ck.prefs`; `'elsewhere'` (the game is open in another tab) and `null` (no claim: `?frames`) never.
 */
export function startAppPrefs(claim: TabClaim | null): PrefsStore {
  const owner = claim === 'owner';
  let memoryOnly = false;
  const debug = __CK_DEBUG__ ? debugModules() : null;
  if (__CK_DEBUG__ && debug) {
    // The same rule as the game (ui/game.ts): a preset or a frozen clock plays in memory. Inside the debug branch so
    // production drops it. main.tsx loads the debug chunk before startAppPrefs().
    const d = debug.game.parseGameDebug(window.location.search, import.meta.env.MODE);
    memoryOnly = d.preset !== null || d.frozen;
  }
  app = createPrefsStore(prefsServiceFor({ owner, memoryOnly }, webPrefs()));
  return app;
}

/**
 * The page's prefs (main.tsx made them before the first render). Without main.tsx — a unit test mounting a component —
 * the defaults in memory: never written.
 */
export function appPrefs(): PrefsStore {
  app ??= createPrefsStore(memoryPrefs());
  return app;
}

export function usePrefs(store: PrefsStore = appPrefs()): Prefs {
  return useSyncExternalStore(store.subscribe, store.get);
}
