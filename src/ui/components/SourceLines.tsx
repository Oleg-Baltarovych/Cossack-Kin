// «-5 % · Характерник» (plan M4-14): who shortens a raid or lowers a culture price, on the line of the number itself —
// the raid map's card and a culture node's price — or raises the fair day's × («+15 % · Троїсті музики» on the fair's
// row, M6-10). One line per source of the field, from core `modifierBreakdown`; none while nothing changes it.
import { useCallback } from 'react';
import { modifierBreakdown, type BreakdownSource } from '../../core/sources-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { reducingField } from '../../core/modifiers.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { sameSources, sourceLine } from '../sources.ts';

export function SourceLines({
  field,
  className,
}: {
  readonly field: 'raidTimeMult' | 'cultureCostMult' | 'fairMult';
  readonly className: string | undefined;
}) {
  const text = useText();
  const rows = useGame(
    useCallback((s: GameState): readonly BreakdownSource[] => modifierBreakdown(s, field).sources, [field]),
    sameSources,
  );
  const unit = { unit: 'percent', reducing: reducingField(field) } as const;
  return rows.map((s) => (
    <p key={`${s.source.kind}:${'id' in s.source ? s.source.id : ''}`} className={className} data-source-line={field}>
      {sourceLine(text, unit, s)}
    </p>
  ));
}
