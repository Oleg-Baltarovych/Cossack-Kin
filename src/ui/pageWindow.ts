// A window a «Ще» page opens (UI-12: the settings page's import and reset confirmations). The page lives in the sheet,
// which GameUi makes inert while any window is open, so the window is portaled out of it into GameUi's host, and the
// page tells GameUi it is open: the HUD and the sheet go inert, the focus comes back to the opener when it closes
// (`useDialogFocus`), story beats wait. `blocked`: a window of the game's own came over it (the return window after an
// absence) — the page closes its window then. `shown`: GameUi has counted it and noted the opener; a window focuses its
// own control only from then on — the report is a passive effect, so a window that focused itself at mount made its own
// button the opener noted, gone on close (UI-16). Small and start-chunk safe: the pages that use it are lazy.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export interface PageWindowHost {
  /** Where the window renders (GameUi's layer above the sheet); null before GameUi mounted it. */
  readonly host: HTMLElement | null;
  /** A page window opened (true) or closed (false); GameUi counts them (`usePageWindowCount`). */
  readonly report: (open: boolean) => void;
  /** A game window (return, save notice) is up: a page window must close. */
  readonly blocked: boolean;
  /** GameUi shows a page window: the rest is inert and the opener noted — the window may take the focus now. */
  readonly shown: boolean;
}

/** Outside GameUi (unit tests of a lone page): the window renders into the body and reports to no one. */
export const PageWindowContext = createContext<PageWindowHost>({
  host: null,
  report: () => undefined,
  blocked: false,
  shown: true,
});

/**
 * Reports `open` to GameUi while the page shows a window; returns where to portal it, whether it must close and whether
 * GameUi shows it yet (focus the window's control only once `shown`).
 */
export function usePageWindow(open: boolean): {
  readonly host: HTMLElement;
  readonly blocked: boolean;
  readonly shown: boolean;
} {
  const ctx = useContext(PageWindowContext);
  const { report } = ctx;
  useEffect(() => {
    if (!open) return undefined;
    report(true);
    return () => {
      report(false);
    };
  }, [open, report]);
  return { host: ctx.host ?? document.body, blocked: ctx.blocked, shown: ctx.shown };
}

/**
 * GameUi's side: how many page windows are open. A count, not a flag — two may overlap for a moment (one closing as
 * the next opens, or a window over another), and the HUD and the sheet stay inert until the last one closes.
 */
export function usePageWindowCount(): { readonly open: boolean; readonly report: (open: boolean) => void } {
  const [count, setCount] = useState(0);
  const report = useCallback((open: boolean) => {
    setCount((c) => c + (open ? 1 : -1));
  }, []);
  return { open: count > 0, report };
}
