// What happened to the save (SPEC §9.5, rules/save.md: loading never fails silently): a damaged copy was replaced by
// the other one, both were damaged (a new game), or the save is from a newer game (update; nothing is saved). Shares
// the return window's look (ReturnModal.module.css).
import { useId } from 'react';
import type { BootNotice as Notice } from '../../platform/saves.ts';
import { useBackClose } from '../backStack.ts';
import { useText } from '../hooks/useText.ts';
import styles from './ReturnModal.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

export function BootNotice({ notice, onClose }: { notice: Exclude<Notice, 'none'> | 'none'; onClose: () => void }) {
  const { t } = useText();
  const titleId = useId();
  const bodyId = useId();
  // Esc and «Назад» read it as «Гаразд» (UI-04).
  useBackClose(onClose, notice !== 'none');
  if (notice === 'none') return null;
  return (
    <div className={styles.backdrop}>
      <section
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
      >
        <WindowArt />
        <WindowTitle id={titleId}>{t(`boot.${notice}.title`)}</WindowTitle>
        <div id={bodyId} className={styles.body}>
          <p>{t(`boot.${notice}.body`)}</p>
        </div>
        {/* The only control: focused so Enter closes it. It only dismisses — a raised control, not gold (ADR 014). */}
        <button type="button" className={styles.dismiss} autoFocus onClick={onClose}>
          {t('boot.ok')}
        </button>
      </section>
    </div>
  );
}
