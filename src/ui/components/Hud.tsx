// The top HUD (SPEC §6.1 «Оболонка M4.5», plan UI-08): two rows on an oak `frame` over a plank `panel` (ADR 014), the
// рушник at the middle of its lower edge. Row 1: ducats and glory, each with its income chip (→ sources, M4-14), and
// the gear (→ «Ще» › Налаштування). Row 2: kharch with the cossacks it feeds, the wind (an icon only, centred over the
// рушник), defence and the army's power — buttons too (UI-09): kharch and defence open a short explanation, the power
// its sources. Each row clips its controls' tap boxes to its band (row 1 down to the middle of the gap, row 2 below
// it), so no two tap boxes meet. Its height is fixed — 96 logical px under the safe area, the M4 HUD's at normal text (Q18:
// `FRAMING.windowTop` and the world's framing stay; at larger text at least 96, taller only when its content needs it,
// UI-15) — and it is the shared token `--hud-h` on the root (plan M2-13):
// the tier banner stands under it and the full bottom sheet reaches up to it. Numbers are compact (Q16, `short`);
// each value has its icon and, for screen readers, its word with the full number (SPEC §6.8: never a colour alone).
import { memo, useLayoutEffect, useRef } from 'react';
import { Big } from '../../core/big.ts';
import { hudView } from '../../core/selectors.ts';
import { sameView, useGame } from '../hooks/useGame.ts';
import { useCounter } from '../hooks/useCounter.ts';
import { useText } from '../hooks/useText.ts';
import { useOpenExplain, useOpenSources, type SourceField } from '../sources.ts';
import { FrameArt } from './FrameArt.tsx';
import type { StartIconId } from '../icons.ts';
import { Icon } from './Icon.tsx';
import { Rushnyk } from './Rushnyk.tsx';
import styles from './Hud.module.css';

/** The screen-reader twin: re-renders only when its formatted text changes (not on every tick of the amount). */
const FullValue = memo(function FullValue({ text }: { readonly text: string }) {
  return <span className={styles.exact}>{text}</span>;
});

/**
 * A currency amount (plan M2-26, SPEC §6.7): the number on screen rolls to a new amount (useCounter) and is hidden
 * from screen readers; its visually hidden twin gives the word and the full value at once. `data-counter` is where the
 * coins fly (CoinFlight).
 */
function Amount({
  currency,
  value,
  format,
  full,
}: {
  readonly currency: 'ducats' | 'glory';
  readonly value: Big;
  readonly format: (v: Big) => string;
  readonly full: string;
}) {
  const rolling = useCounter<HTMLSpanElement>(value, format);
  return (
    <>
      <span ref={rolling} className={styles.amount} data-counter={currency} aria-hidden="true" />
      <FullValue text={full} />
    </>
  );
}

/** Where the amount goes in «+{value}/с» (a private-use mark, never text): the unit is split off to wrap, not drop. */
const MARK = '\u{E000}';

/**
 * The income line: a raised chip that opens its sources (M4-14); its tap box is the whole currency block. On screen the
 * compact rate (Q16) and its unit «/с» — never dropped (without it the rate reads as a total, UI-15 review). Its text
 * is one plain span «+43,2млн/с» (one glyph run: the pixels of every HUD shot, and what a locator or a reading cursor
 * finds). While row 1 is too short for both chips (`data-wrap`, `hudFit.ts`), that span steps aside (hidden, still
 * measured) and a twin draws the number and «/с» as two atomic boxes from its data attributes, so «/с» drops under
 * the number whole on every platform (a plain run may break only after «/»). Its name says the full rate.
 */
function Rate({ field, what, rate }: { readonly field: SourceField; readonly what: string; readonly rate: Big }) {
  const { t, num, short } = useText();
  const open = useOpenSources();
  const shown = short(rate);
  const [head = '', unit = ''] = t('ui.hud.perSec', { value: MARK }).split(MARK);
  return (
    <button
      type="button"
      className={styles.rate}
      data-chip={field}
      aria-label={t('ui.sources.label', { what, value: t('ui.hud.perSec', { value: num(rate) }) })}
      onClick={() => {
        open(field);
      }}
    >
      <span className={styles.line}>{t('ui.hud.perSec', { value: shown })}</span>
      <span className={styles.wrapped} aria-hidden="true" data-num={`${head}${shown}`} data-unit={unit} />
    </button>
  );
}

type IconName = StartIconId;

/**
 * A row-2 stat that opens its window (UI-09 + review): one button per stat — each number a raised face, its icon beside
 * it (never inside the face). Its tap box is its whole slot of the row, up to the middle of the gap above and down to
 * the HUD's lower edge (row 2 clips it). Its name is the words with the full values and what the tap opens.
 */
function HudButton({
  parts,
  name,
  chip,
  onOpen,
}: {
  /** `short`: a shortage the player must act on — crimson on a sunken wood-0 face beside its icon (ADR 014). */
  readonly parts: readonly { readonly icon: IconName; readonly shown: string; readonly short?: boolean }[];
  readonly name: string;
  readonly chip: string;
  readonly onOpen: () => void;
}) {
  return (
    <li className={styles.stat}>
      <button type="button" className={styles.statButton} data-chip={chip} onClick={onOpen}>
        {parts.map((p) => (
          <span key={p.icon} className={styles.part}>
            <Icon id={p.icon} />
            <span className={styles.face} aria-hidden="true" data-short={p.short ? '' : undefined}>
              {p.shown}
            </span>
          </span>
        ))}
        <span className={styles.exact}>{name}</span>
      </button>
    </li>
  );
}

