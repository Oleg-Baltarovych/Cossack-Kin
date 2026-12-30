// The view of a land of the kin (plan M5-19, SPEC §3.6, Q8), its own lazy chunk: a board at the foot of the screen
// over the world of the land left behind (under a warm vignette, M5-21) — its name, «як у день Розквіту», and
// «Повернутися», which brings the current land back. Only looking: the world under it takes no economy taps (GameUi
// gives the view world to nobody that acts), the HUD is muted and the sheet hidden. «Повернутися» takes the focus at once; Esc and the system back
// press it; the focus goes back to the «Подивитися» that opened the view.
import '../../i18n/areas/prestige.ts';
import { useEffect, useRef, type CSSProperties } from 'react';
import { landOf } from '../../content/lands.ts';
import { useBackClose } from '../backStack.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { ViewedLand } from '../landView.ts';
import windows from './ReturnModal.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

// What the viewed world reads: in this chunk too, so a view fetches one chunk (App.tsx's world start).
export { viewGame } from '../landViewGame.ts';

// The board's note and gap, set inline (CSSOM, allowed by the CSP): a sheet of its own would be one more file the start
// chunk names among the chunk's dependencies (the start budget, M5-19). Colours are skin roles, sizes `--px`.
const NOTE: CSSProperties = {
  margin: '0 0 calc(4 * var(--px))',
  lineHeight: 1.5,
  color: 'var(--ui-desc)',
  textAlign: 'center',
};
const BAR: CSSProperties = { gap: 'calc(4 * var(--px))' };
// A vignette over the viewed world (M5-21 #19, art-director M5-19): the edges sink into the night blue of the scrim —
// a memory, not the land of now. Static, no sepia, no filter on the world; it lets every tap through (pan, zoom) and
// lies under the board. One whole-screen box in the slot (the slot is its containing block). The ellipse is a little
// narrower than the screen and its centre a little high (the board covers the foot); clear to half its radius, then
// the scrim up to `--view-vignette` (global.css: 60 % by day, 45 % at night).
const VIGNETTE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  background:
    'radial-gradient(ellipse 80% 70% at 50% 45%, transparent 50%, color-mix(in srgb, var(--ui-scrim) var(--view-vignette), transparent) 100%)',
};

export interface LandViewProps extends ViewedLand {
  /** A window opened on its own (a return, a beat): the view ends, the player is wanted in his land. */
  readonly ended: boolean;
  readonly onClose: () => void;
}

export function LandView({ land, opener, ended, onClose }: LandViewProps) {
  const { t } = useText();
  const back = useRef<HTMLButtonElement>(null);
  useBackClose(onClose);
  // The land is still a land of the kin (M5-19 review): a move or an import without it ends the view, as for good.
  const kin = useGame((s) => s.completedVillages.some((c) => c.id === land));
  useEffect(() => {
    if (ended || !kin) onClose();
  }, [ended, kin, onClose]);
  useEffect(() => {
    back.current?.focus();
    // Unmounted when the view ends: the focus goes back to the button that opened it — unless a window ended the view
    // (the layer under it stays inert): the window keeps its own.
    return () => {
      if (opener.isConnected && !opener.closest('[inert]')) opener.focus();
    };
  }, [opener]);
  const def = landOf(land);
  return (
    <>
      <div aria-hidden="true" style={VIGNETTE} data-land-view-vignette="" />
      <section className={windows.dialog} style={BAR} aria-labelledby="land-view-title" data-land-view={land}>
        <WindowArt />
        <WindowTitle id="land-view-title">
          {t('kray.land.heading', { name: t(def.nameKey), n: def.number })}
        </WindowTitle>
        <p id="land-view-note" style={NOTE}>
          {t('kray.view.note')}
        </p>
        <button
          ref={back}
          type="button"
          className={windows.dismiss}
          aria-describedby="land-view-title land-view-note"
          onClick={onClose}
        >
          {t('kray.view.back')}
        </button>
      </section>
    </>
  );
}
