// `frameFit` (UI-08 review): a fractional host (full width at 412@3.5) keeps a repeated tile on whole image px.
import { describe, expect, it } from 'vitest';
import { FRAME_SPECS, frameFit, repeatFits } from '../../../src/ui/frames.ts';

describe('frameFit', () => {
  it('keeps a whole host as it is (repeatFits is its own contract) and never touches a stretched axis', () => {
    expect(frameFit('repeat', 18, 360)).toEqual({ length: 360, shift: 0 });
    expect(frameFit('repeat', 18, 360.004)).toEqual({ length: 360, shift: 0 });
    expect(frameFit('stretch', 12, 95.5)).toEqual({ length: 96, shift: 0 });
  });

  it('a fractional host: the shortest covering length that fits the tile, overhanging both ends evenly', () => {
    for (const exact of [360.5, 361.25, 47.75]) {
      const { length, shift } = frameFit('repeat', FRAME_SPECS.rushnyk.w, exact);
      expect(length).toBeGreaterThanOrEqual(exact);
      expect(length - exact).toBeLessThan(2);
      expect(repeatFits('rushnyk', length, FRAME_SPECS.rushnyk.h)).toBe(true);
      expect(shift).toBeCloseTo((length - exact) / 2, 9);
    }
  });
});
