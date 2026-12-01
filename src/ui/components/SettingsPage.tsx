// «Ще › Налаштування» (plan M4.5 UI-11 → UI-12, SPEC §10.5): a lazy page of the «Ще» menu; the HUD's gear leads here.
// UI-11 moves the existing language switch in; UI-12 builds the whole page (number format, motion, larger text,
// vibration, volumes, save transfer, reset). Its region takes the focus on the gear's lead (`data-target`).
import { useRef, useState } from 'react';
import { LANGS, type Lang } from '../../core/state.ts';
import { langLoaded, loadLang } from '../../i18n/index.ts';
import { useAct } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import styles from './SettingsPage.module.css';

export function SettingsPage() {
  const { t, lang } = useText();
  const act = useAct();
  // A language is set only once its table is here (en is its own chunk): never a half-translated frame. While it
  // loads the last tap wins; if it fails the language stays as it is, a line says so (a stale deploy also reloads once,
  // platform/chunkReload.ts) and the next tap tries again. A table that arrives after the page unmounted still sets
  // the language: the player asked for it (the store outlives the component; the status update is then a no-op).
  const chosen = useRef<Lang>(lang);
  const [failed, setFailed] = useState(false);
  const choose = (l: Lang): void => {
    chosen.current = l;
    setFailed(false);
    if (langLoaded(l)) {
      act({ type: 'setSettings', lang: l });
      return;
    }
    loadLang(l).then(
      () => {
        if (chosen.current === l) act({ type: 'setSettings', lang: l });
      },
      (error: unknown) => {
        console.warn('language %s failed to load', l, error);
        if (chosen.current === l) setFailed(true);
      },
    );
  };
  return (
    <section
      className={styles.settings}
      data-target="settings"
      data-page="settings"
      tabIndex={-1}
      aria-label={t('ui.settings.title')}
    >
      <h3 className={styles.title}>{t('ui.settings.lang')}</h3>
      <div className={styles.modes} role="group" aria-label={t('ui.settings.lang')}>
        {LANGS.map((l) => (
          <button
            key={l}
            type="button"
            className={styles.mode}
            lang={l}
            aria-pressed={l === lang}
            onClick={() => {
              choose(l);
            }}
          >
            {t(`lang.${l}`)}
          </button>
        ))}
      </div>
      <p className={styles.langStatus} role="status">
        {failed ? t('ui.settings.langFailed') : null}
      </p>
    </section>
  );
}
