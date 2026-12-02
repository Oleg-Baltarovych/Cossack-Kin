// «… — джерела» (plan M4-14, §0.1 П3, Q15; SPEC §3.5 «Подача»): the window a tap on a HUD income, the army's power
// or the offline limit opens — every source of that number with its share, from core `modifierBreakdown` (the list the
// economy folds, so the rows add up to what the game uses). The frame is in the start chunk; its list is its own chunk
// (the start scripts have a budget, ui.md), loaded on the first open. Opened by a press, it focuses its action
// («Закрити»); Tab stays inside, Esc and a tap beside the window close it, GameUi gives the focus back.
// The same window explains «Харч» and «Оборона» (UI-09): its body is then a short explanation, its own chunk too.
import { useEffect, useId, useRef } from 'react';
import { useBackClose } from '../backStack.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useText } from '../hooks/useText.ts';
import { isExplain, type HudTopic } from '../sources.ts';
import type { HudExplainProps } from './HudExplain.tsx';
import type { TabZone } from './Panel.tsx';
import { LazySlot, retryable } from './LazySlot.tsx';
import type { SourcesListProps } from './SourcesList.tsx';
import styles from './Sources.module.css';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

const LIST = retryable<SourcesListProps>(() => import('./SourcesList.tsx').then((m) => ({ default: m.SourcesList })));
const EXPLAIN = retryable<HudExplainProps>(() => import('./HudExplain.tsx').then((m) => ({ default: m.HudExplain })));

export interface SourcesWindowProps {
  readonly topic: HudTopic;
  readonly onClose: () => void;
  /** An explanation's way on: close and open that tab (UI-09 review). */
  readonly onTab?: (tab: TabZone) => void;
}

export function SourcesWindow({ topic, onClose, onTab }: SourcesWindowProps) {
  const text = useText();
  const titleId = useId();
  const box = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
  }, []);
  useBackClose(onClose);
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
        data-sources={isExplain(topic) ? undefined : topic}
        data-explain={isExplain(topic) ? topic : undefined}
        onKeyDown={(e) => {
          if (box.current) trapTab(e, box.current);
        }}
      >
        <WindowArt />
        <WindowTitle id={titleId}>
          {isExplain(topic)
            ? text.t(`ui.hud.${topic}.title`)
            : text.t('ui.sources.title', { what: text.t(`ui.sources.field.${topic}`) })}
        </WindowTitle>
        <div className={styles.body}>
          {isExplain(topic) ? (
            <LazySlot of={EXPLAIN} props={{ topic, onTab }} />
          ) : (
            <LazySlot of={LIST} props={{ field: topic }} />
          )}
        </div>
        <button ref={close} type="button" className={styles.close} onClick={onClose}>
          {text.t('ui.sources.close')}
        </button>
      </section>
    </div>
  );
}
