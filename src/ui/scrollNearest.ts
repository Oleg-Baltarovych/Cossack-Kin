// Scrolls a list so a row is whole in view (`block: 'nearest'`), above whatever sticks to the list's bottom (the
// culture node card, M4-16: the UX audit's M7 — a selected node, or a quest's target node, hid under its own card).
// Only the list moves, never the page.

/** What sticks to a scroller's bottom over its rows: marked `data-sticky` (a direct child of the scroller). */
const STICKY = ':scope > [data-sticky]';

/** The height the scroller's sticky bottom covers (0 when none stands there). */
function stickyInset(scroll: HTMLElement): number {
  const sticky = scroll.querySelector<HTMLElement>(STICKY);
  return sticky ? sticky.getBoundingClientRect().height : 0;
}

/** Scrolls `scroll` the least that shows `row` whole above its sticky bottom. */
export function scrollNearest(scroll: HTMLElement, row: HTMLElement): void {
  const s = scroll.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const bottom = s.bottom - stickyInset(scroll);
  if (r.top < s.top) scroll.scrollTop -= s.top - r.top;
  else if (r.bottom > bottom) scroll.scrollTop += Math.min(r.bottom - bottom, r.top - s.top);
}

/** The sheet's list a row lives in (`data-scroll`), or null. */
export function scrollerOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('[data-scroll]');
}
