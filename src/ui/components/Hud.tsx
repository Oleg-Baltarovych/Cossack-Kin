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
import { memo, useLayoutEffect, useRef, type RefObject } from 'react';
import { Big } from '../../core/big.ts';
import { hudView } from '../../core/selectors.ts';
import { sameView, useGame } from '../hooks/useGame.ts';
import { useCounter } from '../hooks/useCounter.ts';
import { observeLayout } from '../hooks/observeLayout.ts';
import { useText } from '../hooks/useText.ts';
import { useOpenExplain, useOpenSources, type SourceField } from '../sources.ts';
import { FrameArt } from './FrameArt.tsx';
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
 * finds). While row 1 is too short for both chips (`data-wrap`, `useRateWrap`), that span steps aside (hidden, still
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

/**
 * Row 1's rate chips wrap their «/с» only when the row cannot hold both blocks on one line each (UI-15): the test sums
 * each block's one-line need — its icon, gap and the wider of its amount and its chip's one-line text — with the gear
 * and the gaps. Every width it reads is the same in both arrangements (the plain span keeps its one-line box while
 * hidden), so the switch never flips back by itself. Writes only what changed.
 */
function useRateWrap(row: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return undefined;
    const chips = [...el.querySelectorAll<HTMLElement>('[data-chip]')];
    const lines = chips.map((c) => c.firstElementChild).filter((e) => e !== null);
    let shown: boolean | null = null;
    return observeLayout(
      el,
      {
        read: () => {
          const px = (v: string): number => parseFloat(v) || 0;
          const css = getComputedStyle(el);
          const room = el.clientWidth - px(css.paddingLeft) - px(css.paddingRight);
          const need = [...el.children].reduce(
            (sum, block) => {
              const chip = block.querySelector<HTMLElement>('[data-chip]');
              if (!chip) return sum + block.getBoundingClientRect().width;
              const c = getComputedStyle(chip);
              const line = (chip.firstElementChild?.getBoundingClientRect().width ?? 0) + px(c.paddingLeft);
              const text = line + px(c.paddingRight) + px(c.marginLeft) + px(c.marginRight);
              const amount = block.querySelector('[data-counter]')?.getBoundingClientRect().width ?? 0;
              const icon = block.querySelector('[data-icon]')?.getBoundingClientRect().width ?? 0;
              return sum + icon + px(getComputedStyle(block).columnGap) + Math.max(amount, text);
            },
            px(css.columnGap) * (el.children.length - 1),
          );
          // Layout rounds to 1/64 css px.
          return need > room + 0.5;
        },
        write: (wrap) => {
          if (shown !== wrap) for (const c of chips) c.toggleAttribute('data-wrap', wrap);
          shown = wrap;
        },
      },
      [...lines, ...el.querySelectorAll('[data-counter]')],
    );
  }, [row]);
}

type IconName = Parameters<typeof Icon>[0]['id'];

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
  readonly parts: readonly { readonly icon: IconName; readonly shown: string }[];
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
            <span className={styles.face} aria-hidden="true">
              {p.shown}
            </span>
          </span>
        ))}
        <span className={styles.exact}>{name}</span>
      </button>
    </li>
  );
}

/**
 * Row 2's halves in two lines when one does not hold them (UI-15): a side is half the row less the wind's tap-wide
 * middle (151 css px at 360), and the worst compact numbers — or kharch with the Cossacks at larger text — need more.
 * Rather than clip or shrink the text, the side's items stand one over the other (`data-stack`): kharch over the
 * Cossacks inside their button, defence over power as two buttons that split the band between them. The test is the
 * one-line width of the items — the same in both arrangements, so the switch never flips back by itself; it reruns
 * when the side or an item resizes (numbers, text size, fonts, rotation). Stacked, the items stand on one icon column
 * under row 1's icon on that side (`anchor`: ducats on the left, glory on the right — `--stack-at`), as far as the half
 * allows. Writes only what changed.
 */
