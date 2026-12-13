// Building rows (SPEC §6.1; plan M1-17): what a level costs, what it gives, and — when the button is off — why.
// Each row reads only its own view, so a tick that changes the ducats re-renders a row only when its price,
// affordability or income did change. Names, prices and reasons all come from the core's selectors.
import { memo, useCallback, useId, type ReactNode } from 'react';
import type { SichBuildingId, SichUnlock } from '../../content/sich.ts';
import type { BuildingId } from '../../content/lands.ts';
import type { BuyMode } from '../../core/economy.ts';
import type { AffordCurrency } from '../../core/hint-selectors.ts';
import { farmRowView, hireView, sichRowView, type BuyBlock } from '../../core/selectors.ts';
import type { GameState } from '../../core/state.ts';
import { sameView, useAct, useGame } from '../hooks/useGame.ts';
import { useHop } from '../hooks/useHop.ts';
import { useText, type Text } from '../hooks/useText.ts';
import type { Big } from '../../core/big.ts';
import type { UiIconId } from '../icons.ts';
import { AD_PLACES, usePlacesReady } from '../adsHost.ts';
import { FrameArt } from './FrameArt.tsx';
import { Icon } from './Icon.tsx';
import { LazySlot } from './LazySlot.tsx';
import { ShortBy } from './ShortBy.tsx';
import styles from './Rows.module.css';

function blockText(text: Text, blocked: Exclude<BuyBlock, 'locked'> | 'kharch'): string | null {
  return blocked === null ? null : text.t(`ui.block.${blocked}`);
}

/** The icon of what is short (ADR 014: a shortage is crimson with its icon, never by colour alone); none otherwise. */
const SHORT_ICON: Readonly<Partial<Record<NonNullable<BuyBlock> | 'kharch', UiIconId>>> = {
  ducats: 'ducat',
  glory: 'glory',
  kharch: 'kharch',
};

function unlockText(text: Text, u: SichUnlock): string | null {
  switch (u.kind) {
    case 'start':
      return null;
    case 'farmAll':
      return text.t('ui.unlock.farmAll', { level: u.level });
    case 'land':
      return text.t('ui.unlock.land', { land: u.land });
  }
}

/** A button's price: the currency's icon and the compact number on one line (plan M2-14); `null` = nothing to buy. */
function priceTag(text: Text, icon: 'ducat' | 'glory', value: Big | null): ReactNode {
  if (value === null) return text.t('ui.price.none');
  return (
    <span className={styles.price}>
      <Icon id={icon} fallback={text.t(icon === 'ducat' ? 'ui.price.ducatsAbbr' : 'ui.price.gloryAbbr')} />
      <span>{text.short(value)}</span>
    </span>
  );
}

/** A row closed by a condition (audit M10): its button shows the lock, never a grey price — the condition is the note. */
function lockedTag(text: Text): ReactNode {
  return (
    <span className={styles.price}>
      <Icon id="lock" />
      <span>{text.t('ui.row.locked')}</span>
    </span>
  );
}

/** «+1,3тис./с» (Q16 compact form) as one unbreakable token. */
function rate(text: Text, value: Big): ReactNode {
  return <span className={styles.rate}>{text.t('ui.hud.perSec', { value: text.short(value) })}</span>;
}

/** How a row's reason reads (ADR 014): quiet `meta`, a crimson shortage the player must act on, or a lock. */
type Tone = 'quiet' | 'short' | 'locked';

