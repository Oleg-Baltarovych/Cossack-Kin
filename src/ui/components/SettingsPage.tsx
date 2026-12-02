// «Ще › Налаштування» (plan M4.5 UI-11 → UI-12, SPEC §10.5): a lazy page of the «Ще» menu; the HUD's gear leads here.
// UI-11 moves the existing language switch and the offline limit («Поки тебе немає», a tap opens its sources, M4-14)
// in; UI-12 builds the whole page (number format, motion, larger text, vibration, volumes, save transfer, reset). Its
// region takes the focus on the gear's lead (`data-target`).
import { useRef, useState } from 'react';
import { modifierBreakdown } from '../../core/culture-selectors.ts';
import { LANGS, type GameState, type Lang } from '../../core/state.ts';
import { langLoaded, loadLang } from '../../i18n/index.ts';
import { useAct, useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { useOpenSources } from '../sources.ts';
import styles from './SettingsPage.module.css';

/** The offline limit the game uses now (seconds), from the breakdown's own fold. */
const selectOfflineCap = (s: GameState): number => modifierBreakdown(s, 'offlineCapSec').value;

/** «Поки тебе немає»: the offline limit, a tap opens its sources (M4-14, SPEC §3.5 «Подача»). */
function OfflineLimit() {
  const { t, dur } = useText();
  const open = useOpenSources();
  const cap = useGame(selectOfflineCap);
  const what = t('ui.sources.field.offlineCapSec');
  return (
    <div className={styles.block} role="group" aria-label={t('ui.offline.title')}>
      <h3 className={styles.title}>{t('ui.offline.title')}</h3>
      <p className={styles.fact}>
        <span>{what}</span>
        <button
          type="button"
          className={styles.value}
          data-chip=""
          aria-label={t('ui.sources.label', { what, value: dur(cap) })}
          onClick={() => {
            open('offlineCapSec');
          }}
        >
          {dur(cap)}
        </button>
      </p>
    </div>
  );
}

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
      <OfflineLimit />
    </section>
  );
}
