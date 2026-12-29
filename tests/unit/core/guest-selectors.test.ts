// M6-15: what the visitor's chip says of the running buff — the number in force, not the one written: under the ceiling
// of the day's temporary multipliers a buff may be worth nothing now, and then no ad is offered to make it longer.
import { describe, expect, it } from 'vitest';
import { VISITOR_BUFFS } from '../../../src/content/meta.ts';
import type { VisitorId } from '../../../src/content/visitors.ts';
import { visitorBuffView } from '../../../src/core/guest-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';

const MIN = 60_000;
/** An ordinary day, and Pokrova's (glory × 2). */
const ORDINARY = Date.UTC(2026, 10, 17, 12);
const POKROVA = Date.UTC(2027, 9, 1, 12);
const LEN = VISITOR_BUFFS.durationSec * 1000;

const withBuff = (id: VisitorId, at: number, over: Partial<GameState['boosts']> = {}): GameState => {
  const s = createInitialState({ seed: 1, now: at });
  return { ...s, boosts: { ...s.boosts, visitor: { id, until: at + LEN, doubled: false }, ...over } };
};

describe('visitorBuffView', () => {
  it('no buff, or one that has run out: nothing', () => {
    expect(visitorBuffView(createInitialState({ seed: 1, now: ORDINARY }))).toBeNull();
    const s = withBuff('hanchar', ORDINARY);
    expect(visitorBuffView({ ...s, time: { ...s.time, lastSeen: ORDINARY + LEN } })).toBeNull();
  });

  it.each([
    ['kobzar', 25],
    ['lirnyk', 10],
    ['korobeinyk', 20],
    ['hanchar', 10],
  ] as const)('%s: its percent on an ordinary day', (id, percent) => {
    expect(visitorBuffView(withBuff(id, ORDINARY))).toEqual({ id, percent, idle: false, until: ORDINARY + LEN });
  });

  it('the potter on a fair day and the kobzar on Pokrova: the day already gives the most, idle now', () => {
    expect(visitorBuffView(withBuff('hanchar', ORDINARY, { fairUntil: ORDINARY + 5 * MIN }))).toMatchObject({
      percent: 10,
      idle: true,
    });
    expect(visitorBuffView(withBuff('kobzar', POKROVA))).toMatchObject({ percent: 25, idle: true });
    // Prices have no ceiling.
    expect(visitorBuffView(withBuff('lirnyk', POKROVA, { fairUntil: POKROVA + 5 * MIN }))).toMatchObject({
      percent: 10,
      idle: false,
    });
  });
});