interface RowProps {
  readonly name: string;
  readonly level: string;
  /** The row's second line; null shows none (a closed row: its condition is the note). */
  readonly info: ReactNode | null;
  /** A line under the info (the fair building's «Ярмарковий день», M8-08). */
  readonly extra?: ReactNode;
  /** Why the button is off (null = it is on). */
  readonly note: string | null;
  readonly tone?: Tone;
  /** The icon before the reason: the missing currency, kharch or the lock. */
  readonly icon?: UiIconId | undefined;
  /**
   * The nearest unaffordable row of its list (Q8): the reason becomes «Бракує N · ≈ час» for this price — read live by
   * `ShortBy`, so only it follows the ticks.
   */
  readonly live?: { readonly price: Big; readonly currency: AffordCurrency } | undefined;
  /** The note is read out (the button's description) but not shown: a ducat shortage below the nearest one. */
  readonly noteHidden?: boolean;
  /** «Найвигідніше» (core `bestBuy`, Q6/Q7): a word and a rim, read out with the button. */
  readonly best?: boolean;
  /** The button's face (icon + compact number); its accessible name is `buyLabel`. */
  readonly price: ReactNode;
  readonly buyLabel: string;
  readonly disabled: boolean;
  /** The buy mode the price is for: a switch of mode that enables the button is no «became affordable» hop. */
  readonly mode: BuyMode;
  readonly onBuy: () => void;
  /** The building id (the bottom sheet scrolls to `data-building` when its plot is tapped, M2-13). */
  readonly building?: string;
  /** What a reveal scrolls to (`data-target`, M3-15): the building id, `hire`. */
  readonly target?: string;
  /** Lit for a moment after its building was tapped in the world (or its quest on the strip, M3-15). */
  readonly highlighted?: boolean;
  /** The row of the building just tapped (aria-current), until the player does something else in the sheet. */
  readonly current?: boolean;
}

const TONE_CLASS: Readonly<Record<Tone, string | undefined>> = {
  quiet: styles.note,
  short: styles.short,
  locked: styles.locked,
};

function Row({
  name,
  level,
  info,
  extra,
  note,
  tone = 'quiet',
  icon,
  live,
  noteHidden = false,
  best = false,
  price,
  buyLabel,
  disabled,
  mode,
  onBuy,
  building,
  target,
  highlighted = false,
  current = false,
}: RowProps) {
  const { t } = useText();
  const noteId = useId();
  const bestId = useId();
  const hop = useHop<HTMLButtonElement>(!disabled, mode);
  const described = [best ? bestId : '', note !== null ? noteId : ''].filter(Boolean).join(' ');
  return (
    <li
      className={[
        styles.row,
        best ? styles.best : '',
        best && disabled ? styles.bestOff : '',
        highlighted ? styles.lit : '',
      ]
        .join(' ')
        .trim()}
      data-building={building}
      data-target={target}
      data-best={best ? '' : undefined}
      aria-current={current ? 'true' : undefined}
    >
      {/* One floor board per row (UI-10 art review): its seam with the next is in the art. */}
      <FrameArt id="board" />
      <div className={styles.text}>
        <p className={styles.head}>
          <span className={styles.name}>{name}</span>
          <span className={styles.level}>{level}</span>
        </p>
        {info !== null && <div className={styles.info}>{info}</div>}
        {extra}
        {note !== null && (
          <p
            id={noteId}
            className={[styles.tail, TONE_CLASS[live ? 'quiet' : tone] ?? '', noteHidden ? styles.hiddenNote : '']
              .join(' ')
              .trim()}
            data-note={noteHidden ? 'hidden' : undefined}
          >
            {/* A live shortage puts its icon next to its number (ShortBy). */}
            {icon && !live && <Icon id={icon} />}
            <span className={styles.noteText}>
              {live ? (
                <ShortBy price={live.price} currency={live.currency} fallback={note} urgent={tone === 'short'} />
              ) : (
                note
              )}
            </span>
          </p>
        )}
      </div>
      {/* The button and its badge: at normal text the box is `display: contents` (the badge rides the row's top rim);
          at larger text it is the price's own cell under the name (UI-15) and the badge sits on the button's top edge. */}
      <span className={styles.buyBox}>
        <button
          ref={hop}
          type="button"
          className={styles.buy}
          disabled={disabled}
          aria-label={buyLabel}
          aria-describedby={described === '' ? undefined : described}
          onClick={onBuy}
        >
          {price}
        </button>
        {/* «Найвигідніше» on the row's top edge, over the button (UI-10 review): a badge in a fixed slot — the mark moving
          never changes a row's height or shifts the list. */}
        {best && (
          <>
            {/* The badge's short word fits over the button on 360 (12 glyphs would cover the level); readers hear the
              full «Найвигідніше». */}
            <span className={styles.badge} aria-hidden="true" data-badge="">
              <span className={styles.badgeText}>{t('ui.hint.bestShort')}</span>
            </span>
            <span id={bestId} hidden>
              {t('ui.hint.best')}
            </span>
          </>
        )}
      </span>
    </li>
  );
}

