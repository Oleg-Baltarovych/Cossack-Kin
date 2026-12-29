// The bottom sheet (SPEC §6.1, plan M2-13): tabs Хутір / Січ / Культура (M4-12) / Край (UI-08: shown, not chosen
// before M5) / Ще, icon over label on an oak beam, the buy amount (×1 / ×10 / ×25 / MAX, shared by every row) and the
// list, in three states — collapsed (only the tab bar), half, full (up to the HUD). A drag on the bar snaps between them
// (ui/sheet.ts), the handle pill on the bar's top edge («Шторка: …», UI-08) cycles them, Esc collapses. A tap on a building in the world
// (`reveal`) opens half with that building's row in view and lit; `onReveal` then lets the camera clear it. Choosing
// «Хутір» or «Січ» also takes the camera to that zone (SPEC §6.1, M2-02) through `onZone`; the other way round, the tab
// follows the camera where it settles (`zoneSource`) — without moving the camera again, moving focus, or leaving «Ще».
// Over the «Хутір»/«Січ» lists stands the one-line quest strip (M2-25); a red dot on «Ще» marks a claim while the sheet
// is down. «Ще» is a menu (UI-11, Q4): the offline limit, then Завдання · Скарбниця (M3-12) · Налаштування · Про гру —
// each page opens in the sheet (full height) under a «‹ Назад» head; Esc, the system back and «‹ Назад» go back to the
// menu one layer per press; choosing a tab drops the page (a tab press on «Ще» always shows its menu). «Січ» opens on
// the «Походи» block (M3-09); its red dot marks a raid that is back.
// A tap on a quest's title (strip or «Ще», M3-15, SPEC §10.3) leads to core `questTarget`: its tab, the sheet at half,
// the row lit (a building, the hire row, a raid card) and the camera at the building (the reveal path) or the Sich;
// a counter with no row (taps, any purchase) shows a hint under the strip instead. Both are read out (role=status).
// «Культура» (M4-12, ADR 011) has no world zone: choosing it moves no camera, and the camera never takes the tab off
// it; it shares the strip and the picker (its heroes level by it); its red dot is core `cultureClaimable`.
// Onboarding (M4-16): a quest's culture/hero target opens the tab on the node (its card open) or the hero's card; a
// story beat's «До героя» and a fresh game's first purchase (`lead`) light their target the same way.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { SHEET } from '../../content/juice.ts';
import { CULTURE_BRANCHES, CULTURE_NODES, type CultureNodeId } from '../../content/culture.ts';
import type { HeroId } from '../../content/heroes.ts';
import type { SichUnlock } from '../../content/sich.ts';
import type { PlotBuilding } from '../../content/villages/khortytsia.layout.ts';
import { sheetReducer, tabOfBuilding, type SheetAction, type SheetHeights, type SheetState } from '../sheet.ts';
import type { ZoneId } from '../../content/villages/khortytsia.layout.ts';
import { BUY_MODES } from '../../content/economy.ts';
import type { GameState } from '../../core/state.ts';
import type { BuyMode } from '../../core/economy.ts';
import { landOf } from '../../content/lands.ts';
import { tabMarks, type TabMarks } from '../../core/tab-selectors.ts';
import { bestBuy, nearestShort } from '../../core/hint-selectors.ts';
import { firstBuyTarget, questTarget, visibleSichIds, type QuestTarget } from '../../core/selectors.ts';
import type { QuestKind } from '../../core/systems/quests.ts';
import { isNetsVillage } from '../../core/systems/village-mechanics/nets.ts';
import { sameView, useGame, useGameReader } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { lessMotion } from '../motion.ts';
import { scrollNearest } from '../scrollNearest.ts';
import { useBackClose } from '../backStack.ts';
import { QuestStrip } from './QuestStrip.tsx';
// The «Походи» block is a lazy chunk (M5-02); its sheet stays here, in the start CSS order (ui/raidChunks.ts).
import './Raids.module.css';
import type { MoreMenuProps, MorePage } from './MoreMenu.tsx';
import { FarmRow, HireRow, ListFloor, SichRow } from './Rows.tsx';
import { FrameArt } from './FrameArt.tsx';
import { Icon } from './Icon.tsx';

import type { CultureTabProps, OpenNode } from './Culture.tsx';
import type { KrayTabProps } from './Kray.tsx';
import type { QuestsPageProps } from './QuestsPage.tsx';
import { LazySlot, retryable } from './LazySlot.tsx';
import { NETS_BLOCK, RAIDS_BLOCK } from '../raidChunks.ts';

// The «Культура» tab is its own chunk (M4-13): the start scripts stay under `check:dist`'s budget (startup.spec), and
// the tab is never the first thing on screen. Its red dot and lock (core `tabMarks`) stay here, in the start chunk.
const CULTURE_TAB = retryable<CultureTabProps>(() => import('./Culture.tsx').then((m) => ({ default: m.CultureTab })));
// «Ще» (UI-11): the menu and each page a chunk of its own (the start chunk must not grow); which page, the «‹ Назад»
// head and the back-stack entry stay here.
const MORE_MENU = retryable<MoreMenuProps>(() => import('./MoreMenu.tsx').then((m) => ({ default: m.MoreMenu })));
// «Завдання», «Календар», «Досягнення» and «Крамниця» sit behind one router chunk (M8-08, M8-12 review: one file name in the start's
// dependency map; the shop is its own chunk behind it).
const pysankyPages = () => import('./pysankyPages.ts');
const QUESTS_PAGE = retryable<QuestsPageProps>(() =>
  pysankyPages()
    .then((r) => r.loadQuests())
    .then((m) => ({ default: m.QuestsPage })),
);
const TREASURY_PAGE = retryable<object>(() => import('./Treasury.tsx').then((m) => ({ default: m.Treasury })));
const SETTINGS_PAGE = retryable<object>(() => import('./SettingsPage.tsx').then((m) => ({ default: m.SettingsPage })));
const ABOUT_PAGE = retryable<object>(() => import('./AboutPage.tsx').then((m) => ({ default: m.AboutPage })));
const CALENDAR_PAGE = retryable<object>(() =>
  pysankyPages()
    .then((r) => r.loadQuests())
    .then((m) => ({ default: m.CalendarPage })),
);
const ACHIEVEMENTS_PAGE = retryable<object>(() =>
  pysankyPages()
    .then((r) => r.loadAchievements())
    .then((m) => ({ default: m.AchievementsPage })),
);
const SHOP_PAGE = retryable<object>(() =>
  pysankyPages()
    .then((r) => r.loadShop())
    .then((m) => ({ default: m.ShopPage })),
);
const NO_PROPS = {};
const PAGE_CHUNKS = {
  calendar: CALENDAR_PAGE,
  achievements: ACHIEVEMENTS_PAGE,
  shop: SHOP_PAGE,
  treasury: TREASURY_PAGE,
  settings: SETTINGS_PAGE,
  about: ABOUT_PAGE,
} as const;
import styles from './Panel.module.css';