export const Hud = memo(function Hud({ onSettings }: { readonly onSettings?: () => void }) {
  const v = useGame(hudView, sameView);
  const { t, num, short } = useText();
  const openSources = useOpenSources();
  const explain = useOpenExplain();
  const ref = useRef<HTMLElement>(null);
  // Larger text and worst-case numbers (UI-15): row 1's rates wrap «/с», a row-2 half stacks — a lazy chunk (`hudFit`,
  // the start scripts' budget); until it arrives the HUD keeps its one-line layout.
  useLayoutEffect(() => {
    const el = ref.current;
    let stop: (() => void) | null = null;
    let live = true;
    if (el)
      void import('../hudFit.ts').then((m) => {
        if (live) stop = m.fitHud(el);
      });
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const apply = (): void => {
      root.style.setProperty('--hud-h', `${String(el.offsetHeight)}px`);
    };
    apply();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      root.style.removeProperty('--hud-h');
    };
  }, []);
  const ducats = t('ui.hud.ducats');
  const glory = t('ui.hud.glory');
  // Whole points, as the «Походи» block shows the same power (Raids.tsx `selectPower`).
  const power = Math.floor(v.power);
  return (
    <header ref={ref} className={styles.hud}>
      {/* The planks stop above the frame's teeth: the gaps between them show the sky. */}
      <span className={styles.board} aria-hidden="true">
        <FrameArt id="panel" />
      </span>
      <FrameArt id="frame" />
      <div className={styles.row1}>
        <p className={styles.currency}>
          <Icon id="ducat" />
          <span className={styles.figures}>
            <Amount
              currency="ducats"
              value={v.ducats}
              format={short}
              full={t('ui.hud.amount', { what: ducats, value: num(v.ducats) })}
            />
            <Rate field="incomeMult" what={t('ui.sources.field.incomeMult')} rate={v.ducatsPerSec} />
          </span>
        </p>
        <p className={styles.currency}>
          <Icon id="glory" />
          <span className={styles.figures}>
            <Amount
              currency="glory"
              value={v.glory}
              format={short}
              full={t('ui.hud.amount', { what: glory, value: num(v.glory) })}
            />
            <Rate field="gloryMult" what={t('ui.sources.field.gloryMult')} rate={v.gloryPerSec} />
          </span>
        </p>
        <button type="button" className={styles.gear} aria-label={t('ui.hud.gear')} onClick={onSettings}>
          <FrameArt id="control" />
          <Icon id="gear" />
        </button>
      </div>
      <div className={styles.row2}>
        <ul className={styles.side}>
          {/* Kharch and the Cossacks it feeds: one tap target, the window explains both (UI-09 review). */}
          <HudButton
            chip="kharch"
            parts={[
              // An army carried into a new land (SPEC §3.6) outnumbers its places: «40/0» stays honest, the kharch is
              // marked short and the window says why (M5-21 #2).
              {
                icon: 'kharch',
                // Not by colour alone (SPEC §6.8): «0!» — the mark is text, the name says «бракує».
                shown: v.overLimit
                  ? t('ui.hud.shortMark', { value: short(Big.from(v.kharch)) })
                  : short(Big.from(v.kharch)),
                short: v.overLimit,
              },
              { icon: 'cossack', shown: t('ui.hud.count', { count: v.cossacks, max: v.maxCossacks }) },
            ]}
            name={t('ui.hud.explainLabel', {
              what: t('ui.hud.kharchCossacks', {
                kharch: t(v.overLimit ? 'ui.hud.kharchShort' : 'ui.hud.kharch', { value: num(v.kharch) }),
                cossacks: t('ui.hud.cossacks', { count: v.cossacks, max: v.maxCossacks }),
              }),
            })}
            onOpen={() => {
              explain('kharch');
            }}
          />
        </ul>
        {/* The wind: its icon only, over the рушник (Q19); the word is for screen readers. None in a land without wind. */}
        {v.wind !== null && (
          <p className={styles.wind}>
            <Icon id={`wind-${v.wind}`} />
            <span className={styles.exact}>{t('ui.hud.wind', { wind: t(`wind.${v.wind}`) })}</span>
          </p>
        )}
        <ul className={styles.side}>
          <HudButton
            chip="defence"
            parts={[{ icon: 'defence', shown: t('ui.hud.pct', { value: num(v.defencePct) }) }]}
            name={t('ui.hud.explainLabel', { what: t('ui.hud.defence', { value: num(v.defencePct) }) })}
            onOpen={() => {
              explain('defence');
            }}
          />
          <HudButton
            chip="power"
            parts={[{ icon: 'power', shown: short(Big.from(power)) }]}
            name={t('ui.sources.label', { what: t('ui.sources.field.powerMult'), value: num(power) })}
            onOpen={() => {
              openSources('powerMult');
            }}
          />
        </ul>
      </div>
      <Rushnyk place="hud" className={styles.rushnyk} fringe={styles.fringe} />
    </header>
  );
});