interface BuildingRowProps<Id> {
  readonly id: Id;
  readonly mode: BuyMode;
  readonly highlighted?: boolean;
  readonly current?: boolean;
  /**
   * The first row of its list the money does not reach (the list says which, from core row views; M4-16a, Q8): only it
   * says «Бракує N · ≈ час». A row alone (tests, no list) is not.
   */
  readonly nearest?: boolean;
}

const FAIR_PROPS = { place: 'fair' } as const;

/** The fair day's line (M8-08): a lazy slot in the built fair's row; it shows while the fair runs or one can start. */
function FairSlot() {
  return usePlacesReady() ? <LazySlot of={AD_PLACES} props={FAIR_PROPS} /> : null;
}

export const FarmRow = memo(function FarmRow({
  id,
  mode,
  highlighted = false,
  current = false,
  nearest = false,
  best = false,
  fair = false,
}: BuildingRowProps<BuildingId> & {
  /** The row under «Найвигідніше» (core `bestBuy` for the picker's mode; the list says which). */
  readonly best?: boolean;
  /** The land's fair building (`LandDef.fairBuilding`): its row carries the fair day's line. */
  readonly fair?: boolean;
}) {
  const select = useCallback((s: GameState) => farmRowView(s, id, mode), [id, mode]);
  const v = useGame(select, sameView);
  const act = useAct();
  const text = useText();
  const name = text.t(v.nameKey);
  const top = v.blocked === 'max';
  const price = top ? text.t('ui.price.none') : text.t('ui.price.ducats', { value: text.num(v.price) });
  const short = v.blocked === 'ducats';
  return (
    <Row
      name={name}
      level={text.t('ui.row.level', { level: v.level })}
      info={
        <>
          {/* One delta (audit M5): what the purchase adds; at the cap the income itself, without «+». */}
          {top ? (
            <span className={[styles.income, styles.rate].join(' ')}>
              {text.t('ui.row.income', { value: text.short(v.incomeNow) })}
            </span>
          ) : (
            <span className={styles.delta}>{rate(text, v.gain)}</span>
          )}
          {v.milestoneLeft !== null && v.nextMilestone && (
            <span className={styles.milestone}>
              {text.t('ui.row.milestone', { mult: v.nextMilestone.mult, left: v.milestoneLeft })}
            </span>
          )}
        </>
      }
      extra={fair && v.level > 0 ? <FairSlot /> : null}
      note={blockText(text, v.blocked)}
      icon={short ? 'ducat' : undefined}
      live={short && nearest ? { price: v.price, currency: 'ducats' } : undefined}
      noteHidden={short && !nearest}
      best={best}
      price={priceTag(text, 'ducat', top ? null : v.price)}
      buyLabel={text.t('ui.row.buy', { count: v.count, name, price })}
      disabled={v.blocked !== null}
      mode={mode}
      onBuy={() => {
        act({ type: 'buyBuilding', id, mode });
      }}
      building={id}
      target={id}
      highlighted={highlighted}
      current={current}
    />
  );
});