const TABS = ['farm', 'sich', 'culture', 'kray', 'more'] as const;
type Tab = (typeof TABS)[number];
/** The world zone a tab shows (`culture`, `kray` and `more` have none). */
export type TabZone = Exclude<Tab, 'culture' | 'kray' | 'more'>;
// «Край» (M5-15, Q10): a lazy chunk of its own, like «Культура». Its lock (land 1 before the church) and its dot stay
// here (core `tabMarks`): locked, a tap or Enter says why («Відкриється з церквою», `aria-disabled`); the arrows still
// reach it.
const KRAY_TAB = retryable<KrayTabProps>(() => import('./Kray.tsx').then((m) => ({ default: m.KrayTab })));
/** A tab of no zone: the camera neither follows it nor takes the sheet off it. */
const zoneOf = (tab: Tab): TabZone | null => (tab === 'farm' || tab === 'sich' ? tab : null);
/** The tab of a world zone: the suburb's buildings are in the farm list. */
const TAB_OF_ZONE: Record<ZoneId, TabZone> = { farm: 'farm', suburb: 'farm', sich: 'sich' };

export interface PanelProps {
  /** A tab was chosen: take the camera to its zone. */
  readonly onZone?: (zone: TabZone) => void;
  /** Subscribes to the zone the camera settles in (called with the current one at once); returns the unsubscribe. */
  readonly zoneSource?: ((listener: (zone: ZoneId) => void) => () => void) | undefined;
  /** A building tapped in the world (a new object per tap): open at least half on its row. */
  readonly reveal?: Reveal | null;
  /**
   * The sheet opened on `building`'s row with its top edge at client y `sheetTop` (the camera may clear it); `centre`
   * for a quest's target (M3-15: the building may be off screen — the camera goes to it).
   */
  readonly onReveal?: ((building: PlotBuilding, sheetTop: number, centre: boolean) => void) | undefined;
  /**
   * The selected building changed (M2-29): the tapped building while its row is the current one and the sheet is open,
   * else `null` — the world outlines it.
   */
  readonly onSelect?: ((building: PlotBuilding | null) => void) | undefined;
  /** The state to start in (half by default). */
  readonly initial?: SheetState;
  /** «Обрати похід» on an idle slot: open the raid map for it (GameUi, M3-11; absent: the idle cards have no button). */
  readonly onChooseRaid?: ((slot: number) => void) | undefined;
  /** A target to light from outside the sheet (a new object per request, M4-16). */
  readonly lead?: Lead | null;
  /** The sheet went up to the HUD, or came down from it (stable). */
  readonly onFull?: ((full: boolean) => void) | undefined;
}

/**
 * What GameUi asks the sheet to show (M4-16): a story beat's «До героя» — the hero's card, lit and focused (the window
 * closed first); a fresh game's first purchase — core `firstBuyTarget`'s row, lit only (no camera, no read-out).
 */
export type Lead =
  | { readonly kind: 'hero'; readonly id: HeroId }
  | { readonly kind: 'firstBuy' }
  /** Land 2's start beat (M5-17): the «Сіті» block's first card, lit and focused. */
  | { readonly kind: 'nets' }
  /** The HUD's gear (UI-08, UI-11): «Ще» › the Settings page (full height), its region focused. */
  | { readonly kind: 'settings' }
  /**
   * A HUD explanation's way on (UI-09 review), a Bloom's «До Краю» (M5-15): the tab as a press on it would choose it
   * (camera included).
   */
  | { readonly kind: 'tab'; readonly tab: TabZone | 'kray' };

