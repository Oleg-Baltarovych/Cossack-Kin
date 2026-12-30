// «Ще › Завдання» (plan M4.5 UI-11; M2-25 + review, SPEC §3.10, §10.3): both quests in full — «Наказ кошового: 1 з 3»,
// «Справа: 12 з 50», and past the day's limit the chore's grey «Зарахувати» with its note. A title leads to the quest's
// target as on the strip (Panel's `onGo`). When the whole chain is done, its line says so (a chore always stands).
// Under them «Щоденні» and «Тижневі» (M8-08, `Daily.tsx`), each its own region beside the quests' one. A lazy chunk; the page title stands in the sheet's head with
// «‹ Назад».
import { useRef } from 'react';
import type { GameState } from '../../core/state.ts';
import { chainQuest, type QuestKind } from '../../core/systems/quests.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { DailyWeekly } from './Daily.tsx';

// «Ще › Календар» lives in this chunk (Panel loads both pages through one import).
export { CalendarPage } from './Daily.tsx';
import { ClaimNews, QuestLine, useClaimNews } from './QuestStrip.tsx';
import { Surface } from './Surface.tsx';
import styles from './QuestStrip.module.css';

export interface QuestsPageProps {
  /** A line's title tapped: lead to that quest's target (Panel, M3-15). */
  readonly onGo?: ((kind: QuestKind) => void) | undefined;
}

const selectChainDone = (s: GameState): boolean => chainQuest(s) === null;

export function QuestsPage({ onGo }: QuestsPageProps) {
  const text = useText();
  const ref = useRef<HTMLElement>(null);
  const said = useClaimNews(ref);
  const chainDone = useGame(selectChainDone);
  // The story quests are one region («Завдання»); «Щоденні» and «Тижневі» are their own labelled regions beside it,
  // not inside it — a reader hears three groups (M8-08 review).
  return (
    <div data-page="quests">
      <section ref={ref} className={styles.board} aria-label={text.t('ui.quest.region')} tabIndex={-1}>
        <ul className={styles.list}>
          {chainDone ? (
            <li className={[styles.line, styles.done].join(' ')} data-quest="chain" data-done="">
              <Surface kind="card" />
              {text.t('ui.quest.chainDone')}
            </li>
          ) : (
            <QuestLine kind="chain" compact={false} onGo={onGo} />
          )}
          <QuestLine kind="chore" compact={false} onGo={onGo} />
        </ul>
        <ClaimNews said={said} />
      </section>
      <DailyWeekly />
    </div>
  );
}
