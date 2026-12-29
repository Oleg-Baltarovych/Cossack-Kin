// The HUD's fit at larger text and worst-case numbers (UI-15), a lazy chunk (the start scripts' budget, plan AC 7):
// Hud loads it after the first paint, so until it arrives the HUD keeps its one-line layout — what normal text and
// ordinary numbers need anyway. Two jobs on the shared layout watcher (`observeLayout`), each writing only what changed:
// - row 1's rate chips wrap their «/с» (`data-wrap`) only when the row cannot hold both blocks on one line each;
// - a row-2 half that one line does not hold stacks its items (`data-stack`).
// Every width they read is the same in both arrangements, so neither switch flips back by itself.
import { observeLayout } from './hooks/observeLayout.ts';

const px = (v: string): number => parseFloat(v) || 0;
const width = (e: Element | null | undefined): number => e?.getBoundingClientRect().width ?? 0;

/**
 * Row 1: each plate's one-line need — its paddings, icon, gap and the wider of its amount and its chip's one-line text (the
 * plain span stays laid out on one line while hidden) — with the gear and the gaps, against the row's content width.
 */
function fitRates(row: HTMLElement): () => void {
  const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
  const lines = chips.map((c) => c.firstElementChild).filter((e) => e !== null);
  let shown: boolean | null = null;
  return observeLayout(
    row,
    {
      read: () => {
        const css = getComputedStyle(row);
        const room = row.clientWidth - px(css.paddingLeft) - px(css.paddingRight);
        const need = [...row.children].reduce(
          (sum, block) => {
            const chip = block.querySelector<HTMLElement>('[data-chip]');
            if (!chip) return sum + width(block);
            const c = getComputedStyle(chip);
            const text =
              width(chip.firstElementChild) +
              px(c.paddingLeft) +
              px(c.paddingRight) +
              px(c.marginLeft) +
              px(c.marginRight);
            const own = Math.max(width(block.querySelector('[data-counter]')), text);
            const b = getComputedStyle(block);
            const sides = px(b.paddingLeft) + px(b.paddingRight);
            return sum + sides + width(block.querySelector('[data-icon]')) + px(b.columnGap) + own;
          },
          px(css.columnGap) * (row.children.length - 1),
        );
        // Layout rounds to 1/64 css px.
        return need > room + 0.5;
      },
      write: (wrap) => {
        if (shown !== wrap) for (const c of chips) c.toggleAttribute('data-wrap', wrap);
        shown = wrap;
      },
    },
    [...lines, ...row.querySelectorAll('[data-counter]')],
  );
}

/** Row 2's half: its plates' one-line width (parts, gaps, paddings, the gap between plates) against the half. */
function fitHalf(side: HTMLElement): () => void {
  const buttons = [...side.querySelectorAll<HTMLElement>(':scope > li > button')];
  const partsOf = (b: HTMLElement): HTMLElement[] => [...b.querySelectorAll<HTMLElement>(':scope > [data-part]')];
  let shown: boolean | null = null;
  return observeLayout(
    side,
    {
      read: () => {
        const line = buttons.reduce(
          (sum, b) => {
            const css = getComputedStyle(b);
            const parts = partsOf(b);
            const own = parts.reduce((w, p) => w + width(p), px(css.columnGap) * (parts.length - 1));
            return sum + own + px(css.paddingLeft) + px(css.paddingRight);
          },
          px(getComputedStyle(side).columnGap) * (buttons.length - 1),
        );
        return line > side.clientWidth + 0.5;
      },
      write: (stack) => {
        if (shown !== stack) side.toggleAttribute('data-stack', stack);
        shown = stack;
      },
    },
    buttons.flatMap(partsOf),
  );
}

/** Starts both jobs on a HUD (`header`: row 1 then row 2, the halves its `ul`s); returns the stop function. */
export function fitHud(header: HTMLElement): () => void {
  const [row1, row2] = [...header.querySelectorAll<HTMLElement>(':scope > div')];
  const stops = [
    ...(row1 ? [fitRates(row1)] : []),
    ...[...(row2?.querySelectorAll<HTMLElement>(':scope > ul') ?? [])].map(fitHalf),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
