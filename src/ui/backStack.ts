// One stack of closers for Esc and «Назад» (SPEC §6.7 Q14; plan M4.5 UI-04). A window registers its closer where its
// Esc used to be (`useBackClose`); Esc and the system back both close only the topmost one, so a window over the
// sheet never also collapses the sheet (the M4-14 Esc bugs). With nothing on the stack Esc is left to the page (the
// sheet collapses on it) and the browser's Back is the browser's (platform/back.ts keeps no guard then).
// Contract: a closer must unmount (or stop registering) its window — `back` pops the entry before it runs the closer,
// so a window that stays open after its closer is no longer on the stack. Held Esc (key auto-repeat) closes nothing:
// one press, one window (the return window's Esc is «Забрати»).
import { useEffect, useRef } from 'react';
import { appBackButton, type BackButton } from '../platform/back.ts';

export interface BackStack {
  /** Puts a closer on top; returns its removal (a no-op once it ran or was removed). */
  push(close: () => void): () => void;
  /** Takes the top closer off and runs it; `false` if nothing was open. */
  back(): boolean;
  size(): number;
  /** Called after each change of the stack; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

export function createBackStack(): BackStack {
  // Each entry is its own object: the same closer may be pushed twice and removed once.
  const entries: { readonly close: () => void }[] = [];
  const listeners = new Set<() => void>();
  // Every listener hears every change: one that throws is reported apart and never skips the rest.
  const changed = (): void => {
    for (const l of [...listeners]) {
      try {
        l();
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };
  return {
    push(close) {
      const entry = { close };
      entries.push(entry);
      changed();
      return () => {
        const i = entries.indexOf(entry);
        if (i < 0) return;
        entries.splice(i, 1);
        changed();
      };
    },
    back() {
      const top = entries.pop();
      if (!top) return false;
      changed();
      top.close();
      return true;
    },
    size: () => entries.length,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Esc on `target` closes the top window, in the capture phase — before any window or sheet listener — and is then
 * taken from the page. Returns the stop function.
 */
export function closeOnEscape(stack: BackStack, target: EventTarget): () => void {
  const onKey = (e: Event): void => {
    if (!(e instanceof KeyboardEvent) || e.key !== 'Escape' || e.defaultPrevented) return;
    // A held key: swallowed while a window is open, never a second close.
    if (e.repeat) {
      if (stack.size() > 0) e.preventDefault();
      return;
    }
    if (stack.back()) e.preventDefault();
  };
  target.addEventListener('keydown', onKey, true);
  return () => {
    target.removeEventListener('keydown', onKey, true);
  };
}

/** The system back closes the top window; the back press is guarded only while the stack is not empty. */
export function connectBackButton(stack: BackStack, button: BackButton): () => void {
  const follow = (): void => {
    button.guard(stack.size() > 0);
  };
  follow();
  const offStack = stack.subscribe(follow);
  const offBack = button.onBack(() => {
    stack.back();
  });
  return () => {
    offStack();
    offBack();
    button.guard(false);
  };
}

let app: BackStack | null = null;

/** The page's stack; Esc on the window closes its top from the first use on. */
export function appBackStack(): BackStack {
  if (!app) {
    app = createBackStack();
    closeOnEscape(app, window);
  }
  return app;
}

/** The game's windows answer the system back (GameUi, while the game UI is up). */
export function connectAppBack(): () => void {
  return connectBackButton(appBackStack(), appBackButton());
}

/**
 * A window's Esc and «Назад»: while `open`, `close` sits on the page's stack (the latest `close` runs; the place in the
 * stack is kept from when it opened). `held`: a press is swallowed and the window stays on top (its action is running).
 */
export function useBackClose(close: () => void, open = true, held = false): void {
  const latest = useRef(close);
  const hold = useRef(held);
  useEffect(() => {
    latest.current = close;
    hold.current = held;
  });
  useEffect(() => {
    if (!open) return undefined;
    let remove = (): void => undefined;
    const push = (): void => {
      remove = appBackStack().push(() => {
        // Held (UI-12: the window's import or reset is running): the press is taken and nothing closes — not this
        // window, and not the page under it. The entry goes back on top at once (`back` popped it).
        if (hold.current) push();
        else latest.current();
      });
    };
    push();
    return () => {
      remove();
    };
  }, [open]);
}