export interface Reveal {
  readonly building: PlotBuilding;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * The buy amount (×1 / ×10 / ×25 / Макс, shared by every row) as one chip in the sheet's head (UI-10, audit M4: the
 * picker's own row went to the list): a raised control that shows the amount and steps to the next on a press — four
 * pips under it say that it cycles and where it stands, Макс is a brass inlay. Its name says what it sets and the
 * amount now, its description what the next press sets; a press is read out. The amount is the sheet's UI state: it
 * stays as chosen (no reset on a tab change or a purchase).
 */
function ModeChip({ mode, onChange }: { mode: BuyMode; onChange: (m: BuyMode) => void }) {
  const { t } = useText();
  const nextId = useId();
  const [said, setSaid] = useState<BuyMode | null>(null);
  const shown = modeText(mode, t);
  const next = BUY_MODES[(BUY_MODES.indexOf(mode) + 1) % BUY_MODES.length] ?? 1;
  return (
    <>
      <button
        type="button"
        className={styles.modeChip}
        data-mode={mode}
        aria-label={t('ui.buy.chip', { mode: shown })}
        aria-describedby={nextId}
        onClick={() => {
          onChange(next);
          setSaid(next);
        }}
      >
        <FrameArt id="control" />
        <span className={styles.modeText}>{shown}</span>
        <span className={styles.pips} aria-hidden="true">
          {BUY_MODES.map((m) => (
            <span key={m} className={styles.pip} data-on={m === mode || undefined} />
          ))}
        </span>
      </button>
      <span id={nextId} hidden>
        {t('ui.buy.next', { mode: modeText(next, t) })}
      </span>
      <span className={styles.said} role="status">
        {said !== null && t('ui.buy.said', { mode: modeText(said, t) })}
      </span>
    </>
  );
}

/** An amount as the chip shows it. */
function modeText(mode: BuyMode, t: Text['t']): string {
  return mode === 'max' ? t('ui.buy.max') : t('ui.buy.times', { n: mode });
}

/**
 * What a reveal lights in a list (`data-target`): a building's row, the hire row, a raid slot's card, a hero's card,
 * a culture node.
 */
type RowKey =
  PlotBuilding | 'hire' | 'settings' | `raid.${string}` | `net.${string}` | `hero.${HeroId}` | `node.${CultureNodeId}`;

/** Why a quest's target cannot be taken yet (said instead of «lit»): a Sich building's unlock, a culture branch's. */
type Lock = { readonly kind: 'sich'; readonly unlock: SichUnlock } | { readonly kind: 'branch'; readonly key: string };

/** A row to open on: its tab, its key, the building the camera clears (none: the Sich zone), the sheet height. */
interface Aim {
  readonly tab: Tab;
  readonly key: RowKey;
  readonly building: PlotBuilding | null;
  /** A quest tap (M3-15): exactly half, the camera centred on the building, and a read-out; a world tap only opens. */
  readonly half: boolean;
  readonly locked: Lock | null;
  /** A culture node (M4-16): the sheet goes full — the node and its sticky card do not fit half. */
  readonly full: boolean;
  /** «До героя» (M4-16): the focus goes to the target once it is in view (the focused card speaks, no read-out). */
  readonly focus: boolean;
  /**
   * The first purchase (M4-16): only scrolled in on the tab shown — no tab or height change, no aria-current, no camera,
   * no read-out; its rim is the guide's (it stays until the first purchase or a press in the list).
   */
  readonly quiet: boolean;
  /** The «Ще» page the row is on (UI-11), or null. */
  readonly page: MorePage | null;
}

const NODE_BRANCH = new Map(CULTURE_NODES.map((n) => [n.id, n.branch]));
/** The condition text of a node's branch (the branch's own row says the same). */
const branchLockKey = (id: CultureNodeId): string =>
  CULTURE_BRANCHES.find((b) => b.id === NODE_BRANCH.get(id))?.unlockKey ?? '';

/** A world tap's aim: at least half, no read-out. */
const BASE_AIM = { half: false, full: false, focus: false, quiet: false, page: null } as const;
const QUEST_AIM = { ...BASE_AIM, half: true } as const;

/** A quest target as a row to open on; null for a counter with no row (a hint instead). */
function aimOf(target: QuestTarget): Aim | null {
  switch (target.kind) {
    case 'farm':
      return { ...QUEST_AIM, tab: 'farm', key: target.id, building: target.id, locked: null };
    case 'sich': {
      const locked = target.locked && ({ kind: 'sich', unlock: target.locked } as const);
      return { ...QUEST_AIM, tab: 'sich', key: target.id, building: target.id, locked };
    }
    case 'hire':
      return { ...QUEST_AIM, tab: 'sich', key: 'hire', building: null, locked: null };
    case 'raid':
      return { ...QUEST_AIM, tab: 'sich', key: `raid.${String(target.slot)}`, building: null, locked: null };
    case 'nets':
      return { ...QUEST_AIM, tab: 'farm', key: `${NET_KEY}${String(target.slot)}`, building: null, locked: null };
    case 'culture': {
      const locked = target.locked && ({ kind: 'branch', key: branchLockKey(target.id) } as const);
      return { ...QUEST_AIM, full: true, tab: 'culture', key: `node.${target.id}`, building: null, locked };
    }
    case 'hero':
      return { ...QUEST_AIM, tab: 'culture', key: `hero.${target.id}`, building: null, locked: null };
    case 'tap':
    case 'none':
      return null;
  }
}

/** The gear's aim (UI-08, UI-11): «Ще» › Налаштування at full height (a page is full), its region focused. */
const SETTINGS_AIM: Aim = {
  ...BASE_AIM,
  tab: 'more',
  page: 'settings',
  key: 'settings',
  building: null,
  locked: null,
  full: true,
  focus: true,
};

/** «До сітей»'s aim (M5-17, land 2's start beat): the first net's card at half, lit and focused. */
const NETS_AIM: Aim = { ...QUEST_AIM, tab: 'farm', key: 'net.0', building: null, locked: null, focus: true };

/** «До героя»'s aim (M4-16): the hero's card at half, lit and focused. */
const heroAim = (id: HeroId): Aim => ({
  ...QUEST_AIM,
  tab: 'culture',
  key: `hero.${id}`,
  building: null,
  locked: null,
  focus: true,
});

/** Where a fresh game's first purchase is (M4-16): its tab and row, or null (bought, locked, a counter). */
interface Guide {
  readonly tab: Tab;
  readonly key: RowKey;
}
const selectGuide = (s: GameState): Guide | null => {
  const target = firstBuyTarget(s);
  const aim = target && aimOf(target);
  return aim && !aim.locked ? { tab: aim.tab, key: aim.key } : null;
};
const sameGuide = (a: Guide | null, b: Guide | null): boolean => a?.tab === b?.tab && a?.key === b?.key;

/** The first-buy guide's life: waiting for its tab to be on screen, showing (its rim), or ended by a press. */
type GuideState = 'armed' | 'shown' | 'off';

const NODE_KEY = 'node.';
const isNodeKey = (key: RowKey): key is `node.${CultureNodeId}` => key.startsWith(NODE_KEY);
const HERO_KEY = 'hero.';
const isHeroKey = (key: RowKey): key is `hero.${HeroId}` => key.startsWith(HERO_KEY);
/** The culture node a key opens, or null. */
const nodeOf = (key: RowKey | null): CultureNodeId | null =>
  key !== null && isNodeKey(key) ? (CULTURE_NODES.find((n) => `${NODE_KEY}${n.id}` === key)?.id ?? null) : null;

const RAID_KEY = 'raid.';
const isRaidKey = (key: RowKey): key is `raid.${string}` => key.startsWith(RAID_KEY);
/** The raid slot a key lights, or null. */
const raidSlotOf = (key: RowKey | null): number | null =>
  key !== null && isRaidKey(key) ? Number(key.slice(RAID_KEY.length)) : null;
const NET_KEY = 'net.';
const isNetKey = (key: RowKey): key is `net.${string}` => key.startsWith(NET_KEY);
/** The net slot a key lights, or null. */
const netSlotOf = (key: RowKey | null): number | null =>
  key !== null && isNetKey(key) ? Number(key.slice(NET_KEY.length)) : null;
const selectNets = (s: GameState): boolean => isNetsVillage(s.village);
/** The building a key is the row of (the world outlines it), or null. */
const buildingOf = (key: RowKey | null): PlotBuilding | null =>
  key === null ||
  key === 'hire' ||
  key === 'settings' ||
  isRaidKey(key) ||
  isNetKey(key) ||
  isNodeKey(key) ||
  isHeroKey(key)
    ? null
    : key;

/** Why a locked Sich building cannot be bought yet (the row's own note says the same). */
function unlockReason(t: Text['t'], u: SichUnlock): string {
  switch (u.kind) {
    case 'start':
      return '';
    case 'farmAll':
      return t('ui.unlock.farmAll', { level: u.level });
    case 'land':
      return t('ui.unlock.land', { land: u.land });
  }
}

/** Why a quest's target is closed, in words. */
function lockReason(t: Text['t'], lock: Lock): string {
  return lock.kind === 'sich' ? unlockReason(t, lock.unlock) : t(lock.key);
}

/** A quest tap's read-out; `hint` = also on screen (a counter, a locked or missing row). */
interface News {
  readonly id: number;
  readonly text: string;
  readonly hint: boolean;
}

/** A tapped row's marks: `lit` = the gold rim (fades), `current` = aria-current (until the next action). */
interface Marks {
  readonly lit: RowKey | null;
  readonly current: RowKey | null;
}

function FarmList({ mode, marks }: { mode: BuyMode; marks: Marks }) {
  const ids = useGame((s) => landOf(s.village.id).buildings.map((b) => b.id), sameIds);
  // The nearest goal (M4-16a, Q8): core `nearestShort` — the first row, in display order, the ducats do not reach; only
  // it says «Бракує N · час», the others are read out with their buttons.
  const nearest = useGame((s) => nearestShort(s, mode, 'farm'));
  // «Найвигідніше» (UI-10, Q6/Q7): the balance bot's own pick for the picker's mode — one row, or none.
  const best = useGame((s) => bestBuy(s, mode));
  const fair = useGame((s) => landOf(s.village.id).fairBuilding);
  return (
    <ul className={styles.list}>
      {ids.map((id) => (
        <FarmRow
          key={id}
          id={id}
          fair={id === fair}
          mode={mode}
          nearest={id === nearest}
          best={id === best}
          highlighted={id === marks.lit}
          current={id === marks.current}
        />
      ))}
    </ul>
  );
}

function SichList({ mode, marks }: { mode: BuyMode; marks: Marks }) {
  const ids = useGame(visibleSichIds, sameIds);
  // The nearest glory goal (UI-10, Q8): the first building the glory does not reach says by how much and when.
  const nearest = useGame((s) => nearestShort(s, mode, 'sich'));
  return (
    <ul className={styles.list}>
      <HireRow mode={mode} highlighted={marks.lit === 'hire'} current={marks.current === 'hire'} />
      {ids.map((id) => (
        <SichRow
          key={id}
          id={id}
          mode={mode}
          nearest={id === nearest}
          highlighted={id === marks.lit}
          current={id === marks.current}
        />
      ))}
    </ul>
  );
}

/** Layout numbers the sheet needs (css px): the box it lives in, its bar (tabs + border + safe area), the HUD. */
interface Box {
  readonly h: number;
  readonly bottom: number;
  readonly bar: number;
  readonly hud: number;
}

/** The three heights — the one source for the sheet's style, its drag and the camera reveal. */
function heightsOf(box: Box): SheetHeights {
  const full = Math.max(box.bar, box.h - box.hud);
  const half = Math.min(full, Math.max(Math.round(box.h * SHEET.halfRatio), box.bar + SHEET.minHalfBodyPx));
  return { collapsed: box.bar, half, full };
}

/** The HUD's height (`--hud-h`, measured by the HUD itself). */
function hudHeight(el: HTMLElement): number {
  const v = Number.parseFloat(getComputedStyle(el).getPropertyValue('--hud-h'));
  return Number.isFinite(v) ? v : 0;
}

/** A press on the bar: where it started, whether it became a drag, the last samples for the release velocity. */
interface Drag {
  readonly id: number;
  readonly y0: number;
  readonly h0: number;
  /** The heights at the press (one measure per gesture). */
  readonly heights: SheetHeights;
  dragging: boolean;
  samples: { y: number; t: number }[];
}

/** Drag samples within the velocity window before `t`. */
function recentSamples(samples: readonly { y: number; t: number }[], t: number): { y: number; t: number }[] {
  return samples.filter((s) => t - s.t <= SHEET.velocityWindowMs);
}

const reduceSheet = (s: SheetState, a: SheetAction): SheetState => sheetReducer(s, a);

// The tab marks of each sheet state (stable selectors: `useGame` caches by selector).
const marksDown = (s: GameState): TabMarks => tabMarks(s, true);
const marksUp = (s: GameState): TabMarks => tabMarks(s, false);
const selectCultureLock = (s: GameState): TabMarks['cultureLock'] => tabMarks(s, false).cultureLock;

export function Panel({
  onZone,
  zoneSource,
  reveal = null,
  onReveal,
  onSelect,
  initial = 'half',
  onChooseRaid,
  lead = null,
  onFull,
}: PanelProps) {
  const [tab, setTab] = useState<Tab>('farm');
  // Land 2's nets (M5-17): the «Сіті» block over the farm list, only in a land of the nets.
  const nets = useGame(selectNets);
  // The «Ще» page on screen (UI-11, Q4): UI state only, dropped on leaving the tab; `from` = the page just left (its
  // menu entry takes the focus back).
  const [page, setPage] = useState<MorePage | null>(null);
  const [from, setFrom] = useState<MorePage | null>(null);
  // Roving tabindex (manual activation): arrows move focus between the tabs; Enter/Space/click choose one.
  const [focusTab, setFocusTab] = useState<Tab>('farm');
  const [sheet, dispatch] = useReducer(reduceSheet, initial);
  useEffect(
    () =>
      zoneSource?.((zone) => {
        setTab((current) => (zoneOf(current) === null ? current : TAB_OF_ZONE[zone]));
      }),
    [zoneSource],
  );
  const [mode, setMode] = useState<BuyMode>(1);
  const { t } = useText();
  const base = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // A building tapped in the world (or a quest's target): its row is the current one (aria-current) until the player
  // does something else in the sheet; the gold rim fades after SHEET.highlightMs.
  const [current, setCurrent] = useState<RowKey | null>(null);
  const [lit, setLit] = useState<RowKey | null>(null);

  const cultureLock = useGame(selectCultureLock);
  // Red dots (SPEC §6.7, core `tabMarks`): «Січ» when a raid is back — always, also with the sheet open on another tab
  // (decision 2026-11-28, M4.5: the squad is not seen from «Хутір»); «Культура» (something new to learn, Q13) and «Ще»
  // (a quest to claim — where the tasks live, §10.3) only while the sheet is down. An idle slot never lights one
  // (§0.1 П1). Not by colour alone: the tab's description says it. «Культура» before any branch opens has a lock and
  // the branch's condition, and is still chosen (Q15: the whole tree is information).
  const collapsed = sheet === 'collapsed';
  const tabState = useGame(collapsed ? marksDown : marksUp, sameView);
  const isLocked = (id: Tab): boolean => id === 'kray' && tabState.krayLock;
  const select = (next: Tab): void => {
    if (isLocked(next)) {
      // Never a silent dead tap: why it is shut, read out and over the world.
      say(t('ui.kray.soon'), true);
      return;
    }
    // A tab press always lands on its root: «Ще» on its menu (UI-11 review), the dot stays on the tab and the entry.
    setPage(null);
    setFrom(null);
    // «Культура» before a branch opens (Q15): the condition is said and shown, and the tab opens all the same (its
    // branch header repeats it).
    if (next === 'culture' && cultureLock !== null) say(t(`culture.${cultureLock}.unlock`), true);
    setTab(next);
    setFocusTab(next);
    setCurrent(null);
    dispatch({ type: 'open' });
    const zone = zoneOf(next);
    if (zone !== null) onZone?.(zone);
  };

  // The box, the bar and the HUD, kept in step with the screen (rotation, safe areas, larger text).
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const bar = barRef.current;
    const parent = section?.parentElement;
    if (!section || !bar || !parent) return undefined;
    const measure = (): void => {
      const pad = Number.parseFloat(getComputedStyle(section).paddingBottom);
      const top = parent.getBoundingClientRect().top;
      setBox({
        h: parent.clientHeight,
        bottom: top + parent.clientHeight,
        bar: bar.offsetHeight + section.clientTop + (Number.isFinite(pad) ? pad : 0),
        hud: hudHeight(section),
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(bar);
    return () => {
      observer.disconnect();
    };
  }, []);
  const heights = box ? heightsOf(box) : null;

  // A drag on the bar (tabs + button): past the slop the sheet follows the finger; the release snaps (ui/sheet.ts).
  // The press's moves and release are followed on the window: the finger leaves the 44-px bar at once, and capturing
  // the pointer on the bar would retarget the click of a plain tab press away from its tab.
  const [dragH, setDragH] = useState<number | null>(null);
  const swallowClick = useRef(false);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopDrag.current?.();
    },
    [],
  );
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const section = sectionRef.current;
    if (e.button !== 0 || !section || !heights || stopDrag.current) return;
    swallowClick.current = false;
    const d: Drag = {
      id: e.pointerId,
      y0: e.clientY,
      h0: section.getBoundingClientRect().height,
      heights,
      dragging: false,
      samples: [{ y: e.clientY, t: performance.now() }],
    };
    const within = (h: number): number => Math.min(d.heights.full, Math.max(d.heights.collapsed, h));
    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== d.id) return;
      const dy = ev.clientY - d.y0;
      if (!d.dragging && Math.abs(dy) < SHEET.dragSlopPx) return;
      d.dragging = true;
      const now = performance.now();
      d.samples = [...recentSamples(d.samples, now), { y: ev.clientY, t: now }];
      setDragH(within(d.h0 - dy));
    };
    const stop = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stopDrag.current = null;
    };
    function end(ev: PointerEvent): void {
      if (ev.pointerId !== d.id) return;
      stop();
      if (!d.dragging) return;
      const cancelled = ev.type === 'pointercancel';
      // The click that ends a drag is not a tab choice.
      swallowClick.current = !cancelled;
      setDragH(null);
      if (cancelled) return;
      const now = performance.now();
      const first = recentSamples(d.samples, now)[0];
      const dt = first ? now - first.t : 0;
      const velocity = first && dt > 0 ? (ev.clientY - first.y) / dt : 0;
      dispatch({ type: 'release', height: within(d.h0 - (ev.clientY - d.y0)), velocity, heights: d.heights });
    }
    stopDrag.current = stop;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  // Collapsing hides the list: focus that was inside it moves to the handle.
  const before = useRef(sheet);
  useEffect(() => {
    if (before.current !== sheet && sheet === 'collapsed') {
      const body = document.getElementById(`${base}-panel`);
      if (body?.contains(document.activeElement)) toggleRef.current?.focus();
    }
    before.current = sheet;
  }, [sheet, base]);

  // Esc collapses the open sheet wherever the focus is — unless the sheet is inert (a window is open over it), the key
  // was already handled (the back stack closed a window) or is held (a held Esc that closed a window stops there).
  useEffect(() => {
    if (sheet === 'collapsed') return undefined;
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.repeat || e.defaultPrevented || sectionRef.current?.closest('[inert]')) return;
      e.preventDefault();
      dispatch({ type: 'escape' });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [sheet]);

  const full = sheet === 'full';
  useEffect(() => onFull?.(full), [onFull, full]);

  // The world outlines the current row's building while the sheet shows it (M2-29).
  const selected = sheet === 'collapsed' ? null : buildingOf(current);
  const notifySelect = useRef(onSelect);
  useLayoutEffect(() => {
    notifySelect.current = onSelect;
  });
  useEffect(() => {
    notifySelect.current?.(selected);
  }, [selected]);

  // A building tapped in the world, or a quest's target (a new object per tap).
  const [aim, setAim] = useState<Aim | null>(null);
  useEffect(() => {
    if (reveal)
      setAim({
        ...BASE_AIM,
        tab: tabOfBuilding(reveal.building),
        key: reveal.building,
        building: reveal.building,
        locked: null,
      });
  }, [reveal]);
  // What a quest tap says (role=status): where its target is, or a hint — a counter's, or why its row is not there —
  // also shown over the world just above the sheet (no layout shift); any press or key in the sheet dismisses it.
  const [news, setNews] = useState<News | null>(null);
  const say = useCallback((text: string, hint: boolean): void => {
    setNews((p) => ({ id: (p?.id ?? 0) + 1, text, hint }));
  }, []);
  const readGame = useGameReader();
  // A quest's target, or the «Край» Bloom progress's lowest building (M5-15, П3): its row, or a hint.
  const goTo = (target: QuestTarget): void => {
    const next = aimOf(target);
    if (next) {
      setAim(next);
      // No building to clear: the camera goes to the Sich (the hire row, the raid cards); «Культура» has no zone.
      const zone = zoneOf(next.tab);
      if (next.building === null && zone !== null) onZone?.(zone);
      return;
    }
    if (target.kind === 'tap') {
      // Taps go on the farm's ground: the camera there, the sheet down so the ground is free to tap.
      onZone?.('farm');
      dispatch({ type: 'escape' });
    }
    say(t(target.kind === 'tap' ? 'ui.quest.hint.tap' : 'ui.quest.hint.none'), true);
  };
  const onGo = (kind: QuestKind): void => {
    goTo(questTarget(readGame(), kind));
  };
  // A hint stays a few seconds; the read-out of a shown target is never on screen (the lit row says it).
  useEffect(() => {
    if (!news?.hint) return undefined;
    const timer = setTimeout(() => {
      setNews((p) => (p === news ? null : p));
    }, SHEET.hintMs);
    return () => {
      clearTimeout(timer);
    };
  }, [news]);
  // A lead from GameUi (M4-16): the hero's card; or the first purchase — armed once, shown when its tab is on screen.
  const [guide, setGuide] = useState<GuideState | null>(null);
  const guided = useGame(selectGuide, sameGuide);
  // A tab lead chooses as a press does; `select` is new each render, so the effect reads the latest through a ref.
  const choose = useRef(select);
  useLayoutEffect(() => {
    choose.current = select;
  });
  useEffect(() => {
    if (!lead) return;
    if (lead.kind === 'tab') {
      choose.current(lead.tab);
      // The window that led here is gone with the button pressed (UI-13 review): the focus would stay on the body, so
      // it goes to the tab chosen. A window still open over the sheet (a story beat) keeps it; GameUi then gives back
      // what the first window took, and never moves a focus that is not on the body.
      const active = document.activeElement;
      if (active === null || active === document.body)
        document.getElementById(`${base}-tab-${lead.tab}`)?.focus({ preventScroll: true });
      return;
    }
    if (lead.kind === 'hero') setAim(heroAim(lead.id));
    else if (lead.kind === 'nets') setAim({ ...NETS_AIM });
    // A new object per press: React bails out on the same reference, and a second press must lead again.
    else if (lead.kind === 'settings') setAim({ ...SETTINGS_AIM });
    else setGuide((g) => g ?? 'armed');
  }, [lead, base]);
  useEffect(() => {
    if (guide !== 'armed' || !guided || sheet === 'collapsed' || tab !== guided.tab) return;
    setGuide('shown');
    setAim({ ...BASE_AIM, ...guided, building: null, locked: null, quiet: true });
  }, [guide, guided, sheet, tab]);
  // The guide's rim stays until the first purchase (the target goes) or the player's first press in the list.
  const guideKey = guide === 'shown' && guided ? guided.key : null;
  // The reveal once its list is rendered (the effect below needs the row in the DOM).
  const [shown, setShown] = useState<Aim | null>(null);
  useEffect(() => {
    if (!aim) return undefined;
    // A quiet aim (the first purchase) only lights its row where the player already is: no tab or height change.
    setShown(aim);
    if (aim.quiet) return undefined;
    setTab(aim.tab);
    setFocusTab(aim.tab);
    setPage(aim.page);
    setFrom(null);
    dispatch({ type: aim.full ? 'full' : aim.half ? 'half' : 'open' });
    setCurrent(aim.key);
    setLit(aim.key);
    const timer = setTimeout(() => {
      setLit(null);
    }, SHEET.highlightMs);
    return () => {
      clearTimeout(timer);
    };
  }, [aim]);
  // Once the list shows the row: say what was found, let the camera clear the building, and scroll the row into view
  // (inside the list only) once the sheet stands at its height. Only a new reveal does this — later sheet moves and
  // resizes are the player's — so the rest is read from a ref.
  const latest = useRef({ onReveal, sheet, heights, box, t });
  useLayoutEffect(() => {
    latest.current = { onReveal, sheet, heights, box, t };
  });
  useEffect(() => {
    if (!shown) return undefined;
    const scroll = scrollRef.current;
    const section = sectionRef.current;
    const find = (): HTMLElement | null => scroll?.querySelector<HTMLElement>(`[data-target="${shown.key}"]`) ?? null;
    const { onReveal: notify, sheet: now, heights: hs, box: b, t: tr } = latest.current;
    // «Культура», the «Ще» pages and the «Походи» block are lazy chunks (M4-13, UI-11, M5-02): their rows may come a
    // moment later — wait for them as for the sheet's height.
    const raid = isRaidKey(shown.key);
    const net = isNetKey(shown.key);
    const waits = shown.tab === 'culture' || shown.page !== null || raid || net;
    const marker =
      shown.page !== null
        ? `[data-page="${shown.page}"]`
        : raid
          ? '[data-raids]'
          : net
            ? '[data-nets]'
            : '[data-culture]';
    let told = false;
    const tell = (row: HTMLElement | null): void => {
      if (told || !shown.half || shown.focus) return;
      told = true;
      const tab = tr(`ui.tab.${shown.tab}`);
      // A locked target, or no row at all (one this land does not show): the reason, never «lit».
      if (shown.locked) say(tr('ui.quest.locked', { reason: lockReason(tr, shown.locked) }), true);
      else if (!row) say(tr('ui.quest.missing'), true);
      else say(tr('ui.quest.shown', { tab }), false);
    };
    // The lazy tab has come (its heroes block stands): a row it lacks is missing, as on any tab.
    const loaded = (): boolean => !waits || scroll?.querySelector(marker) != null;
    const first = find();
    if (first || loaded()) tell(first);
    if (hs && b && now !== 'full' && shown.building !== null && !shown.quiet)
      notify?.(shown.building, b.bottom - hs[now], shown.half);
    if (!scroll || !section || (!first && loaded())) return undefined;
    // Into view above whatever sticks to the list's bottom (the node card); a culture card starts at the list's top, so
    // the picker above it scrolls wholly out (never half cut). Then the focus for «До героя»: this runs commits after the
    // story window closed, so it comes after `useDialogFocus`'s passive restore to the opener and wins.
    const align = isNodeKey(shown.key) || isHeroKey(shown.key) ? 'start' : 'nearest';
    const land = (row: HTMLElement): void => {
      scrollNearest(scroll, row, align);
      if (shown.focus) row.focus({ preventScroll: true });
    };
    // The list's height changes while the sheet snaps: measure once its height transition has ended (at once under
    // «менше руху», or when it already stands there). A slow frame can stretch the snap past its nominal time, so the
    // fallback checks every `snapMs` whether the sheet stands at its height (a transition that never reports).
    // Full is CSS (`100% - --hud-h`), the same height as `heights.full` (a culture node's reveal goes full, M4-16).
    const target = hs ? hs[now] : null;
    const standing = (): boolean => target === null || Math.abs(section.getBoundingClientRect().height - target) < 1;
    const ready = (): HTMLElement | null => {
      const row = find();
      return row && (lessMotion() || standing()) ? row : null;
    };
    const at = ready();
    if (at) {
      land(at);
      return undefined;
    }
    let checks = 0;
    const onEnd = (e: TransitionEvent): void => {
      if (e.target === section && e.propertyName === 'height' && ready()) finish();
    };
    const stop = (): void => {
      section.removeEventListener('transitionend', onEnd);
      clearInterval(timer);
    };
    const finish = (): void => {
      stop();
      const row = find();
      // A lazy tab that came without the row: missing; one that never came (its failure line says so): nothing.
      if (!row) {
        if (loaded()) tell(null);
        return;
      }
      tell(row);
      land(row);
    };
    section.addEventListener('transitionend', onEnd);
    const timer = setInterval(() => {
      checks += 1;
      if (ready() || (loaded() && !find()) || checks >= SHEET.revealChecks) finish();
    }, SHEET.snapMs);
    return stop;
  }, [shown, say]);

  // A «Ще» page (UI-11, Q4): opened from the menu at full height; «‹ Назад», Esc and the system back return to the menu
  // (one layer per press — the page is on the back stack while the sheet shows it; on the menu Esc collapses the sheet
  // and the system back is the browser's, Q14). A new page starts at its top.
  const openPage = (next: MorePage): void => {
    setPage(next);
    setFrom(null);
    dispatch({ type: 'full' });
  };
  const backToMenu = (): void => {
    setFrom(page);
    setPage(null);
  };
  useBackClose(backToMenu, tab === 'more' && page !== null && !collapsed);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [page]);

  // WAI-ARIA tabs, manual activation: arrows and Home/End move the focus; Enter/Space (a click) choose — so a
  // collapsed sheet never opens and the camera never moves while the player only looks along the tabs.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.indexOf(focusTab);
    const n = TABS.length;
    const to: Partial<Record<string, number>> = {
      ArrowRight: (i + 1) % n,
      ArrowLeft: (i - 1 + n) % n,
      Home: 0,
      End: n - 1,
    };
    const index = to[e.key];
    if (index === undefined) return;
    e.preventDefault();
    const next = TABS[index] ?? focusTab;
    setFocusTab(next);
    document.getElementById(`${base}-tab-${next}`)?.focus();
  };

  // Heights in px for collapsed/half (measured); full is CSS (up to the HUD); a drag sets its own.
  const height = dragH ?? (heights && sheet !== 'full' ? heights[sheet] : null);
  const style = {
    '--sheet-ms': `${String(SHEET.snapMs)}ms`,
    ...(height !== null && { height: `${String(height)}px` }),
  } as CSSProperties;
  const marks = { lit: lit ?? guideKey, current };
  // A quest's culture node (M4-16): the tree opens its card — one request per reveal, while it is the current target.
  const currentNode = nodeOf(current);
  const openNode = useMemo<OpenNode | null>(
    () => (currentNode === null || shown === null ? null : { id: currentNode }),
    [currentNode, shown],
  );
  // «Край»'s dot (M5-15, M5-09 input (a)): a reason the player already saw on the open tab this session stays quiet;
  // only a new one lights it again. Memory only — a reason that went out and comes back is new. The held bits catch up
  // one render late (an effect); that is never seen because `tabState.kray` is false while the sheet is up, and on
  // «Край» with the sheet up is the only time `onKray` adds bits.
  const [krayHeld, setKrayHeld] = useState(0);
  const krayWhy = tabState.krayWhy;
  const onKray = tab === 'kray' && !collapsed;
  useEffect(() => {
    setKrayHeld((h) => (onKray ? krayWhy : h & krayWhy));
  }, [onKray, krayWhy]);
  // A game replaced under the open tab (an import, a reset) may lock it again: back to «Хутір».
  const krayShut = tab === 'kray' && tabState.krayLock;
  useEffect(() => {
    if (krayShut) setTab('farm');
  }, [krayShut]);
  const dots: Readonly<Record<Tab, string | null>> = {
    farm: null,
    sich: tabState.sich ? 'ui.raids.claimable' : null,
    culture: tabState.culture ? 'ui.culture.claimable' : null,
    kray: tabState.kray && (krayWhy & ~krayHeld) !== 0 ? 'ui.kray.claimable' : null,
    more: tabState.more ? 'ui.quest.claimable' : null,
  };
  const lockOf: Readonly<Record<Tab, string | null>> = {
    farm: null,
    sich: null,
    culture: tabState.cultureLock === null ? null : `culture.${tabState.cultureLock}.unlock`,
    kray: tabState.krayLock ? 'ui.kray.soon' : null,
    more: null,
  };
  const described = (id: Tab): string | undefined =>
    [lockOf[id] && `${base}-why-${id}`, dots[id] && `${base}-dot-${id}`].filter(Boolean).join(' ') || undefined;
  return (
    <section
      ref={sectionRef}
      className={styles.panel}
      data-state={sheet}
      data-dragging={dragH !== null ? '' : undefined}
      style={style}
      // Anything the player does in the sheet ends the tapped row's «current» mark and a quest hint.
      onPointerDownCapture={() => {
        setCurrent(null);
        setNews(null);
      }}
      onKeyDownCapture={() => {
        setCurrent(null);
        setNews(null);
      }}
    >
      {/* One read-out for every quest tap; a hint also stands over the world just above the sheet (no list moves). */}
      <p className={styles.said} role="status">
        {news && <span key={news.id}>{news.text}</span>}
      </p>
      {news?.hint && (
        <p key={news.id} className={styles.hint} aria-hidden="true" data-hint="">
          {news.text}
        </p>
      )}
      <div
        ref={barRef}
        className={styles.bar}
        onPointerDown={onPointerDown}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {/* The bar is an oak beam (`frame` over `panel`, ADR 014); the frame's teeth hang over the list below it. */}
        <span className={styles.board} aria-hidden="true">
          <FrameArt id="panel" />
        </span>
        <span className={styles.beam} aria-hidden="true">
          <FrameArt id="frame" />
        </span>
        {/* The handle (UI-08): a pill on the beam's top edge, its tap box over the world above; a tap walks the states
            like the old ▼ (its description says what the next tap does), a drag moves the sheet as anywhere on the bar. First in
            the DOM, as on screen (it stands above the tabs). */}
        <button
          ref={toggleRef}
          type="button"
          className={styles.handle}
          data-handle=""
          aria-expanded={!collapsed}
          aria-controls={`${base}-panel`}
          aria-label={t('ui.sheet.handle')}
          aria-describedby={`${base}-handle-next`}
          onClick={() => {
            dispatch({ type: 'toggle' });
          }}
        />
        <div className={styles.tabs} role="tablist" aria-label={t('ui.tabs')} onKeyDown={onKeyDown}>
          {TABS.map((id) => (
            <button
              key={id}
              id={`${base}-tab-${id}`}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={id === tab}
              aria-disabled={isLocked(id) || undefined}
              aria-controls={isLocked(id) ? undefined : `${base}-panel`}
              aria-describedby={described(id)}
              tabIndex={id === focusTab ? 0 : -1}
              onClick={() => {
                select(id);
              }}
            >
              <span className={styles.tabIcon}>
                <Icon id={id === tab ? `tab-${id}` : `tab-${id}-dim`} />
                {/* The lock stands outside the 16-px icon (ui.md). */}
                {lockOf[id] !== null && (
                  <span className={styles.lock} data-lock="">
                    <Icon id="lock" />
                  </span>
                )}
              </span>
              <span className={styles.tabLabel}>{t(`ui.tab.${id}`)}</span>
              {dots[id] !== null && <span className={styles.dot} aria-hidden="true" data-dot="" />}
            </button>
          ))}
        </div>
        {TABS.map((id) => {
          const key = lockOf[id];
          return key === null ? null : (
            <span key={id} id={`${base}-why-${id}`} hidden>
              {t(key)}
            </span>
          );
        })}
        <span id={`${base}-handle-next`} hidden>
          {t(`ui.sheet.${sheet}`)}
        </span>
        {TABS.map((id) => {
          const key = dots[id];
          return key === null ? null : (
            <span key={id} id={`${base}-dot-${id}`} hidden>
              {t(key)}
            </span>
          );
        })}
      </div>
      <div
        id={`${base}-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-tab-${tab}`}
        tabIndex={0}
        hidden={collapsed}
        className={styles.body}
      >
        {/* The sheet's head (UI-10): the quest strip, its line ending in the buy-amount chip — «Забрати» and the chip are
            one action group that drops under the text whole (UI-15). On «Культура» the chip drives only the heroes: it
            stands in their block (M4-13 review); «Край» buys nothing by it (M5-15). */}
        {tab !== 'more' && (
          <div className={styles.head}>
            <QuestStrip
              onGo={onGo}
              picker={zoneOf(tab) !== null ? <ModeChip mode={mode} onChange={setMode} /> : undefined}
            />
          </div>
        )}
        {/* A «Ще» page's head (UI-11): «‹ Назад» to the menu, then the page's title on a plaque with the title band
            (ADR 014: 2 px crimson, 1 px gold under it). The plaque spans the head (a full-width host: its repeated grain
            stays on whole image px, frameFit); the button stands on it with a 2-px wood-0 gap on its right. */}
        {tab === 'more' && page !== null && (
          <div className={styles.pageHead}>
            <FrameArt id="plaque" />
            <button type="button" className={styles.back} aria-label={t('ui.back.label')} onClick={backToMenu}>
              <FrameArt id="control" />
              <Icon id="back" />
              <span className={styles.backText}>{t('ui.back')}</span>
            </button>
            <h2 className={styles.pageTitle}>{t(`ui.more.${page}`)}</h2>
          </div>
        )}
        <div
          ref={scrollRef}
          className={styles.scroll}
          data-scroll=""
          onPointerDownCapture={() => {
            setGuide((g) => (g === 'shown' ? 'off' : g));
          }}
        >
          {/* A list page: the rows, then floor boards over the rest of the sheet (UI-10 art review). */}
          {tab === 'farm' && (
            <div className={styles.listPage}>
              {nets && <LazySlot of={NETS_BLOCK} props={{ lit: netSlotOf(lit), current: netSlotOf(current) }} />}
              <FarmList mode={mode} marks={marks} />
              <ListFloor />
            </div>
          )}
          {tab === 'sich' && (
            <div className={styles.listPage}>
              <LazySlot
                of={RAIDS_BLOCK}
                props={{ onChoose: onChooseRaid, lit: raidSlotOf(lit), current: raidSlotOf(current) }}
              />
              <SichList mode={mode} marks={marks} />
              <ListFloor />
            </div>
          )}
          {tab === 'culture' && (
            <LazySlot
              of={CULTURE_TAB}
              props={{
                mode,
                picker: <ModeChip mode={mode} onChange={setMode} />,
                lit,
                current,
                openNode,
                sheet,
              }}
            />
          )}
          {tab === 'kray' && <LazySlot of={KRAY_TAB} props={{ onTarget: goTo }} />}
          {tab === 'more' &&
            (page === null ? (
              <LazySlot of={MORE_MENU} props={{ onOpen: openPage, from }} />
            ) : (
              // A page, then the lists' floor boards over whatever is left of the sheet (UI-17 art review: a short
              // page — «Завдання» — ended on flat wood 0 next to planked lists). A long page (Settings) keeps its text
              // on wood 0: planks under it would need a board layer per 54 px of scroll (FrameArt; a `--px` tiled
              // grain seams at 412@3.5), and the floor then has no room left — nothing drawn.
              <div key={page} className={styles.listPage}>
                {page === 'quests' ? (
                  <LazySlot of={QUESTS_PAGE} props={{ onGo }} />
                ) : (
                  <LazySlot of={PAGE_CHUNKS[page]} props={NO_PROPS} />
                )}
                <ListFloor />
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}
