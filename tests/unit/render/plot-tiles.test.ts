// Plot ground bands by tier (M2-09): the rampart's val tile turns into the fighting walk from walls III, the band is
// the steppe while the walls are not built, and render alone (no game) shows the top look.
import { describe, expect, it } from 'vitest';
import type { VisualTiers } from '../../../src/core/selectors.ts';
import { visualTiers } from '../../../src/core/selectors.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { plotTileTexture, shoreInset } from '../../../src/render/layers/Ground.ts';

const band = {
  plot: { building: 'walls', from: 1 },
  on: 'val',
  off: 'meadow',
  upgrades: [{ from: 3, texture: 'rampart' }],
} as const;
const withWalls = (n: number): VisualTiers => ({ ...visualTiers(createInitialState({ seed: 1, now: 0 })), walls: n });

describe('plotTileTexture', () => {
  it('is the alt tile while the plot is empty, the band tile, then its upgrades by tier', () => {
    expect([0, 1, 2, 3, 4].map((n) => plotTileTexture(band, withWalls(n)))).toEqual([
      'meadow',
      'val',
      'val',
      'rampart',
      'rampart',
    ]);
  });

  it('shows the top look without a game', () => {
    expect(plotTileTexture(band, null)).toBe('rampart');
  });
});

describe('shoreInset', () => {
  // Land 2's bank strip: rows 4–15 are its body (the waterline row 4 on), rows 0–3 stand over the water. It tapers in
  // 3 steps of 8 px (M5-21 Б3): the top band stops first, the bottom band runs to the strip's end.
  const rows = Array.from({ length: 16 }, (_, r) => shoreInset(r, 4, 16, 8, 3));

  it('steps the strip end down: the top band (steps − 1)·step short, each band below one step longer, the bottom to the end', () => {
    expect([rows.slice(4, 8), rows.slice(8, 12), rows.slice(12, 16)].map((b) => [...new Set(b)])).toEqual([
      [16],
      [8],
      [0],
    ]);
  });

  it('never grows down the body, the rows over the water as the top row', () => {
    for (let r = 0; r < 15; r++) expect(rows[r]).toBeGreaterThanOrEqual(rows[r + 1] ?? 0);
    expect(rows.slice(0, 4)).toEqual([16, 16, 16, 16]);
  });

  it('a strip with no body rows (h = top) runs to its end', () => {
    expect([0, 3, 4].map((r) => shoreInset(r, 4, 4, 8, 3))).toEqual([0, 0, 0]);
  });
});
