// The system back (SPEC §6.7/§9.4, Q14; plan M4.5 UI-04): Android's back button or gesture and the browser's Back
// close the game's topmost window (ui/backStack.ts decides what that is). The web build has no back event, only
// history: while something is open, one guard entry (the same URL, marked as ours) sits on top, and its `popstate`
// is the back press. With nothing open there is no guard and the browser behaves as usual — the game never traps
// the player on the page. Capacitor's `backButton` comes in M9 (it needs no guard: `guard` is a no-op there).
//
// Traps: `history.back()` (dropping the guard when the last window closed by its own button) moves later and fires a
// `popstate` that is ours, not the player's; a window may open before it arrives. A reload (or a restored session)
// starts on the old document's guard entry: the page steps back off it at once, so no dead entry is left for the
// player's Back (Chromium keeps the entry below in the same document after a reload — no second load, e2e back.spec).
// Should a browser load the page again there, that is one extra load, never a loop (the entry below has no guard).

export interface BackButton {
  /** Calls `cb` on each system back press while guarded; returns the unsubscribe. */
  onBack(cb: () => void): () => void;
  /** `true` while the game has something to close: the back press is the game's, not the browser's. */
  guard(on: boolean): void;
}

/** What `webBack` uses of `window` (a fake in tests). */
export interface BackWindow {
  readonly history: Pick<History, 'state' | 'pushState' | 'back'>;
  addEventListener(type: 'popstate', listener: () => void): void;
  removeEventListener(type: 'popstate', listener: () => void): void;
}

const MARK = 'ckBack';

/** This document's guard state: an old document's guard (before a reload) never matches. */
function guardState(token: string): Readonly<Record<string, string>> {
  return { [MARK]: token };
}

function isGuard(state: unknown): state is Readonly<Record<string, unknown>> {
  return typeof state === 'object' && state !== null && MARK in state;
}

let documentToken = 0;

/**
 * The web back button over `win.history`. `schedule` coalesces guard changes of one turn (a chest closing as its
 * story beat opens keeps the one guard); the browser's microtask queue by default.
 */
export function webBack(win: BackWindow, schedule: (fn: () => void) => void = queueMicrotask): BackButton {
  documentToken += 1;
  const token = `${String(Date.now())}-${String(documentToken)}`;
  const listeners = new Set<() => void>();
  const ours = (state: unknown): boolean => isGuard(state) && state[MARK] === token;
  /** Our guard is the current entry. */
  let armed = false;
  /** We stepped back over our guard; the next `popstate` is that step. */
  let dropping = false;
  let want = false;
  let queued = false;

  const sync = (): void => {
    queued = false;
    if (dropping) return;
    if (want && !armed) {
      win.history.pushState(guardState(token), '');
      armed = true;
    } else if (!want && armed) {
      armed = false;
      if (ours(win.history.state)) {
        dropping = true;
        win.history.back();
      }
    }
  };

  const onPop = (): void => {
    if (dropping) {
      dropping = false;
      sync();
      return;
    }
    if (!armed || ours(win.history.state)) return;
    // The player stepped back off our guard: that is the back press.
    armed = false;
    for (const cb of [...listeners]) cb();
    if (!queued) sync();
  };
  win.addEventListener('popstate', onPop);
  // A guard left by an old document (a reload with a window open): step off it, as if its window had closed.
  if (isGuard(win.history.state)) {
    dropping = true;
    win.history.back();
  }

  return {
    onBack(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    guard(on) {
      want = on;
      if (queued) return;
      queued = true;
      schedule(sync);
    },
  };
}

let app: BackButton | null = null;

/** The page's back button (one per document: one popstate listener, one guard). */
export function appBackButton(): BackButton {
  app ??= webBack(window);
  return app;
}
