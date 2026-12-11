// Screens shown instead of the game, outside any store (so in the default language): the game is open in another
// tab (platform/singleTab.ts), it failed to start (main.tsx — a blank page would hide what happened), or the code that
// reads the save did not load (ADR 023, boot state `unavailable`: no game, nothing written; a retry reloads the page).
import { START } from '../../content/economy.ts';
import { t } from '../../i18n/index.ts';
import styles from './ReturnModal.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

type ScreenKind = 'tab.elsewhere' | 'start.error' | 'boot.saveCode';

function Screen({ kind, onRetry }: { kind: ScreenKind; onRetry?: () => void }) {
  return (
    <div className={styles.backdrop}>
      <section className={styles.dialog} role="alertdialog" aria-labelledby="screen-title">
        <WindowArt />
        <WindowTitle id="screen-title">{t(START.lang, `${kind}.title`)}</WindowTitle>
        <div className={styles.body}>
          <p>{t(START.lang, `${kind}.body`)}</p>
        </div>
        {onRetry && (
          <div className={styles.actions}>
            <button type="button" className={styles.lead} onClick={onRetry}>
              {t(START.lang, `${kind}.retry`)}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export function OtherTab() {
  return <Screen kind="tab.elsewhere" />;
}

export function StartError() {
  return <Screen kind="start.error" />;
}

/** «Спробувати ще» reloads: a failed module import stays failed in this page (the module map keeps the error). */
export function SaveCodeError({
  reload = () => {
    window.location.reload();
  },
}: {
  reload?: () => void;
}) {
  return <Screen kind="boot.saveCode" onRetry={reload} />;
}
