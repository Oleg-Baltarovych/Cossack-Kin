// «Менше руху» (SPEC §6.8; plan UI-03, Q9). One answer for the whole page: the player's choice in `ck.prefs`
// («Система» follows prefers-reduced-motion, «Увімк.»/«Вимк.» beat it) or the dev/test `?still`, written by
// `trackMotion` as `html[data-motion=reduced]`. CSS keys only on that attribute (never on the media query, or an
// explicit «Вимк.» could not win); script reads it through `lessMotion()`; the world hears each flip through
// `onMotionChange` (App.tsx → `world.setLessMotion`).
import type { MotionChoice } from '../platform/prefs.ts';
import type { PrefsStore } from './prefs.ts';

const QUERY = '(prefers-reduced-motion: reduce)';

/** Whether motion is reduced: `?still` always; else the explicit choice; else the system. */
export function resolveMotion(choice: MotionChoice, systemReduced: boolean, still: boolean): boolean {
  if (still) return true;
  return choice === 'system' ? systemReduced : choice === 'less';
}

/** The page's answer now (the attribute `trackMotion` keeps). Allocation-free: script may call it every tick. */
export function lessMotion(doc: Document = document): boolean {
  return doc.documentElement.dataset['motion'] === 'reduced';
}

const listeners = new Set<() => void>();

/** Calls `listener` after each flip of the page's answer; returns the unsubscribe. */
export function onMotionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type MediaSource = Pick<Window, 'matchMedia'>;

/**
 * Keeps `root[data-motion]` = prefs ⊕ system ⊕ `still`, live: a prefs change or a system change re-applies it and,
 * when the answer flips, tells the `onMotionChange` listeners once. Returns the stop function (clears the attribute).
 */
export function trackMotion(
  root: HTMLElement,
  win: MediaSource,
  prefs: Pick<PrefsStore, 'get' | 'subscribe'>,
  still: boolean,
): () => void {
  const list = typeof win.matchMedia === 'function' ? win.matchMedia(QUERY) : null;
  let reduced: boolean | null = null;
  const apply = (): void => {
    const next = resolveMotion(prefs.get().motion, list?.matches ?? false, still);
    if (next === reduced) return;
    const first = reduced === null;
    reduced = next;
    if (next) root.dataset['motion'] = 'reduced';
    else delete root.dataset['motion'];
    if (!first) for (const l of [...listeners]) l();
  };
  apply();
  const stopPrefs = prefs.subscribe(apply);
  list?.addEventListener('change', apply);
  return () => {
    stopPrefs();
    list?.removeEventListener('change', apply);
    delete root.dataset['motion'];
  };
}
