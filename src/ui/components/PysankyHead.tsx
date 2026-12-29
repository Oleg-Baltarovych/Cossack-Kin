// How many pysanky the player has, on the head of a «Ще» page that gives some («Календар», «Досягнення»): pysanky have
// no HUD counter (Q12) and fly no coins, so a claim hops the count and floats one «+N» beside it — the sum of the batch.
import '../../i18n/areas/daily.ts';
import { useState } from 'react';
import type { GameEvent } from '../../core/events.ts';
import type { GameState } from '../../core/state.ts';
import { useGame, useGameEvents } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { Icon } from './Icon.tsx';
import styles from './PysankyHead.module.css';

const selectPysanky = (s: GameState): number => s.currencies.pysanky;

export function PysankyHead({
  gainOf,
}: {
  /** The pysanky an event of this page credited (0: none of its own). */
  readonly gainOf: (e: GameEvent) => number;
}) {
  const text = useText();
  const pysanky = useGame(selectPysanky);
  const [gain, setGain] = useState<{ readonly id: number; readonly n: number } | null>(null);
  useGameEvents((events) => {
    const n = events.reduce((sum, e) => sum + gainOf(e), 0);
    if (n > 0) setGain((prev) => ({ id: (prev?.id ?? 0) + 1, n }));
  });
  return (
    <p className={styles.have} data-pysanky="">
      {/* A gain remounts the counter (its hop) and the «+N» beside it; «менше руху»: no hop, the «+N» only fades. */}
      <span key={gain?.id ?? 0} className={styles.count} data-hop={gain ? '' : undefined}>
        <Icon id="pysanka" />
        {text.t('ui.calendar.have', { count: text.num(pysanky) })}
      </span>
      {gain && (
        <span key={gain.id} className={styles.gain} aria-hidden="true" data-gain="">
          {text.t('ui.calendar.gain', { n: text.num(gain.n) })}
        </span>
      )}
    </p>
  );
}
