// The HUD's fit at larger text and worst-case numbers (UI-15), a lazy chunk (the start scripts' budget, plan AC 7):
// Hud loads it after the first paint, so until it arrives the HUD keeps its one-line layout — what normal text and
// ordinary numbers need anyway. Two jobs on the shared layout watcher (`observeLayout`), each writing only what changed:
// - row 1's rate chips wrap their «/с» (`data-wrap`) only when the row cannot hold both blocks on one line each;
// - a row-2 half that one line does not hold stacks its items (`data-stack`), on the icon column of row 1's icon on
//   that side (`--stack-at`), as far as the half allows.
// Every width they read is the same in both arrangements, so neither switch flips back by itself.
import { observeLayout } from './hooks/observeLayout.ts';

const px = (v: string): number => parseFloat(v) || 0;
const width = (e: Element | null | undefined): number => e?.getBoundingClientRect().width ?? 0;

/**
 * Row 1: each block's one-line need — its icon, gap and the wider of its amount and its chip's one-line text (the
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
            return sum + width(block.querySelector('[data-icon]')) + px(getComputedStyle(block).columnGap) + own;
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

/**
 * Row 2's half (151 css px at 360 — half the row less the wind's tap-wide middle): its parts' one-line width (each part,
 * the gaps between a button's parts and between the half's buttons) against the half.
 */
function fitHalf(side: HTMLElement, anchor: Element | null): () => void {
  const parts = [...side.querySelectorAll<HTMLElement>(':scope > li > button > span:not(:last-child)')];
  let shown: { readonly stack: boolean; readonly at: number } | null = null;
  return observeLayout(
    side,
    {
      read: () => {
        const gap = (e: Element): number => px(getComputedStyle(e).columnGap);
        const buttons = side.querySelectorAll(':scope > li > button');
        const line = parts.reduce(
          (sum, p) => sum + width(p) + (p.previousElementSibling ? gap(p.parentElement ?? side) : 0),
          gap(side) * (buttons.length - 1),
        );
        const stack = line > side.clientWidth + 0.5;
        if (!stack) return { stack, at: 0 };
        const icon = anchor?.querySelector('[data-icon]')?.getBoundingClientRect();
        const room = side.clientWidth - Math.max(0, ...parts.map(width));
        const want = icon ? icon.left - side.getBoundingClientRect().left : 0;
        return { stack, at: Math.round(Math.max(0, Math.min(want, room))) };
      },
      write: (next) => {
        if (shown?.stack !== next.stack) side.toggleAttribute('data-stack', next.stack);
        if (shown?.at !== next.at) side.style.setProperty('--stack-at', `${String(next.at)}px`);
        shown = next;
      },
    },
    parts,
  );
}

/** Starts both jobs on a HUD (`header`: row 1 then row 2, the halves its `ul`s); returns the stop function. */
export function fitHud(header: HTMLElement): () => void {
  const [row1, row2] = [...header.querySelectorAll<HTMLElement>(':scope > div')];
  const blocks = row1 ? [...row1.querySelectorAll(':scope > p')] : [];
  const stops = [
    ...(row1 ? [fitRates(row1)] : []),
    ...[...(row2?.querySelectorAll<HTMLElement>(':scope > ul') ?? [])].map((side, i) =>
      fitHalf(side, blocks[i] ?? null),
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
