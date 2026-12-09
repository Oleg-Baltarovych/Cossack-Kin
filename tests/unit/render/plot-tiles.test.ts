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
  // Land 2's bank strip: rows 4–15 are its body (the waterline row 4 on), rows 0–3 stand over the water.
  const rows = Array.from({ length: 16 }, (_, r) => shoreInset(r, 4, 16, 8));

  it('rounds the strip end: full at mid-body, stopping `cap` short at its top and bottom rows', () => {
    expect(rows[9]).toBe(0);
    expect(rows[10]).toBe(0);
    expect(rows[4]).toBeGreaterThanOrEqual(5);
    expect(rows[15]).toBe(rows[4]);
    expect(Math.max(...rows)).toBeLessThanOrEqual(8);
  });

  it('narrows monotonically from mid-body out, the rows over the water as the top row', () => {
    for (let r = 4; r < 9; r++) expect(rows[r]).toBeGreaterThanOrEqual(rows[r + 1] ?? 0);
    for (let r = 10; r < 15; r++) expect(rows[r + 1]).toBeGreaterThanOrEqual(rows[r] ?? 0);
    expect(rows.slice(0, 4)).toEqual([rows[4], rows[4], rows[4], rows[4]]);
  });
});