function useStack(side: RefObject<HTMLUListElement | null>, anchor: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = side.current;
    if (!el) return undefined;
    const parts = [...el.querySelectorAll<HTMLElement>(':scope > li > button > span:not(:last-child)')];
    let shown: { readonly stack: boolean; readonly at: number } | null = null;
    return observeLayout(
      el,
      {
        read: () => {
          // Each part, the column gaps between a button's parts and between the side's buttons (every side has one).
          const gap = (e: Element): number => parseFloat(getComputedStyle(e).columnGap) || 0;
          const width = (p: HTMLElement): number => p.getBoundingClientRect().width;
          const buttons = [...el.querySelectorAll(':scope > li > button')];
          const line = parts.reduce(
            (sum, p) => sum + width(p) + (p.previousElementSibling ? gap(p.parentElement ?? el) : 0),
            gap(el) * (buttons.length - 1),
          );
          // Layout rounds to 1/64 css px.
          const stack = line > el.clientWidth + 0.5;
          if (!stack) return { stack, at: 0 };
          const icon = anchor.current?.querySelector('[data-icon]')?.getBoundingClientRect();
          const room = el.clientWidth - Math.max(0, ...parts.map(width));
          const want = icon ? icon.left - el.getBoundingClientRect().left : 0;
          return { stack, at: Math.round(Math.max(0, Math.min(want, room))) };
        },
        write: (next) => {
          if (shown?.stack !== next.stack) el.toggleAttribute('data-stack', next.stack);
          if (shown?.at !== next.at) el.style.setProperty('--stack-at', `${String(next.at)}px`);
          shown = next;
        },
      },
      parts,
    );
    // The items keep their elements (keys are icons): one registration, their resizes reach the job.
  }, [side, anchor]);
}

export const Hud = memo(function Hud({ onSettings }: { readonly onSettings?: () => void }) {
  const v = useGame(hudView, sameView);
  const { t, num, short } = useText();
  const openSources = useOpenSources();
  const explain = useOpenExplain();
  const ref = useRef<HTMLElement>(null);
  const left = useRef<HTMLUListElement>(null);
  const right = useRef<HTMLUListElement>(null);
  const row1 = useRef<HTMLDivElement>(null);
  const ducatsBlock = useRef<HTMLParagraphElement>(null);
  const gloryBlock = useRef<HTMLParagraphElement>(null);
  useStack(left, ducatsBlock);
  useStack(right, gloryBlock);
  useRateWrap(row1);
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
      <div ref={row1} className={styles.row1}>
        <p ref={ducatsBlock} className={styles.currency}>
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
        <p ref={gloryBlock} className={styles.currency}>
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
        <ul ref={left} className={styles.side}>
          {/* Kharch and the Cossacks it feeds: one tap target, the window explains both (UI-09 review). */}
          <HudButton
            chip="kharch"
            parts={[
              { icon: 'kharch', shown: short(Big.from(v.kharch)) },
              { icon: 'cossack', shown: t('ui.hud.count', { count: v.cossacks, max: v.maxCossacks }) },
            ]}
            name={t('ui.hud.explainLabel', {
              what: t('ui.hud.kharchCossacks', {
                kharch: t('ui.hud.kharch', { value: num(v.kharch) }),
                cossacks: t('ui.hud.cossacks', { count: v.cossacks, max: v.maxCossacks }),
              }),
            })}
            onOpen={() => {
              explain('kharch');
            }}
          />
        </ul>
        {/* The wind: its icon only, over the рушник (Q19); the word is for screen readers. */}
        <p className={styles.wind}>
          <Icon id={`wind-${v.wind}`} />
          <span className={styles.exact}>{t('ui.hud.wind', { wind: t(`wind.${v.wind}`) })}</span>
        </p>
        <ul ref={right} className={styles.side}>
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
      <Rushnyk place="hud" className={styles.rushnyk} />
    </header>
  );
});