export const SichRow = memo(function SichRow({
  id,
  mode,
  highlighted = false,
  current = false,
  nearest = false,
}: BuildingRowProps<SichBuildingId>) {
  const select = useCallback((s: GameState) => sichRowView(s, id, mode), [id, mode]);
  const v = useGame(select, sameView);
  const act = useAct();
  const text = useText();
  const name = text.t(v.nameKey);
  const top = v.blocked === 'max';
  const locked = v.blocked === 'locked';
  const price = top ? text.t('ui.price.none') : text.t('ui.price.glory', { value: text.num(v.price) });
  const short = v.blocked === 'glory';
  return (
    <Row
      name={name}
      level={text.t('ui.row.level', { level: v.level })}
      // A closed row says its condition once, in the note (UI-10 review): its description would repeat it.
      info={locked ? null : <span className={styles.desc}>{text.t(v.descKey)}</span>}
      note={locked ? unlockText(text, v.unlock) : blockText(text, v.blocked)}
      tone={locked ? 'locked' : short ? 'short' : 'quiet'}
      icon={locked ? 'lock' : v.blocked === null ? undefined : SHORT_ICON[v.blocked]}
      live={short && nearest ? { price: v.price, currency: 'glory' } : undefined}
      price={locked ? lockedTag(text) : priceTag(text, 'glory', top ? null : v.price)}
      buyLabel={locked ? text.t('ui.row.lockedLabel', { name }) : text.t('ui.row.buy', { count: v.count, name, price })}
      disabled={v.blocked !== null}
      mode={mode}
      onBuy={() => {
        act({ type: 'buySich', id, mode });
      }}
      building={id}
      target={id}
      highlighted={highlighted}
      current={current}
    />
  );
});

/**
 * The hire row (plan M2-14): the shared ×1/×10/×25/Max picker applies — the selector says how many the button hires
 * and for how much, and the button sends exactly that count (enabled ⇔ the reducer accepts it, tested on selectors).
 * The list's one ducat row: short of ducats it says by how much and when (UI-10).
 */
export const HireRow = memo(function HireRow({
  mode,
  highlighted = false,
  current = false,
}: {
  readonly mode: BuyMode;
  /** Lit for a moment after a hire quest was tapped on the strip (M3-15). */
  readonly highlighted?: boolean;
  readonly current?: boolean;
}) {
  const select = useCallback((s: GameState) => hireView(s, mode), [mode]);
  const v = useGame(select, sameView);
  const act = useAct();
  const text = useText();
  const full = v.blocked === 'kharch';
  const price = full ? text.t('ui.price.none') : text.t('ui.price.ducats', { value: text.num(v.price) });
  return (
    <Row
      name={text.t('ui.hire.name')}
      level={text.t('ui.hire.level', { count: v.cossacks, max: v.maxCossacks })}
      info={
        <>
          <span className={styles.desc}>{text.t('ui.hire.desc', { kharch: v.kharchPerCossack })}</span>
          {!full && <span className={styles.count}>{text.t('ui.hire.count', { count: v.count })}</span>}
        </>
      }
      note={blockText(text, v.blocked)}
      tone={v.blocked === null ? 'quiet' : 'short'}
      icon={v.blocked === null ? undefined : SHORT_ICON[v.blocked]}
      live={v.blocked === 'ducats' ? { price: v.price, currency: 'ducats' } : undefined}
      price={priceTag(text, 'ducat', full ? null : v.price)}
      buyLabel={full ? text.t('ui.hire.buttonFull') : text.t('ui.hire.button', { count: v.count, price })}
      disabled={v.blocked !== null}
      mode={mode}
      onBuy={() => {
        act({ type: 'hire', n: v.count });
      }}
      target="hire"
      highlighted={highlighted}
      current={current}
    />
  );
});

/** Floor boards over the list's empty rest (UI-10 art review): more of the rows' boards, never scroll height. */
const FLOOR_BOARDS = 12;

export function ListFloor() {
  return (
    <div className={styles.floor} aria-hidden="true">
      {Array.from({ length: FLOOR_BOARDS }, (_, i) => (
        <span key={i} className={styles.floorBoard}>
          <FrameArt id="board" />
        </span>
      ))}
    </div>
  );
}
