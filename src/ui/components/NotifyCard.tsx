// «Сповіщати?» (ADR 027, M6-12; SPEC §3.9): the game's own question, once, after the first raid's loot is claimed — before any
// system prompt, which only «Так» opens. «Ні», Esc and «Назад» are a no for good: the switch in «Налаштування» changes
// it. It opens on its own, so the window takes the focus, not a button; neither answer buys or claims — wood, no gold
// (ADR 014). It ships in the raid chest's chunk (ui/raidChunks.ts), which is loaded once the world is up.
import '../../i18n/areas/notify.ts';
import { useEffect, useId, useRef, useState } from 'react';
import { askNotify, NOTIFY_RULES, type NotifyHost } from '../askNotify.ts';
import { useBackClose } from '../backStack.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useText } from '../hooks/useText.ts';
import { appPrefs } from '../prefs.ts';
import styles from './ReturnModal.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

export interface NotifyCardProps {
  readonly notifier: NotifyHost;
  /** Answered, or the service did not load (the question then comes again in the next session). */
  readonly onClose: () => void;
}

export function NotifyCard({ notifier, onClose }: NotifyCardProps) {
  const { t } = useText();
  const titleId = useId();
  const bodyId = useId();
  const boxRef = useRef<HTMLElement>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    boxRef.current?.focus();
  }, []);
  const no = (): void => {
    appPrefs().set({ notify: 'off' });
    onClose();
  };
  const yes = (): void => {
    if (asking) return;
    setAsking(true);
    askNotify(notifier)
      .catch((error: unknown) => {
        console.warn('notifications: the system could not be asked', error);
      })
      .finally(onClose);
  };
  // While the system's prompt is up the card waits under it.
  useBackClose(no, true, asking);
  return (
    <div className={styles.backdrop}>
      <section
        ref={boxRef}
        tabIndex={-1}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        aria-busy={asking}
        onKeyDown={(e) => {
          if (boxRef.current) trapTab(e, boxRef.current);
        }}
      >
        <WindowArt />
        <WindowTitle id={titleId}>{t('ui.notify.title')}</WindowTitle>
        <div id={bodyId} className={[styles.body, styles.scroll].join(' ')}>
          <p>{t('ui.notify.body')}</p>
          <p className={styles.fact}>{t('ui.notify.rules', NOTIFY_RULES)}</p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.dismiss}
            aria-disabled={asking || undefined}
            onClick={asking ? undefined : no}
          >
            {t('ui.notify.no')}
          </button>
          <button type="button" className={styles.lead} aria-disabled={asking || undefined} onClick={yes}>
            {t('ui.notify.yes')}
          </button>
        </div>
      </section>
    </div>
  );
}
