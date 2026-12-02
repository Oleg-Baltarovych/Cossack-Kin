// A confirmation window of the settings page (UI-12, SPEC §9.5 / §10.5, Q13): the import's summary, the reset's two
// steps. Opened by a press, so it focuses a control of its own — «Скасувати», never the destructive one: Enter or a
// stray tap on the focused button must not import or reset. Rendered out of the sheet into GameUi's window host
// (ui/pageWindow.ts: the HUD and the sheet go inert, the focus returns to the opener when the last one closes); Esc and
// «Назад» cancel it (the back stack); the return window or the save notice coming over it cancel it too.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../backStack.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useText } from '../hooks/useText.ts';
import { usePageWindow } from '../pageWindow.ts';
import modal from './ReturnModal.module.css';
import styles from './SettingsPage.module.css';

export interface ConfirmWindowProps {
  readonly title: string;
  readonly children: ReactNode;
  /** The action's own name («Так, імпортувати»): the window names what it does. */
  readonly confirm: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** The action is running: both buttons wait (the transfer would refuse a second one as `busy`). */
  readonly pending?: boolean;
}

export function ConfirmWindow({ title, children, confirm, onConfirm, onCancel, pending = false }: ConfirmWindowProps) {
  const { t } = useText();
  const titleId = useId();
  const bodyId = useId();
  const boxRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { host, blocked } = usePageWindow(true);
  useBackClose(onCancel, !pending);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);
  useEffect(() => {
    if (blocked) onCancel();
  }, [blocked, onCancel]);
  return createPortal(
    <div className={modal.backdrop}>
      <section
        ref={boxRef}
        className={modal.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        aria-busy={pending}
        onKeyDown={(e) => {
          if (boxRef.current) trapTab(e, boxRef.current);
        }}
      >
        <h2 id={titleId} className={modal.title}>
          {title}
        </h2>
        <div id={bodyId} className={[modal.body, modal.scroll].join(' ')}>
          {children}
        </div>
        <div className={styles.choices}>
          <button ref={cancelRef} type="button" className={styles.action} disabled={pending} onClick={onCancel}>
            {t('ui.cancel')}
          </button>
          <button type="button" className={styles.action} disabled={pending} onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </section>
    </div>,
    host,
  );
}
