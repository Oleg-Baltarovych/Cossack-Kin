// «Збереження не відкривається» (ADR 024, SPEC §9.5, plan M8-04b): the game found a whole save it cannot open (a
// migration or the gate said no — most likely our bug), or one from a newer game («Онови гру», M9-03). No game runs and nothing is written; this lazy chunk
// (`save-refused`, main.tsx) offers three ways out: «Зберегти копію» (the refused text in the export format, a `.txt`
// download — a bug report today, an import tomorrow), «Спробувати ще» (reload: after an update the save loads), and
// «Почати заново» → one confirmation → both slots kept as `ck.save_refused_a/b`, read back, only then removed → reload
// (a failed copy removes nothing and offers «Почати без копії»). Outside any store: the start language (uk), like the
// other boot screens — the save's own language is untrusted.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { START } from '../../content/economy.ts';
import { exportRaw } from '../../core/save/export.ts';
import { t as text } from '../../i18n/index.ts';
import '../../i18n/areas/saveRefused.ts';
import type { RefusedBoot } from '../../platform/saves.ts';
import { refusedFileName, startAnew as startAnewIn } from '../../platform/refusedSave.ts';
import { saveTextFile } from '../download.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import modal from './ReturnModal.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

const t = (key: string): string => text(START.lang, key);

// The confirmation windows' look (keep in step with SettingsPage.module.css `.choices`, `.danger`, `.dangerSoft`, which
// point back here) as CSSOM styles over the
// start sheet's `lead` control: an own CSS module or the settings sheet would cost the start its chunk names
// (ui.md, `__vite__mapDeps`). «Скасувати» first, the dangerous button last and 4 px apart.
const CHOICES: CSSProperties = { flex: 'none', display: 'flex', flexDirection: 'column', gap: 'calc(4 * var(--px))' };
const LAST: CSSProperties = { marginTop: 'calc(4 * var(--px))' };
/** A step that leads to the destructive one: a card's face, crimson words. */
const LEADS_ON: CSSProperties = { ...LAST, color: 'var(--ui-danger-soft-text)', background: 'var(--ui-card)' };
/** The final destructive step: filled crimson, lit top-left, shaded bottom-right, cream words. */
const DANGER: CSSProperties = {
  ...LAST,
  color: 'var(--ui-danger-text)',
  background: 'var(--ui-danger)',
  boxShadow:
    'inset var(--px) var(--px) 0 var(--ui-danger-hi), inset calc(-2 * var(--px)) calc(-2 * var(--px)) 0 var(--ui-danger-lo)',
};
const STATUS: CSSProperties = { margin: 0, color: 'var(--ui-name)', lineHeight: 1.5, overflowWrap: 'anywhere' };

type Line = 'exported' | 'exportFailed' | 'copyFailed' | 'eraseFailed' | null;

export interface SaveRefusedProps {
  readonly refused: RefusedBoot;
  /** Tests inject these; the page reloads and starts over in localStorage. */
  readonly reload?: () => void;
  readonly startAnew?: typeof startAnewIn;
}

export function SaveRefused({
  refused,
  reload = () => {
    window.location.reload();
  },
  startAnew = startAnewIn,
}: SaveRefusedProps) {
  const [confirm, setConfirm] = useState(false);
  const [line, setLine] = useState<Line>(null);
  const [pending, setPending] = useState(false);
  const exportRef = useRef<HTMLButtonElement>(null);
  const anewRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLElement>(null);
  /** Where the focus goes when the screen comes back from the confirmation (none: the first showing). */
  const back = useRef(false);

  useEffect(() => {
    if (confirm) cancelRef.current?.focus();
    else (back.current ? anewRef : exportRef).current?.focus();
  }, [confirm]);

  /** Its own words for a save from a newer game: no fault of ours, an update opens it. */
  const said = refused.kind === 'newer' ? 'saveRefused.newer' : 'saveRefused';
  // The refused slot always holds text (chooseSave named it); without it there is nothing to offer, not a failure.
  const saved = refused.raw[refused.slot];
  const onExport = (): void => {
    if (saved === null) return;
    void saveTextFile(exportRaw(saved), refusedFileName(saved)).then((r) => {
      // A closed share sheet: nothing to say, and what the line said before (a failed copy) still stands.
      if (r !== 'cancelled') setLine(r === 'failed' ? 'exportFailed' : 'exported');
    });
  };
  const exportButton = (ref?: typeof exportRef) =>
    saved !== null && (
      <button ref={ref} type="button" className={modal.lead} aria-disabled={pending} onClick={onExport}>
        {t('saveRefused.export')}
      </button>
    );
  // While it runs the buttons stay focusable (`aria-disabled`, not `disabled`: the focus is not dropped to the body).
  const run = (force: boolean): void => {
    if (pending) return;
    setPending(true);
    void startAnew(refused.raw, force).then((r) => {
      if (r === 'done') {
        reload();
        return;
      }
      setPending(false);
      setLine(r === 'storage' ? 'eraseFailed' : r);
      cancelRef.current?.focus();
    });
  };
  const cancel = (): void => {
    if (pending) return;
    back.current = true;
    setLine(null);
    setConfirm(false);
  };
  // Esc closes the confirmation only: on the screen itself there is nothing to close to (no game under it).
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (boxRef.current) trapTab(e, boxRef.current);
    if (e.key === 'Escape' && confirm) cancel();
  };
  // Always in the tree (a live region added with its text is not read), outside the scroller, above the buttons.
  const status = (
    <p role="status" style={STATUS}>
      {line && t(`saveRefused.${line}`)}
    </p>
  );

  return (
    <div className={modal.backdrop}>
      {confirm ? (
        <section
          key="confirm"
          ref={boxRef}
          className={modal.dialog}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="refused-confirm-title"
          aria-describedby="refused-confirm-body"
          aria-busy={pending}
          onKeyDown={onKeyDown}
        >
          <WindowArt />
          <WindowTitle id="refused-confirm-title">{t('saveRefused.confirm.title')}</WindowTitle>
          <div className={[modal.body, modal.scroll].join(' ')}>
            <p id="refused-confirm-body">{t('saveRefused.confirm.body')}</p>
          </div>
          {status}
          <div style={CHOICES}>
            <button ref={cancelRef} type="button" className={modal.lead} aria-disabled={pending} onClick={cancel}>
              {t('saveRefused.confirm.cancel')}
            </button>
            {line === 'copyFailed' && exportButton()}
            <button
              type="button"
              className={modal.lead}
              style={DANGER}
              aria-disabled={pending}
              onClick={() => {
                run(line === 'copyFailed');
              }}
            >
              {t(line === 'copyFailed' ? 'saveRefused.okNoCopy' : 'saveRefused.confirm.ok')}
            </button>
          </div>
        </section>
      ) : (
        <section
          key="screen"
          ref={boxRef}
          className={modal.dialog}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="refused-title"
          aria-describedby="refused-body"
          onKeyDown={onKeyDown}
        >
          <WindowArt />
          <WindowTitle id="refused-title">{t(`${said}.title`)}</WindowTitle>
          <div className={[modal.body, modal.scroll].join(' ')}>
            <p id="refused-body">{t(`${said}.body`)}</p>
          </div>
          {status}
          <div style={CHOICES}>
            {exportButton(exportRef)}
            <button type="button" className={modal.lead} onClick={reload}>
              {t('saveRefused.retry')}
            </button>
            <button
              ref={anewRef}
              type="button"
              className={modal.lead}
              style={LEADS_ON}
              onClick={() => {
                setLine(null);
                setConfirm(true);
              }}
            >
              {t('saveRefused.startAnew')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
