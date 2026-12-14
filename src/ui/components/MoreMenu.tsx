// «Ще» as a menu (plan M4.5 UI-11, SPEC §6.1 «Оболонка M4.5», Q4/Q5): one board per page under the tab bar —
// Завдання · Скарбниця · Налаштування · Про гру — each with its icon in a socket, its line and a `›`; the rest of the
// sheet is plain wood (the boards end with the last entry). A press opens the page in the same sheet (Panel keeps which
// page, UI state only; the pages are lazy chunks). «Календар» (M8-08) carries it while today's step waits.
// «Крамниця» (M8-12) carries no dot ever (SPEC §4.5: no pressure); after the first Bloom it says once a session that the
// starter pack is there (`starterMention`, the session's one reminder) — a line, never a window.
// «Завдання» carries the red dot whenever a quest waits to be
// claimed, with «Нагорода чекає» over its line (the «Ще» tab's own dot follows core `tabMarks`: only while the sheet
// is down). A lazy chunk like the pages (the start chunk must not grow, UI-11 AC).
import { useEffect, useId, useRef, useState } from 'react';
import { questClaimable } from '../../core/selectors.ts';
import type { GameState } from '../../core/state.ts';
import { calendarClaimable, setsClaimable } from '../../core/systems/daily.ts';
import { starterMention } from '../../core/systems/shop.ts';
import { useTransferHost } from '../transferHost.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { StartIconId } from '../icons.ts';
import { FrameArt } from './FrameArt.tsx';
import { Icon } from './Icon.tsx';
import { ShopIcon } from './ShopIcon.tsx';
import styles from './MoreMenu.module.css';

export const MORE_PAGES = ['quests', 'calendar', 'shop', 'treasury', 'settings', 'about'] as const;
export type MorePage = (typeof MORE_PAGES)[number];

/** Q5: the menu reuses `quest` (ui), `chest` (loot) and the `nav` gear and medallion; the shop draws its own (`ShopIcon`). */
const PAGE_ICON: Readonly<Record<Exclude<MorePage, 'shop'>, StartIconId>> = {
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

/**
 * The session's one reminder of the shop (SPEC §4.5): the starter pack's mention, shown by the first menu that may show
 * it and by no later one this session (module memory: a reload is a new session).
 */
let mentionBy: string | null = null;

/** Where focus rests after the page it was in went away: nowhere, or the sheet's own tab panel. */
const focusLost = (active: Element | null): boolean =>
  active === null || active === document.body || !active.isConnected || active.getAttribute('role') === 'tabpanel';

export function MoreMenu({ onOpen, from }: MoreMenuProps) {
  const { t } = useText();
  const base = useId();
  const quest = useGame(questsDot);
  const calendar = useGame(calendarClaimable);
  const play = useTransferHost()?.play === true;
  const starter = useGame(starterMention) && play;
  // The first menu that may show the mention claims it (after commit, never in render).
  const [claimed, setClaimed] = useState(false);
  useEffect(() => {
    if (!starter || mentionBy !== null) return;
    mentionBy = base;
    setClaimed(true);
  }, [starter, base]);
  const mention = starter && claimed && mentionBy === base;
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
        const news = dot ? t('ui.more.quests.claim') : page === 'shop' && mention ? t('ui.more.shop.mention') : null;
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
                {/* The shop's own lazy sheet (M8-13): a fair stall. */}
                {page === 'shop' ? <ShopIcon id="shop" /> : <Icon id={PAGE_ICON[page]} />}
              </span>
              <span className={styles.label}>
                <span id={`${base}-${page}-name`} className={styles.name}>
                  {t(`ui.more.${page}`)}
                </span>
                {/* With the dot, the line still says what the page is: the news on top, the page's line under it. */}
                <span id={`${base}-${page}`} className={styles.lines}>
                  {news !== null && (
                    <span className={styles.news} data-news={page}>
                      {news}
                    </span>
                  )}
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
