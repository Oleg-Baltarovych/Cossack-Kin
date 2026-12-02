// Screens shown instead of the game, outside any store (so in the default language): the game is open in another
// tab (platform/singleTab.ts), or it failed to start (main.tsx — a blank page would hide what happened).
import { START } from '../../content/economy.ts';
import { t } from '../../i18n/index.ts';
import styles from './ReturnModal.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

function Screen({ kind }: { kind: 'tab.elsewhere' | 'start.error' }) {
  return (
    <div className={styles.backdrop}>
      <section className={styles.dialog} role="alertdialog" aria-labelledby="screen-title">
        <WindowArt />
        <WindowTitle id="screen-title">{t(START.lang, `${kind}.title`)}</WindowTitle>
        <div className={styles.body}>
          <p>{t(START.lang, `${kind}.body`)}</p>
        </div>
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
