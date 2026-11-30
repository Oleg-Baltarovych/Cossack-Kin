// The UI's one reader of the device prefs (ADR 016, plan UI-03): an external store over `PrefsService` that the
// effects follow — `html[data-motion]` (ui/motion.ts), `html[data-text]` + `uiScale` (ui/theme.ts), the world's
// `setLessMotion` (App.tsx) and, from UI-04, the haptics gate. Core never sees prefs. Debug pages (`?state=`,
// `?freeze`) play prefs in memory: they start from the player's record and never write it.
import { useSyncExternalStore } from 'react';
import { memoryPrefs, validPrefs, webPrefs, type Prefs, type PrefsService } from '../platform/prefs.ts';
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

/** A memory-only page reads the player's record once and keeps every change in memory. */
export function prefsServiceFor(memoryOnly: boolean, web: PrefsService): PrefsService {
  return memoryOnly ? memoryPrefs(web.load()) : web;
}

let app: PrefsStore | null = null;

/** The page's prefs (made on first use, before the first render in main.tsx). */
export function appPrefs(): PrefsStore {
  if (!app) {
    let service: PrefsService = webPrefs();
    const debug = __CK_DEBUG__ ? debugModules() : null;
    if (__CK_DEBUG__ && debug) {
      // The same rule as the game (ui/game.ts): a preset or a frozen clock plays in memory. Inside the debug branch so
      // production drops the memory service. main.tsx loads the debug chunk before the first appPrefs().
      const d = debug.game.parseGameDebug(window.location.search, import.meta.env.MODE);
      service = prefsServiceFor(d.preset !== null || d.frozen, service);
    }
    app = createPrefsStore(service);
  }
  return app;
}

export function usePrefs(store: PrefsStore = appPrefs()): Prefs {
  return useSyncExternalStore(store.subscribe, store.get);
}
