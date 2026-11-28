// The rows of «… — джерела» (plan M4-14), its own chunk: each source of the field with its share as shown, no row of 0
// (core), then «Разом». A percent field adds up to its total (Σ rows = `shownTotal`, content shares are on the
// half-percent step); a time field starts from its base («Основа 8 год») and ends at the limit the game uses (`value`).
// Nothing gives a share yet: one line that says where they come from.
import { useCallback } from 'react';
import { modifierBreakdown, type ModifierBreakdown } from '../../core/culture-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { sameSources, shareText, sourceName, type SourceField } from '../sources.ts';
import styles from './Sources.module.css';

export interface SourcesListProps {
  readonly field: SourceField;
}

const sameBreakdown = (a: ModifierBreakdown, b: ModifierBreakdown): boolean =>
  a.value === b.value && a.shownTotal === b.shownTotal && sameSources(a.sources, b.sources);

export function SourcesList({ field }: SourcesListProps) {
  const text = useText();
  const b = useGame(
    useCallback((s: GameState) => modifierBreakdown(s, field), [field]),
    sameBreakdown,
  );
  const time = b.unit === 'seconds';
  return (
    <>
      <ul className={styles.rows}>
        {time && (
          <li className={styles.row} data-row="base">
            <span>{text.t('ui.sources.base')}</span>
            <span className={styles.value}>{text.dur(b.base)}</span>
          </li>
        )}
        {b.sources.map((s) => (
          <li key={`${s.source.kind}:${'id' in s.source ? s.source.id : ''}`} className={styles.row} data-row="source">
            <span>{sourceName(text, s.source)}</span>
            <span className={styles.value}>{shareText(text, b, s.shown)}</span>
          </li>
        ))}
      </ul>
      {b.sources.length === 0 && <p className={styles.none}>{text.t('ui.sources.none')}</p>}
      <p className={styles.total} data-row="total">
        <span>{text.t('ui.sources.total')}</span>
        <span className={styles.value}>{time ? text.dur(b.value) : shareText(text, b, b.shownTotal)}</span>
      </p>
    </>
  );
}
