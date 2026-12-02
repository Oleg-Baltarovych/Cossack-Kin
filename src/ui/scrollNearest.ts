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

/** How much of the list's bottom an overlay covers (0 when it stands above the list, never more than the list). */
export function coverOf(list: Span, overlay: Span): number {
  if (overlay.bottom <= list.top) return 0;
  return Math.min(list.bottom - list.top, Math.max(0, list.bottom - Math.max(overlay.top, list.top)));
}

/** What may cover a scroller's bottom over its rows: marked `data-sticky` (a direct child of the scroller). */
const STICKY = ':scope > [data-sticky]';

/** The height of the scroller's bottom its overlay covers (0 when none stands there). */
function stickyInset(scroll: HTMLElement, list: Span): number {
  const sticky = scroll.querySelector<HTMLElement>(STICKY);
  return sticky ? coverOf(list, sticky.getBoundingClientRect()) : 0;
}

/**
 * Scrolls `scroll` so `row` is whole above what covers its bottom (see `revealDelta`); `margin` (css px) keeps that much
 * round the row clear too — a selection outline drawn outside its box.
 */
export function scrollNearest(scroll: HTMLElement, row: HTMLElement, align: RevealAlign = 'nearest', margin = 0): void {
  const list = scroll.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const span = { top: r.top - margin, bottom: r.bottom + margin };
  scroll.scrollTop += revealDelta(list, span, stickyInset(scroll, list), align);
}

/** The sheet's list a row lives in (`data-scroll`), or null. */
export function scrollerOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('[data-scroll]');
}
