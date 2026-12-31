// «Збереження» and «Скинути прогрес» on the settings page (UI-12; SPEC §9.5, Q3/Q12/Q13). Everything goes through
// `platform/transfer.ts` (this chunk only): export = the base64 envelope, «Копіювати» (Clipboard API) first, «Зберегти
// файлом» as a `.txt` through `ui/download.ts` (the browser's download, the phone's share sheet); import = a
// pasted text or an opened file → the decode check → one confirmation window with the summary (land, ducats, when it
// was played; a save «from the future» is flagged — it freezes income until then) → the import. Reset = window 1 (the
// warning and «export first») → window 2 naming the action, no timer. A refusal is its reason as text and changes
// nothing; with saving off (unreadable storage) import and reset are disabled and say why. While an
// action runs its buttons wait (`busy` in the transfer is the guard, this is the UX). «Відкладене збереження» (ADR
// 024): while saves the game once refused are kept (`ck.save_refused_*` and their `_prev`), a block offers each as a
// file (the latest played first, dated by its own last play); a reset erases them.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { IMPORT_MAX_CHARS } from '../../core/save/decode.ts';
import { exportRaw } from '../../core/save/export.ts';
import type { GameState } from '../../core/state.ts';
import { loadLang } from '../../i18n/index.ts';
import { loadLandStrings } from '../../i18n/lands.ts';
import { newSeed } from '../../platform/loop.ts';
import { refusedCopies, refusedDate, refusedFileName } from '../../platform/refusedSave.ts';
import type { Saver } from '../../platform/saves.ts';
import {
  createTransfer,
  exportText,
  type ImportSummary,
  type Transfer,
  type TransferRefusal,
} from '../../platform/transfer.ts';
import { useGameHandle } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { saveTextFile, type FileResult } from '../download.ts';
import { useTransferHost } from '../transferHost.ts';
import { ConfirmWindow } from './ConfirmWindow.tsx';
import styles from './SettingsPage.module.css';
import { SectionHeading } from './Rushnyk.tsx';

/** The exported file's name. */
const FILE_NAME = 'cossack-kin-save.txt';
/** Under this many seconds a save reads «щойно». */
const JUST_NOW_SEC = 60;
const MS_PER_SEC = 1000;

/** One transfer per saver: its `busy` guard holds across the page's remounts (an import may outlive the page). */
const transfers = new WeakMap<Saver, Transfer>();

/** What the save section's line says (its live `role=status`). */
type Line = { readonly key: string; readonly params?: Readonly<Record<string, string>> } | null;

type Step =
  | { readonly kind: 'none' }
  | { readonly kind: 'import'; readonly text: string; readonly summary: ImportSummary; readonly at: number }
  | { readonly kind: 'reset1' }
  | { readonly kind: 'reset2' };

const refusalLine = (reason: TransferRefusal | 'storage'): Line => ({ key: `ui.settings.refused.${reason}` });

/** What «Зберегти файлом» says; a closed share sheet needs no words. */
function fileLine(result: FileResult, name: string): Line {
  if (result === 'cancelled') return null;
  if (result === 'failed') return { key: 'ui.settings.fileFailed' };
  return { key: result === 'shared' ? 'ui.settings.fileShared' : 'ui.settings.fileSaved', params: { name } };
}

