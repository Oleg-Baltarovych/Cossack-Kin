// The system back (SPEC §6.7/§9.4, Q14; plan M4.5 UI-04): Android's back button or gesture and the browser's Back
// close the game's topmost window (ui/backStack.ts decides what that is). The web build has no back event, only
// history: while something is open, one guard entry (the same URL, marked as ours) sits on top, and its `popstate`
// is the back press. With nothing open there is no guard and the browser behaves as usual — the game never traps
// the player on the page. On the phone main.tsx puts Android's own button here instead (nativeBack.ts, M9-04).
//
// Traps: `history.back()` (dropping the guard when the last window closed by its own button) moves later and fires a
// `popstate` that is ours, not the player's; a window may open before it arrives. A reload (or a restored session)
// with a window open starts on the old document's guard entry: the page only cleans it and never steps off it — one Back
// press then closes nothing. The step cannot be trusted there: reloaded right after a window closed, a busy Chromium gives
// the page's own entry the guard's old state, and the step left the game (M6-17; session storage came back as old, and
// even the Navigation API's index was once wrong).
// A step back whose `popstate` is lost must not leave the guard dead: once history is off every guard, `DROP_WAIT_MS`
// later or at the next `guard(true)`, the page stops waiting. While history still stands on our guard the step may
// only be slow (a busy page) — adopting the guard then would read the late `popstate` as a back press and close a
// window — so the page keeps waiting: a cancelled step costs at most one Back press that closes nothing (that press
// is taken as the step; the page is never left while a window is open).
// Forward onto one of our guard entries adopts it (and drops it again if nothing is open). Safari throws on
// `pushState` past its rate limit: the guard stays unarmed and the next `guard()` retries.

export interface BackButton {
  /** Calls `cb` on each system back press while guarded; returns the unsubscribe. */
  onBack(cb: () => void): () => void;
  /** `true` while the game has something to close: the back press is the game's, not the browser's. */
  guard(on: boolean): void;
}

/** What `webBack` uses of `window` (a fake in tests). */
export interface BackWindow {
  readonly history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'back'>;
  addEventListener(type: 'popstate', listener: () => void): void;
  removeEventListener(type: 'popstate', listener: () => void): void;
}

const MARK = 'ckBack';

/** How long a step back off our guard may take before the page stops waiting for its `popstate` (ms). */
export const DROP_WAIT_MS = 300;

/** Runs `fn` after `ms`; returns the cancel. */
export type Later = (fn: () => void, ms: number) => () => void;

const timeout: Later = (fn, ms) => {
  const id = setTimeout(fn, ms);
  return () => {
    clearTimeout(id);
  };
};

/** This document's guard state: an old document's guard (before a reload) never matches. */
function guardState(token: string): Readonly<Record<string, string>> {
  return { [MARK]: token };
}

function isGuard(state: unknown): state is Readonly<Record<string, unknown>> {
  return typeof state === 'object' && state !== null && !Array.isArray(state) && MARK in state;
}

let documentToken = 0;

/**
 * The web back button over `win.history`. `schedule` coalesces guard changes of one turn (a chest closing as its
 * story beat opens keeps the one guard); the browser's microtask queue by default. `later` is the step-back safety
 * valve's timer.
 */
export function webBack(
  win: BackWindow,
  schedule: (fn: () => void) => void = queueMicrotask,
  later: Later = timeout,
): BackButton {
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
  let stopWaiting: (() => void) | null = null;

  const stepBack = (): void => {
    dropping = true;
    win.history.back();
    stopWaiting = later(() => {
      stopWaiting = null;
      // History moved but no popstate came: stop waiting. Still on a guard: the step may be slow — keep waiting.
      if (!dropping || isGuard(win.history.state)) return;
      dropping = false;
      sync();
    }, DROP_WAIT_MS);
  };

  const stepped = (): void => {
    dropping = false;
    stopWaiting?.();
    stopWaiting = null;
  };

  function sync(): void {
    queued = false;
    if (dropping) return;
    if (want && !armed) {
      try {
        win.history.pushState(guardState(token), '');
        armed = true;
      } catch {
        // Safari's pushState rate limit (SecurityError): stay unarmed; the next guard() retries.
      }
    } else if (!want && armed) {
      armed = false;
      if (ours(win.history.state)) stepBack();
    }
  }

  const onPop = (): void => {
    if (dropping) {
      stepped();
      sync();
      return;
    }
    if (ours(win.history.state)) {
      // Forward onto one of our guards: adopt it, and step off it again if nothing is open.
      if (!armed) {
        armed = true;
        sync();
      }
      return;
    }
    if (!armed) return;
    // The player stepped back off our guard: that is the back press.
    armed = false;
    for (const cb of [...listeners]) cb();
    if (!queued) sync();
  };
  win.addEventListener('popstate', onPop);
  // A guard's state left by an old document (a reload): a plain entry from now on.
  if (isGuard(win.history.state)) win.history.replaceState(null, '');

  return {
    onBack(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    guard(on) {
      want = on;
      // The step back is done (history is off every guard) but its popstate never came: stop waiting for it.
      if (on && dropping && !isGuard(win.history.state)) stepped();
      if (queued) return;
      queued = true;
      schedule(sync);
    },
  };
}

let app: BackButton | null = null;

/** The phone's own button instead of the browser's (main.tsx, before anything asks for it). */
export function useBackButton(button: BackButton): void {
  app = button;
}

/** The page's back button (one per document: one popstate listener, one guard). */
export function appBackButton(): BackButton {
  app ??= webBack(window);
  return app;
}
