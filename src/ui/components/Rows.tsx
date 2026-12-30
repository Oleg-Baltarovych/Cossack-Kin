// Building rows (SPEC §6.1; plan M1-17): what a level costs, what it gives, and — when the button is off — why.
// Each row reads only its own view, so a tick that changes the ducats re-renders a row only when its price,
// affordability or income did change. Names, prices and reasons all come from the core's selectors.
import { memo, useCallback, useId, type CSSProperties, type ReactNode } from 'react';
import type { SichBuildingId, SichUnlock } from '../../content/sich.ts';
import type { BuildingId } from '../../content/lands.ts';
import type { BuyMode } from '../../core/economy.ts';
import { shortfall, type AffordCurrency } from '../../core/hint-selectors.ts';
import { farmRowView, hireView, sichRowView, type BuyBlock } from '../../core/selectors.ts';
import type { GameState } from '../../core/state.ts';
import { sameView, useAct, useGame } from '../hooks/useGame.ts';
import { useHop } from '../hooks/useHop.ts';
import { useText, type Text } from '../hooks/useText.ts';
import type { Big } from '../../core/big.ts';
import type { UiIconId } from '../icons.ts';
import { ATLAS_DIR } from '../atlasSource.ts';
import { THUMBS, thumbAt, type ThumbId } from '../thumbs.ts';
import { formatShortDuration } from '../../i18n/index.ts';
import { AdSlot, GuestSlot } from '../adsHost.ts';
import { Surface } from './Surface.tsx';
import { Icon } from './Icon.tsx';
import styles from './Rows.module.css';

function blockText(text: Text, blocked: Exclude<BuyBlock, 'locked'> | 'kharch'): string | null {
  return blocked === null ? null : text.t(`ui.block.${blocked}`);
}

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

/**
 * When the steady income brings `price` («3 хв», «≈ 2 год»), under it on the button that waits for the money; with no
 * income, or past `AFFORD.maxShowSec`, plain «бракує». Its own subscription: the row around it stays tick-stable.
 */
function WaitFor({ price, currency }: { readonly price: Big; readonly currency: AffordCurrency }) {
  const { t, lang } = useText();
  const select = useCallback(
    (s: GameState): string => {
      const f = shortfall(s, price, currency, true);
      if (f.affordInSec === null) return t('ui.row.short');
      return f.affordUnder
        ? t('ui.hint.affordUnder')
        : t(f.affordApprox ? 'ui.hint.affordApprox' : 'ui.hint.afford', {
            duration: formatShortDuration(lang, f.affordInSec),
          });
    },
    [price, currency, t, lang],
  );
  return <span className={styles.wait}>{useGame(select)}</span>;
}

const selectLand = (s: GameState) => s.village.id;

/** A row's picture: the building (ui/thumbs.ts), or an icon for the hire. Decorative: the row names it. */
function Picture({ id }: { readonly id: ThumbId }) {
  const land = useGame(selectLand);
  const cells: readonly ThumbId[] = THUMBS[land];
  const i = cells.indexOf(id);
  const at = thumbAt(i);
  return (
    <span className={styles.tile} aria-hidden="true">
      {i >= 0 && (
        <span
          className={styles.thumb}
          style={{
            backgroundImage: `url("${ATLAS_DIR}${land}-thumbs.png")`,
            backgroundPosition: `${String(-at.x)}px ${String(-at.y)}px`,
          }}
        />
      )}
    </span>
  );
}

/** «+1,3тис./с» (Q16 compact form) as one unbreakable token. */
function rate(text: Text, value: Big): ReactNode {
  return <span className={styles.rate}>{text.t('ui.hud.perSec', { value: text.short(value) })}</span>;
}

/** How a row's reason reads: quiet `meta`, a crimson shortage the player must act on, or a lock. */
type Tone = 'quiet' | 'short' | 'locked';

/** Shows a building in the world: `built` — it stands there; else its place, still empty. */
export type ShowBuilding = (id: BuildingId | SichBuildingId, name: string, built: boolean) => void;