/** The browser's clipboard, if it lets the page write (a permission, an insecure page or an old WebView may not). */
async function copyText(text: string): Promise<boolean> {
  // Missing on an insecure page or an old WebView, though the DOM typings say it is always there.
  const clipboard = navigator.clipboard as Clipboard | undefined;
  try {
    if (!clipboard) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** «Копіювати» and «Зберегти файлом»: on the page and in the reset's first window. */
function ExportButtons({
  read,
  onLine,
  label,
}: {
  read: () => GameState;
  onLine: (line: Line) => void;
  label?: string;
}) {
  const { t } = useText();
  return (
    <div className={styles.actions} role={label ? 'group' : undefined} aria-label={label}>
      <button
        type="button"
        className={styles.action}
        aria-label={t('ui.settings.copy.label')}
        onClick={() => {
          void copyText(exportText(read())).then((ok) => {
            onLine({ key: ok ? 'ui.settings.copied' : 'ui.settings.copyFailed' });
          });
        }}
      >
        {t('ui.settings.copy')}
      </button>
      <button
        type="button"
        className={styles.action}
        onClick={() => {
          void saveTextFile(exportText(read()), FILE_NAME).then((r) => {
            onLine(fileLine(r, FILE_NAME));
          });
        }}
      >
        {t('ui.settings.file')}
      </button>
    </div>
  );
}

function LineText({ line }: { line: Line }) {
  const { t } = useText();
  return line ? t(line.key, line.params) : null;
}

/** «Відкладене збереження» (ADR 024): every kept refused save as a file — nothing when none is kept. */
function KeptSaves({ texts }: { texts: readonly string[] }) {
  const { t } = useText();
  const id = useId();
  const [line, setLine] = useState<Line>(null);
  return (
    <div className={styles.block} role="group" aria-labelledby={id} data-kept-save="">
      <SectionHeading id={id} className={styles.title}>
        {t('ui.settings.setAside.title')}
      </SectionHeading>
      <p className={styles.note}>{t('ui.settings.setAside.desc')}</p>
      <div className={styles.actions}>
        {texts.map((text) => {
          const day = refusedDate(text);
          return (
            <button
              key={text}
              type="button"
              className={styles.action}
              onClick={() => {
                const name = refusedFileName(text);
                void saveTextFile(exportRaw(text), name).then((r) => {
                  setLine(fileLine(r, name));
                });
              }}
            >
              {day === null ? t('ui.settings.setAside.export') : t('ui.settings.setAside.exportAt', { date: day })}
            </button>
          );
        })}
      </div>
      <p className={styles.status} role="status">
        <LineText line={line} />
      </p>
    </div>
  );
}

/** «Край · Дукати · Коли грали» of the save about to be imported (the warning is the window's description). */
function Summary({ summary, at }: { summary: ImportSummary; at: number }) {
  const { t, num, dur } = useText();
  // A save «from the future» freezes income until its time comes (security review UI-05): a «!» plaque, the value in
  // the warning colour and a line under the table — never the colour alone.
  const ahead = summary.lastSeen > at;
  const agoSec = Math.floor((at - summary.lastSeen) / MS_PER_SEC);
  const played = ahead
    ? t('ui.import.future')
    : agoSec < JUST_NOW_SEC
      ? t('ui.import.justNow')
      : t('ui.import.ago', { time: dur(agoSec) });
  return (
    <>
      <dl className={styles.summary}>
        <div>
          <dt>{t('ui.import.land')}</dt>
          <dd>{t(`village.${summary.land}.name`)}</dd>
        </div>
        <div>
          <dt>{t('ui.import.ducats')}</dt>
          <dd>{num(summary.ducats)}</dd>
        </div>
        <div data-ahead={ahead ? '' : undefined}>
          <dt>
            {ahead && (
              <span className={styles.flag} aria-hidden="true">
                !
              </span>
            )}
            {t('ui.import.played')}
          </dt>
          <dd>{played}</dd>
        </div>
      </dl>
      {ahead && <p className={styles.note}>{t('ui.import.futureNote')}</p>}
    </>
  );
}

export function SaveTransfer() {
  const { t } = useText();
  const { store, now } = useGameHandle();
  const host = useTransferHost();
  const read = useCallback(() => store.getState(), [store]);
  const transfer = useMemo(() => {
    if (!host) return null;
    let made = transfers.get(host.saver);
    if (!made) {
      made = createTransfer({ store, saver: host.saver, loadLang, loadLand: loadLandStrings, newSeed, now });
      transfers.set(host.saver, made);
    }
    return made;
  }, [host, store, now]);
  /** Saving is off: the storage cannot be read, or a refused save could not be kept aside. */
  const off = !transfer?.saving;

  const [text, setText] = useState('');
  const [line, setLine] = useState<Line>(null);
  const [resetLine, setResetLine] = useState<Line>(null);
  /** The export line inside the reset's first window (the page under it is inert). */
  const [windowLine, setWindowLine] = useState<Line>(null);
  const [step, setStep] = useState<Step>({ kind: 'none' });
  const [pending, setPending] = useState(false);
  /** The kept refused saves (ADR 024), read when the page opens and again after a reset. */
  const [kept, setKept] = useState<readonly string[]>([]);
  const [keptRead, setKeptRead] = useState(0);
  useEffect(() => {
    let live = true;
    void refusedCopies().then((texts) => {
      if (live) setKept(texts);
    });
    return () => {
      live = false;
    };
  }, [keptRead]);
  const fileRef = useRef<HTMLInputElement>(null);
  const pasteId = useId();
  const offId = useId();
  const resetDescId = useId();
  const disabled = off || pending;

  const close = useCallback(() => {
    setStep({ kind: 'none' });
  }, []);

  /** The decode check, then the window with the summary; a refusal is the section's line, nothing else. */
  const check = (source: string): void => {
    if (!transfer || off) return;
    if (source.trim() === '') {
      setLine({ key: 'ui.settings.importEmpty' });
      return;
    }
    const r = transfer.checkImport(source.trim());
    if (!r.ok) {
      setLine(refusalLine(r.reason));
      return;
    }
    setLine(null);
    setStep({ kind: 'import', text: source.trim(), summary: r.summary, at: store.getState().time.lastSeen });
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    // The same file may be chosen again after a refusal.
    e.target.value = '';
    if (!file) return;
    // Refused unread (security review UI-05): a file past the import bound cannot be a save.
    if (file.size > IMPORT_MAX_CHARS) {
      setLine(refusalLine('tooLarge'));
      return;
    }
    file.text().then(check, () => {
      setLine(refusalLine('json'));
    });
  };

  const runImport = (source: string): void => {
    if (!transfer) return;
    setPending(true);
    void transfer.importGame(source).then((r) => {
      setPending(false);
      setStep({ kind: 'none' });
      if (r.ok) {
        setText('');
        setLine({ key: r.saved ? 'ui.settings.imported' : 'ui.settings.importedUnsaved' });
      } else setLine(refusalLine(r.reason));
    });
  };

  const runReset = (): void => {
    if (!transfer) return;
    setPending(true);
    void transfer.resetGame().then((r) => {
      setPending(false);
      setStep({ kind: 'none' });
      setResetLine(r.ok ? { key: 'ui.settings.resetDone' } : refusalLine(r.reason));
      setKeptRead((n) => n + 1);
    });
  };

  return (
    <>
      <div className={styles.block} role="group" aria-labelledby={`${pasteId}-h`}>
        <SectionHeading id={`${pasteId}-h`} className={styles.title}>
          {t('ui.settings.save')}
        </SectionHeading>
        <p className={styles.note}>{t('ui.settings.save.desc')}</p>
        <ExportButtons read={read} onLine={setLine} />
        <label className={styles.label} htmlFor={pasteId}>
          {t('ui.settings.paste')}
        </label>
        <textarea
          id={pasteId}
          className={styles.paste}
          rows={3}
          // One past the bound: a longer paste stays too long and is refused as such, never cut into another reason.
          maxLength={IMPORT_MAX_CHARS + 1}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          value={text}
          // Saving off: nothing to import into — the field reads, the reason says why.
          readOnly={off}
          aria-describedby={off ? offId : undefined}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.action}
            disabled={disabled}
            aria-describedby={off ? offId : undefined}
            onClick={() => fileRef.current?.click()}
          >
            {t('ui.settings.openFile')}
          </button>
          <button
            type="button"
            className={styles.action}
            disabled={disabled}
            aria-describedby={off ? offId : undefined}
            onClick={() => {
              check(text);
            }}
          >
            {t('ui.settings.import')}
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,text/plain"
          hidden
          tabIndex={-1}
          aria-hidden="true"
          onChange={onFile}
        />
        {off && (
          <p id={offId} className={styles.reason}>
            {t('ui.settings.off.unavailable')}
          </p>
        )}
        <p className={styles.status} role="status">
          <LineText line={line} />
        </p>
      </div>

      {kept.length > 0 && <KeptSaves texts={kept} />}

      <div className={styles.block} role="group" aria-labelledby={`${resetDescId}-h`}>
        <SectionHeading id={`${resetDescId}-h`} className={styles.title}>
          {t('ui.settings.reset')}
        </SectionHeading>
        <p id={resetDescId} className={styles.note}>
          {t('ui.settings.reset.desc')}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={[styles.action, styles.dangerSoft].join(' ')}
            disabled={disabled}
            aria-describedby={off ? `${resetDescId} ${offId}` : resetDescId}
            onClick={() => {
              setResetLine(null);
              setWindowLine(null);
              setStep({ kind: 'reset1' });
            }}
          >
            {t('ui.settings.reset')}
          </button>
        </div>
        {off && (
          <p className={styles.reason} aria-hidden="true">
            {t('ui.settings.off.unavailable')}
          </p>
        )}
        <p className={styles.status} role="status">
          <LineText line={resetLine} />
        </p>
      </div>

      {step.kind === 'import' && (
        <ConfirmWindow
          title={t('ui.import.title')}
          description={t('ui.import.body')}
          confirm={t('ui.import.confirm')}
          tone="final"
          pending={pending}
          onCancel={close}
          onConfirm={() => {
            runImport(step.text);
          }}
        >
          <Summary summary={step.summary} at={step.at} />
        </ConfirmWindow>
      )}
      {step.kind === 'reset1' && (
        <ConfirmWindow
          title={t('ui.reset.title')}
          description={t('ui.reset.body')}
          confirm={t('ui.reset.next')}
          tone="step"
          onCancel={close}
          onConfirm={() => {
            setStep({ kind: 'reset2' });
          }}
        >
          <div className={styles.exportFirst}>
            <p>{t('ui.reset.export')}</p>
            <ExportButtons read={read} onLine={setWindowLine} label={t('ui.reset.export')} />
            <p className={styles.status} role="status">
              <LineText line={windowLine} />
            </p>
          </div>
        </ConfirmWindow>
      )}
      {step.kind === 'reset2' && (
        <ConfirmWindow
          title={t('ui.reset2.title')}
          description={t('ui.reset2.body')}
          confirm={t('ui.reset2.confirm')}
          tone="final"
          pending={pending}
          onCancel={close}
          onConfirm={runReset}
        />
      )}
    </>
  );
}
