// A confirmation window of the settings page (UI-12, SPEC §9.5 / §10.5, Q13): the import's summary, the reset's two
// steps; «Край»'s resettling (M5-15) with its summary. Opened by a press, so it focuses a control of its own — «Скасувати», first and never the dangerous one: Enter
// or a stray tap on the focused button must not import or reset. The dangerous button stands last, a little apart
// (art review: filled crimson on the final step, a softer wood one on a step that only leads on). Rendered out of the
// sheet into GameUi's window host (ui/pageWindow.ts: the HUD and the sheet go inert, the focus returns to the opener
// when the last one closes — so it focuses «Скасувати» only once GameUi shows it and has noted the opener); Esc and
// «Назад» cancel it — swallowed while its action runs, so a press then closes neither the window nor the page under it;
// the return window or the save notice coming over it cancel it, unless its action already runs (it closes when that
// ends).
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../backStack.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useText } from '../hooks/useText.ts';
import { usePageWindow } from '../pageWindow.ts';
import modal from './ReturnModal.module.css';
import styles from './SettingsPage.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

const TONE = { final: styles.danger, step: styles.dangerSoft, claim: styles.gold } as const;

export interface ConfirmWindowProps {
  readonly title: string;
  /** What the action does (the warning): the window's accessible description. */
  readonly description: string;
  /** More in the body (the import's summary, the reset's «export first»): not part of the description. */
  readonly children?: ReactNode;
  /** The action's own name («Так, імпортувати»): the window names what it does. */
  readonly confirm: string;
  /**
   * `final`: the step that destroys the game (filled crimson); `step`: one that leads to it (softer); `claim`: an
   * irreversible step that gains (resettling, M5-15) — gold, the one thing the window lets the player take now.
   */
  readonly tone: 'final' | 'step' | 'claim';
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** The action is running: both buttons wait (the transfer would refuse a second one as `busy`). */
  readonly pending?: boolean;
}

export function ConfirmWindow({
  title,
  description,
  children,
  confirm,
  tone,
  onConfirm,
  onCancel,
  pending = false,
}: ConfirmWindowProps) {
  const { t } = useText();
  const titleId = useId();
  const descId = useId();
  const boxRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { host, blocked, shown } = usePageWindow(true);
  useBackClose(onCancel, true, pending);
  // Only once GameUi shows it (a passive effect of the commit that noted the opener): focused earlier, «Скасувати»
  // itself would be the opener noted, and the focus would fall to the body on close (UI-16). Once per window.
  const focused = useRef(false);
  useEffect(() => {
    if (!shown || focused.current) return;
    focused.current = true;
    cancelRef.current?.focus();
  }, [shown]);
  useEffect(() => {
    if (blocked && !pending) onCancel();
  }, [blocked, pending, onCancel]);
  return createPortal(
    <div className={modal.backdrop}>
      <section
        ref={boxRef}
        className={modal.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        aria-busy={pending}
        onKeyDown={(e) => {
          if (boxRef.current) trapTab(e, boxRef.current);
        }}
      >
        <WindowArt />
        <WindowTitle id={titleId}>{title}</WindowTitle>
        <div className={[modal.body, modal.scroll].join(' ')}>
          <p id={descId}>{description}</p>
          {children}
        </div>
        <div className={styles.choices}>
          <button ref={cancelRef} type="button" className={styles.action} disabled={pending} onClick={onCancel}>
            {t('ui.cancel')}
          </button>
          <button
            type="button"
            className={[styles.action, TONE[tone]].join(' ')}
            disabled={pending}
            onClick={onConfirm}
          >
            {confirm}
          </button>
        </div>
      </section>
    </div>,
    host,
  );
}
