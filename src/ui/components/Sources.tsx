// «… — джерела» (plan M4-14, §0.1 П3, Q15; SPEC §3.5 «Подача»): the window a tap on a HUD income, the army's power
// or the offline limit opens — every source of that number with its share, from core `modifierBreakdown` (the list the
// economy folds, so the rows add up to what the game uses). The frame is in the start chunk; its list is its own chunk
// (the start scripts have a budget, ui.md), loaded on the first open. Opened by a press, it focuses its action
// («Закрити»); Tab stays inside, Esc and a tap beside the window close it, GameUi gives the focus back.
import { useEffect, useId, useRef } from 'react';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useText } from '../hooks/useText.ts';
import type { SourceField } from '../sources.ts';
import { LazySlot, retryable } from './LazySlot.tsx';
import type { SourcesListProps } from './SourcesList.tsx';
import styles from './Sources.module.css';

const LIST = retryable<SourcesListProps>(() => import('./SourcesList.tsx').then((m) => ({ default: m.SourcesList })));

export interface SourcesWindowProps {
  readonly field: SourceField;
  readonly onClose: () => void;
}

export function SourcesWindow({ field, onClose }: SourcesWindowProps) {
  const text = useText();
  const titleId = useId();
  const box = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Its own Esc: the sheet under it must not also collapse (M4-14 review).
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={box}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-sources={field}
        onKeyDown={(e) => {
          if (box.current) trapTab(e, box.current);
        }}
      >
        <h2 id={titleId} className={styles.title}>
          {text.t('ui.sources.title', { what: text.t(`ui.sources.field.${field}`) })}
        </h2>
        <div className={styles.body}>
          <LazySlot of={LIST} props={{ field }} />
        </div>
        <button ref={close} type="button" className={styles.close} onClick={onClose}>
          {text.t('ui.sources.close')}
        </button>
      </section>
    </div>
  );
}
