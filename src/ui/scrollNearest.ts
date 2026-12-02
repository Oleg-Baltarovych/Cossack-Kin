// Scrolls a list so a revealed row is whole in its visible part — between the list's top and whatever covers its
// bottom (the culture node card, M4-16: the UX audit's M7 — a selected node, or a quest's target node, hid under its
// own card; UI-14: the card is an overlay — over the list's bottom at full height, over the world above a half sheet,
// where it covers none of the list). A reveal never ends with the row cut by an edge. `start` puts the row's top on the list's top, so what
// stood above it (the ×k picker over a hero card) scrolls wholly out instead of staying half cut (M4-16 review).
// Only the list moves, never the page.

/** A vertical extent in client px. */
export interface Span {
  readonly top: number;
  readonly bottom: number;
}

/** `nearest`: the least move (`block: 'nearest'`); `start`: the row's top on the list's top. */
export type RevealAlign = 'nearest' | 'start';

/**
 * How far to scroll `list` (px, > 0 = down) so `row` stands whole in [list.top, list.bottom − inset]; a row taller than
 * that starts at the top. Pure — the DOM wrapper below measures.
 */
export function revealDelta(list: Span, row: Span, inset: number, align: RevealAlign): number {
  const top = row.top - list.top;
  if (align === 'start') return top;
  const bottom = list.bottom - inset;
  if (row.top < list.top) return top;
  if (row.bottom > bottom) return Math.min(row.bottom - bottom, top);
  return 0;
}

/** How much of the list an overlay covers: only its part inside the list (0 when it stands above or below it). */
export function coverOf(list: Span, overlay: Span): number {
  return Math.max(0, Math.min(overlay.bottom, list.bottom) - Math.max(overlay.top, list.top));
}

/**
 * Extra clearance (css px) round a revealed row: the browser lands a scroll offset on its own grid, a fraction of a px
 * either way (UI-14: 0.08–0.65 px at 390@3 and 412@3.5), which would leave a row's edge under the card.
 */
export const ROUND_SLACK_PX = 1;

/** What may cover a scroller's bottom over its rows: marked `data-sticky` (a direct child of the scroller). */
const STICKY = ':scope > [data-sticky]';

/** The height of the scroller's bottom its overlay covers (0 when none stands there). */
function stickyInset(scroll: HTMLElement, list: Span): number {
  const sticky = scroll.querySelector<HTMLElement>(STICKY);
  return sticky ? coverOf(list, sticky.getBoundingClientRect()) : 0;
}

/**
 * How far `scroll` must move so `row` is whole above what covers its bottom (see `revealDelta`); `margin` (css px)
 * keeps that much round the row clear too — a selection outline drawn outside its box. Reads layout only.
 */
export function nearestDelta(
  scroll: HTMLElement,
  row: HTMLElement,
  align: RevealAlign = 'nearest',
  margin = 0,
): number {
  const list = scroll.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  return revealDelta(list, { top: r.top - margin, bottom: r.bottom + margin }, stickyInset(scroll, list), align);
}

/** Scrolls `scroll` by `nearestDelta`. */
export function scrollNearest(scroll: HTMLElement, row: HTMLElement, align: RevealAlign = 'nearest', margin = 0): void {
  scroll.scrollTop += nearestDelta(scroll, row, align, margin);
}

/** The sheet's list a row lives in (`data-scroll`), or null. */
export function scrollerOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('[data-scroll]');
}
