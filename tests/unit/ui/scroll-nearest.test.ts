// Where a reveal scrolls a list (plan M4-16 review): the target whole in the visible part — between the list's top and
// whatever sticks to its bottom (the culture node card) — and never a row cut by the top edge above a card that leads.
import { describe, expect, it } from 'vitest';
import { coverOf, revealDelta, type Span } from '../../../src/ui/scrollNearest.ts';

/** The list 100–400 (client px); the row moved by `delta` (scrolling down by d moves content up by d). */
const LIST: Span = { top: 100, bottom: 400 };
const moved = (row: Span, delta: number): Span => ({ top: row.top - delta, bottom: row.bottom - delta });
/** Wholly in [top, bottom − inset]. */
const whole = (row: Span, inset = 0): boolean => row.top >= LIST.top && row.bottom <= LIST.bottom - inset;
/** Cut by an edge (part in, part out). */
const straddles = (row: Span, edge: number): boolean => row.top < edge && row.bottom > edge;

describe('revealDelta', () => {
  it('nearest: a row in view does not move; one below comes up to the bottom, one above down to the top', () => {
    expect(revealDelta(LIST, { top: 150, bottom: 200 }, 0, 'nearest')).toBe(0);
    const below = { top: 450, bottom: 500 };
    const b = moved(below, revealDelta(LIST, below, 0, 'nearest'));
    expect(whole(b)).toBe(true);
    expect(b.bottom).toBe(LIST.bottom);
    const above = { top: 20, bottom: 70 };
    expect(moved(above, revealDelta(LIST, above, 0, 'nearest')).top).toBe(LIST.top);
  });

  it('nearest above a sticky card: the row ends above the card, not under it', () => {
    const card = 120;
    const row = { top: 300, bottom: 350 }; // in the list, under the card's 280–400
    const r = moved(row, revealDelta(LIST, row, card, 'nearest'));
    expect(whole(r, card)).toBe(true);
    expect(straddles(r, LIST.bottom - card)).toBe(false);
  });

  it('nearest: a row taller than the visible part starts at the top (its head is read first)', () => {
    const tall = { top: 500, bottom: 900 };
    expect(moved(tall, revealDelta(LIST, tall, 0, 'nearest')).top).toBe(LIST.top);
  });

  it('start: the row’s top on the list’s top — what stood above it scrolls wholly out, from below and above', () => {
    for (const row of [
      { top: 360, bottom: 460 }, // straddles the bottom
      { top: 150, bottom: 250 }, // in view: still moved up, so a row above it (the picker) does not stay half cut
      { top: 40, bottom: 140 }, // straddles the top
    ]) {
      const r = moved(row, revealDelta(LIST, row, 0, 'start'));
      expect(r.top).toBe(LIST.top);
      expect(straddles(r, LIST.top)).toBe(false);
      // A row that stood right above it (its bottom on the target's top) is now wholly above the edge.
      const before = { top: row.top - 30, bottom: row.top };
      expect(moved(before, revealDelta(LIST, row, 0, 'start')).bottom).toBeLessThanOrEqual(LIST.top);
    }
  });

  it('start above a sticky card: the node at the top, clear of the card', () => {
    const card = 150;
    const node = { top: 380, bottom: 430 };
    const r = moved(node, revealDelta(LIST, node, card, 'start'));
    expect(r.top).toBe(LIST.top);
    expect(whole(r, card)).toBe(true);
  });
});

// UI-14: the node card is an overlay — over the list's bottom at full height, over the world above a half sheet. Only
// the part of the list it covers is kept clear.
describe('coverOf', () => {
  it('a card over the list’s bottom covers from its top down', () => {
    expect(coverOf(LIST, { top: 280, bottom: 400 })).toBe(120);
  });

  it('a card above the list (over the world, half sheet) covers nothing', () => {
    expect(coverOf(LIST, { top: -90, bottom: 97 })).toBe(0);
    expect(coverOf(LIST, { top: 0, bottom: 100 })).toBe(0);
  });

  it('a card taller than the list covers it all, never more', () => {
    expect(coverOf(LIST, { top: 50, bottom: 400 })).toBe(300);
    expect(coverOf(LIST, { top: 50, bottom: 450 })).toBe(300);
  });

  it('only the part inside the list counts: an overlay mid-list, one partly above the list top', () => {
    expect(coverOf(LIST, { top: 200, bottom: 260 })).toBe(60);
    expect(coverOf(LIST, { top: 60, bottom: 130 })).toBe(30);
  });
});
