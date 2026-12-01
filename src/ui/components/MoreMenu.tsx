// «Ще» as a menu (plan M4.5 UI-11, SPEC §6.1 «Оболонка M4.5», Q4/Q5): on top the offline limit as a fact (a tap opens
// its sources, M4-14), then one board per page — Завдання · Скарбниця · Налаштування · Про гру. A press opens the page
// in the same sheet (Panel keeps which page, UI state only; the pages are lazy chunks). «Завдання» carries the red dot
// whenever a quest waits to be claimed (the «Ще» tab's own dot follows core `tabMarks`: only while the sheet is down).
// A lazy chunk like the pages (the start chunk must not grow, UI-11 AC).
import { useEffect, useId, useRef } from 'react';
import { modifierBreakdown } from '../../core/culture-selectors.ts';
import { questClaimable } from '../../core/selectors.ts';
import type { GameState } from '../../core/state.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { IconId } from '../icons.ts';
import { useOpenSources } from '../sources.ts';
import { FrameArt } from './FrameArt.tsx';
import { Icon } from './Icon.tsx';
import styles from './MoreMenu.module.css';

export const MORE_PAGES = ['quests', 'treasury', 'settings', 'about'] as const;
export type MorePage = (typeof MORE_PAGES)[number];

/** Q5: the menu reuses `quest` (ui), `chest` (loot) and the `nav` gear and medallion. */
const PAGE_ICON: Readonly<Record<MorePage, IconId>> = {
  quests: 'quest',
  treasury: 'chest',
  settings: 'gear',
  about: 'about',
};

/** The offline limit the game uses now (seconds), from the breakdown's own fold. */
const selectOfflineCap = (s: GameState): number => modifierBreakdown(s, 'offlineCapSec').value;

/** «Поки тебе немає»: the offline limit, a tap opens its sources (M4-14, SPEC §3.5 «Подача»). */
function OfflineLimit() {
  const { t, dur } = useText();
  const open = useOpenSources();
  const cap = useGame(selectOfflineCap);
  const what = t('ui.sources.field.offlineCapSec');
  return (
    <section className={styles.offline} aria-label={t('ui.offline.title')}>
      <h2 className={styles.title}>{t('ui.offline.title')}</h2>
      <p className={styles.fact}>
        <span>{what}</span>
        <button
          type="button"
          className={styles.value}
          data-chip=""
          aria-label={t('ui.sources.label', { what, value: dur(cap) })}
          onClick={() => {
            open('offlineCapSec');
          }}
        >
          {dur(cap)}
        </button>
      </p>
    </section>
  );
}

export interface MoreMenuProps {
  readonly onOpen: (page: MorePage) => void;
  /** The page the player just came back from: its entry takes the focus (Esc, «Назад» and «‹ Назад» alike). */
  readonly from: MorePage | null;
}

export function MoreMenu({ onOpen, from }: MoreMenuProps) {
  const { t } = useText();
  const base = useId();
  const quest = useGame(questClaimable);
  const list = useRef<HTMLUListElement>(null);
  // Back from a page: the focus that was in the page (now gone) lands on the page's entry, never elsewhere.
  useEffect(() => {
    if (from === null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.isConnected) return;
    list.current?.querySelector<HTMLElement>(`[data-more="${from}"]`)?.focus({ preventScroll: true });
  }, [from]);
  return (
    <div className={styles.menu} data-more-menu="">
      <OfflineLimit />
      <ul ref={list} className={styles.list} aria-label={t('ui.more.menu')}>
        {MORE_PAGES.map((page) => {
          const dot = page === 'quests' && quest;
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
                <Icon id={PAGE_ICON[page]} />
                <span className={styles.label}>
                  <span id={`${base}-${page}-name`} className={styles.name}>
                    {t(`ui.more.${page}`)}
                  </span>
                  <span id={`${base}-${page}`} className={styles.desc}>
                    {dot ? t('ui.quest.claimable') : t(`ui.more.${page}.desc`)}
                  </span>
                </span>
                {dot && <span className={styles.dot} aria-hidden="true" data-dot="" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
