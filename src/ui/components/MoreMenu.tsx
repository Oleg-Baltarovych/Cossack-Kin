// «Ще» as a menu (plan M4.5 UI-11, SPEC §6.1 «Оболонка M4.5», Q4/Q5): one board per page under the tab bar —
// Завдання · Скарбниця · Налаштування · Про гру — each with its icon in a socket, its line and a `›`; the rest of the
// sheet is plain wood (the boards end with the last entry). A press opens the page in the same sheet (Panel keeps which
// page, UI state only; the pages are lazy chunks). «Календар» (M8-08) carries it while today's step waits.
// «Завдання» carries the red dot whenever a quest waits to be
// claimed, with «Нагорода чекає» over its line (the «Ще» tab's own dot follows core `tabMarks`: only while the sheet
// is down). A lazy chunk like the pages (the start chunk must not grow, UI-11 AC).
import { useEffect, useId, useRef } from 'react';
import { questClaimable } from '../../core/selectors.ts';
import type { GameState } from '../../core/state.ts';
import { calendarClaimable, setsClaimable } from '../../core/systems/daily.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { IconId } from '../icons.ts';
import { FrameArt } from './FrameArt.tsx';
import { Icon } from './Icon.tsx';
import styles from './MoreMenu.module.css';

export const MORE_PAGES = ['quests', 'calendar', 'treasury', 'settings', 'about'] as const;
export type MorePage = (typeof MORE_PAGES)[number];

/** Q5: the menu reuses `quest` (ui), `chest` (loot) and the `nav` gear and medallion. */
const PAGE_ICON: Readonly<Record<MorePage, IconId>> = {
  quests: 'quest',
  calendar: 'pysanka',
  treasury: 'chest',
  settings: 'gear',
  about: 'about',
};

export interface MoreMenuProps {
  readonly onOpen: (page: MorePage) => void;
  /** The page the player just came back from: its entry takes the focus (Esc, «Назад» and «‹ Назад» alike). */
  readonly from: MorePage | null;
}

/** A quest to claim: the chain or a chore, a daily or weekly quest, the all-three reward or the chest (M8-08). */
const questsDot = (s: GameState): boolean => questClaimable(s) || setsClaimable(s);

/** Where focus rests after the page it was in went away: nowhere, or the sheet's own tab panel. */
const focusLost = (active: Element | null): boolean =>
  active === null || active === document.body || !active.isConnected || active.getAttribute('role') === 'tabpanel';

export function MoreMenu({ onOpen, from }: MoreMenuProps) {
  const { t } = useText();
  const base = useId();
  const quest = useGame(questsDot);
  const calendar = useGame(calendarClaimable);
  const list = useRef<HTMLUListElement>(null);
  // Back from a page: the focus that was in the page (now gone) lands on the page's entry, never elsewhere.
  useEffect(() => {
    if (from === null || !focusLost(document.activeElement)) return;
    list.current?.querySelector<HTMLElement>(`[data-more="${from}"]`)?.focus({ preventScroll: true });
  }, [from]);
  return (
    <ul ref={list} className={styles.list} aria-label={t('ui.more.menu')} data-more-menu="">
      {MORE_PAGES.map((page) => {
        const dot = (page === 'quests' && quest) || (page === 'calendar' && calendar);
        return (
          <li key={page} className={styles.entry}>
            <FrameArt id="board" />
            <button
              type="button"
              className={styles.button}
              data-more={page}
              aria-labelledby={`${base}-${page}-name`}
              aria-describedby={`${base}-${page}`}
              onClick={() => {
                onOpen(page);
              }}
            >
              <span className={styles.socket}>
                <FrameArt id="card" />
                <Icon id={PAGE_ICON[page]} />
              </span>
              <span className={styles.label}>
                <span id={`${base}-${page}-name`} className={styles.name}>
                  {t(`ui.more.${page}`)}
                </span>
                {/* With the dot, the line still says what the page is: the news on top, the page's line under it. */}
                <span id={`${base}-${page}`} className={styles.lines}>
                  {dot && <span className={styles.news}>{t('ui.more.quests.claim')}</span>}
                  <span className={styles.desc}>{t(`ui.more.${page}.desc`)}</span>
                </span>
              </span>
              {dot && <span className={styles.dot} aria-hidden="true" data-dot="" />}
              <span className={styles.chevron} aria-hidden="true">
                ›
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
