// A window a «Ще» page opens (UI-12: the settings page's import and reset confirmations). The page lives in the sheet,
// which GameUi makes inert while any window is open, so the window is portaled out of it into GameUi's host, and the
// page tells GameUi it is open: the HUD and the sheet go inert, the focus comes back to the opener when it closes
// (`useDialogFocus`), story beats wait. `blocked`: a window of the game's own came over it (the return window after an
// absence) — the page closes its window then. Small and start-chunk safe: the pages that use it are lazy.
import { createContext, useContext, useEffect } from 'react';

export interface PageWindowHost {
  /** Where the window renders (GameUi's layer above the sheet); null before GameUi mounted it. */
  readonly host: HTMLElement | null;
  /** A page window opened (true) or closed (false). */
  readonly report: (open: boolean) => void;
  /** A game window (return, save notice) is up: a page window must close. */
  readonly blocked: boolean;
}

/** Outside GameUi (unit tests of a lone page): the window renders into the body and reports to no one. */
export const PageWindowContext = createContext<PageWindowHost>({
  host: null,
  report: () => undefined,
  blocked: false,
});

/** Reports `open` to GameUi while the page shows a window; returns where to portal it and whether it must close. */
export function usePageWindow(open: boolean): { readonly host: HTMLElement; readonly blocked: boolean } {
  const ctx = useContext(PageWindowContext);
  const { report } = ctx;
  useEffect(() => {
    if (!open) return undefined;
    report(true);
    return () => {
      report(false);
    };
  }, [open, report]);
  return { host: ctx.host ?? document.body, blocked: ctx.blocked };
}
