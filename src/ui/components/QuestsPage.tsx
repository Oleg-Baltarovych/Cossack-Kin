// «Ще › Завдання» (plan M4.5 UI-11; M2-25 + review, SPEC §3.10, §10.3): both quests in full — «Наказ кошового: 1 з 3»,
// «Справа: 12 з 50», and past the day's limit the chore's grey «Зарахувати» with its note. A title leads to the quest's
// target as on the strip (Panel's `onGo`). A lazy chunk; the page title stands in the sheet's head with «‹ Назад».
import { useRef } from 'react';
import type { QuestKind } from '../../core/systems/quests.ts';
import { useText } from '../hooks/useText.ts';
import { ClaimNews, QuestLine, useClaimNews } from './QuestStrip.tsx';
import styles from './QuestStrip.module.css';

export interface QuestsPageProps {
  /** A line's title tapped: lead to that quest's target (Panel, M3-15). */
  readonly onGo?: ((kind: QuestKind) => void) | undefined;
  /** The quest a lead lit (the «Ще» dot followed), or null. */
  readonly lit: QuestKind | null;
}

export function QuestsPage({ onGo, lit }: QuestsPageProps) {
  const text = useText();
  const ref = useRef<HTMLElement>(null);
  const said = useClaimNews(ref);
  return (
    <section ref={ref} className={styles.board} aria-label={text.t('ui.quest.region')} tabIndex={-1} data-page="quests">
      <ul className={styles.list}>
        <QuestLine kind="chain" compact={false} onGo={onGo} lit={lit === 'chain'} />
        <QuestLine kind="chore" compact={false} onGo={onGo} lit={lit === 'chore'} />
      </ul>
      <ClaimNews said={said} />
    </section>
  );
}
