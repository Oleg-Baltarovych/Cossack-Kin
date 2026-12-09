// The view of a land of the kin (plan M5-19, SPEC §3.6, Q8), its own lazy chunk: a board at the foot of the screen
// over the world of the land left behind — its name, «як у день Розквіту», and «Повернутися», which brings the
// current land back. Only looking: the world under it takes no economy taps (GameUi gives the view world to nobody
// that acts), the HUD is muted and the sheet hidden. «Повернутися» takes the focus at once; Esc and the system back
// press it; the focus goes back to the «Подивитися» that opened the view.
import '../../i18n/areas/prestige.ts';
import { useEffect, useRef, type CSSProperties } from 'react';
import { landOf } from '../../content/lands.ts';
import { useBackClose } from '../backStack.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { ViewedLand } from '../landView.ts';
import windows from './ReturnModal.module.css';
import { WindowArt } from './WindowChrome.tsx';

// What the viewed world reads: in this chunk too, so a view fetches one chunk (App.tsx's world start).
export { viewGame } from '../landViewGame.ts';

// The board's own lines, set inline (CSSOM, allowed by the CSP): a sheet of its own would be one more file the start
// chunk names among the chunk's dependencies (the start budget, M5-19). Colours are skin roles, sizes `--px`.
const TITLE: CSSProperties = {
  margin: 0,
  fontSize: 'var(--font-m)',
  fontWeight: 'normal',
  lineHeight: 1.2,
  color: 'var(--ui-title)',
  textAlign: 'center',
};
const NOTE: CSSProperties = {
  margin: '0 0 calc(4 * var(--px))',
  lineHeight: 1.5,
  color: 'var(--ui-desc)',
  textAlign: 'center',
};
const BAR: CSSProperties = { gap: 'calc(4 * var(--px))' };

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
    <section className={windows.dialog} style={BAR} aria-labelledby="land-view-title" data-land-view={land}>
      <WindowArt />
      <h2 id="land-view-title" style={TITLE}>
        {t('kray.land.heading', { name: t(def.nameKey), n: def.number })}
      </h2>
      <p id="land-view-note" style={NOTE}>
        {t('kray.view.note')}
      </p>
      <button ref={back} type="button" className={windows.dismiss} aria-describedby="land-view-note" onClick={onClose}>
        {t('kray.view.back')}
      </button>
    </section>
  );
}