interface RowProps {
  readonly picture: ReactNode;
  /** A press on the card anywhere but its controls (owner 2026-12-30): the building in the world. */
  readonly onShow?: (() => void) | undefined;
  readonly name: string;
  readonly level: string;
  /** What the purchase adds, by the level. */
  readonly gain?: ReactNode;
  /** The row's second line; null shows none (a closed row: its condition is the note). */
  readonly info: ReactNode | null;
  /** A line under the info (the fair building's «Ярмарковий день», M8-08). */
  readonly extra?: ReactNode;
  /** Why the button is off (null = it is on). */
  readonly note: string | null;
  readonly tone?: Tone;
  /** The icon before the reason: the missing currency, kharch or the lock. */
  readonly icon?: UiIconId | undefined;
  /** The money the button waits for: the wait stands on it, under the price. */
  readonly waits?: { readonly price: Big; readonly currency: AffordCurrency } | undefined;
  /** «Найвигідніше» (core `bestBuy`, Q6/Q7): a tag on the card, read out with the button. */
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
  picture,
  onShow,
  name,
  level,
  gain,
  info,
  extra,
  note,
  tone = 'quiet',
  icon,
  waits,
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
      className={[styles.row, highlighted ? styles.lit : ''].join(' ').trim()}
      data-building={building}
      data-target={target}
      data-best={best ? '' : undefined}
      aria-current={current ? 'true' : undefined}
    >
      <Surface kind="card" />
      {onShow ? (
        // Its `::after` spans the card, under the card's own controls.
        <button
          type="button"
          className={styles.show}
          data-show=""
          aria-label={t('ui.row.show', { name })}
          onClick={onShow}
        >
          {picture}
        </button>
      ) : (
        picture
      )}
      <div className={styles.text}>
        <p className={styles.head}>
          <span className={styles.name}>{name}</span>
          <span className={styles.level}>{level}</span>
          {gain}
        </p>
        {info !== null && <div className={styles.info}>{info}</div>}
        {extra}
        {note !== null && (
          // Short of money: the button itself says so (greyed, with the wait), the words are for readers.
          <p
            id={noteId}
            className={waits ? styles.hiddenNote : TONE_CLASS[tone]}
            data-note={waits ? 'hidden' : undefined}
          >
            {icon && <Icon id={icon} />}
            <span className={styles.noteText}>{note}</span>
          </p>
        )}
      </div>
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
        {waits && <WaitFor price={waits.price} currency={waits.currency} />}
      </button>
      {/* «Найкраще» on the card's top edge, over the button: a fixed slot — the mark moving never shifts the list. The
          short word fits over the button; readers hear the full «Найвигідніше». */}
      {best && (
        <>
          <span className={styles.badge} aria-hidden="true" data-badge="">
            {t('ui.hint.bestShort')}
          </span>
          <span id={bestId} hidden>
            {t('ui.hint.best')}
          </span>
        </>
      )}
    </li>
  );
}

interface BuildingRowProps<Id> {
  readonly id: Id;
  readonly mode: BuyMode;
  readonly highlighted?: boolean;
  readonly current?: boolean;
  readonly onShow?: ShowBuilding | undefined;
}

export const FarmRow = memo(function FarmRow({
  id,
  mode,
  highlighted = false,
  current = false,
  onShow,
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
  return (
    <Row
      picture={<Picture id={id} />}
      onShow={
        onShow &&
        (() => {
          onShow(id, name, v.level > 0);
        })
      }
      name={name}
      level={text.t('ui.row.level', { level: v.level })}
      // One delta (audit M5): what the purchase adds; at the cap the income itself, without «+».
      gain={
        top ? (
          <span className={[styles.income, styles.rate].join(' ')}>
            {text.t('ui.row.income', { value: text.short(v.incomeNow) })}
          </span>
        ) : (
          <span className={styles.delta}>{rate(text, v.gain)}</span>
        )
      }
      info={
        v.nextMilestone && (
          <span className={styles.milestone}>
            <span className={styles.bar} aria-hidden="true">
              <span className={styles.fill} style={{ '--p': v.milestoneShare } as CSSProperties} />
            </span>
            {text.t('ui.row.milestone', { mult: v.nextMilestone.mult, level: v.nextMilestone.level })}
          </span>
        )
      }
      // The fair day's line (M8-08): a lazy slot in the built fair's row; it shows while the fair runs or one can start.
      // «Товар дня» (M6-15): a lazy slot too; it shows in the day's row alone.
      extra={
        <>
          <GuestSlot place="deal" id={id} />
          {fair && v.level > 0 && <AdSlot place="fair" />}
        </>
      }
      note={blockText(text, v.blocked)}
      waits={v.blocked === 'ducats' ? { price: v.price, currency: 'ducats' } : undefined}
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
  onShow,
}: BuildingRowProps<SichBuildingId>) {
  const select = useCallback((s: GameState) => sichRowView(s, id, mode), [id, mode]);
  const v = useGame(select, sameView);
  const act = useAct();
  const text = useText();
  const name = text.t(v.nameKey);
  const top = v.blocked === 'max';
  const locked = v.blocked === 'locked';
  const price = top ? text.t('ui.price.none') : text.t('ui.price.glory', { value: text.num(v.price) });
  return (
    <Row
      picture={<Picture id={id} />}
      onShow={
        onShow &&
        (() => {
          onShow(id, name, v.level > 0);
        })
      }
      name={name}
      level={text.t('ui.row.level', { level: v.level })}
      // A closed row says its condition once, in the note (UI-10 review): its description would repeat it.
      info={locked ? null : <span className={styles.desc}>{text.t(v.descKey)}</span>}
      note={locked ? unlockText(text, v.unlock) : blockText(text, v.blocked)}
      tone={locked ? 'locked' : 'quiet'}
      icon={locked ? 'lock' : undefined}
      waits={v.blocked === 'glory' ? { price: v.price, currency: 'glory' } : undefined}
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
      picture={
        <span className={styles.tile} aria-hidden="true">
          <Icon id="cossack" big />
        </span>
      }
      name={text.t('ui.hire.name')}
      level={text.t('ui.hire.level', { count: v.cossacks, max: v.maxCossacks })}
      gain={!full && <span className={styles.count}>{text.t('ui.hire.count', { count: v.count })}</span>}
      info={<span className={styles.desc}>{text.t('ui.hire.desc', { kharch: v.kharchPerCossack })}</span>}
      note={blockText(text, v.blocked)}
      tone={full ? 'short' : 'quiet'}
      icon={full ? 'kharch' : undefined}
      waits={v.blocked === 'ducats' ? { price: v.price, currency: 'ducats' } : undefined}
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
