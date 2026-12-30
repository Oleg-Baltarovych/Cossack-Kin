// DOM pixel art on whole device px (plan M2-29 B1): the offset that moves a box onto the device-px grid.
import { describe, expect, it } from 'vitest';
import { deviceSnap, layerSnap } from '../../../src/ui/pixelSnap.ts';

describe('deviceSnap', () => {
  it('moves a box to the nearest whole device px at dpr 3.5', () => {
    for (const pos of [0, 10.1, 57.3, 123.456, 400.9]) {
      const moved = (pos + deviceSnap(pos, 3.5)) * 3.5;
      expect(Math.abs(moved - Math.round(moved))).toBeLessThan(1e-9);
      expect(Math.abs(deviceSnap(pos, 3.5) * 3.5)).toBeLessThanOrEqual(0.5);
    }
  });

  it('leaves a box already on the grid where it is', () => {
    expect(deviceSnap(2, 3.5)).toBe(0);
    expect(deviceSnap(41, 3)).toBe(0);
    expect(deviceSnap(1 / 3, 3)).toBeCloseTo(0, 12);
  });

  it('leaves every box alone where layout itself works in device px (a phone)', () => {
    expect(deviceSnap(57.3, 3.5, 1 / 3.5)).toBe(0);
  });
});

describe('layerSnap', () => {
  it('paints a transformed layer on round(pos · dpr) device px, whichever px layout works in', () => {
    for (const dpr of [2.625, 3, 3.5])
      for (const unit of [1, 1 / dpr])
        for (const pos of [0, 4.5625, 5, 6.859375, 7.25, 15.96875, 100.015625, 229.5]) {
          // Chromium starts the layer on a whole layout px; the translate takes it the rest of the way.
          const painted = (Math.round(pos / unit) * unit + layerSnap(pos, dpr, unit)) * dpr;
          expect(painted, `${String(pos)}@${String(dpr)}`).toBeCloseTo(Math.round(pos * dpr), 9);
        }
  });

  it('adds nothing on a phone', () => {
    expect(layerSnap(57.3, 3.5, 1 / 3.5)).toBeCloseTo(0, 12);
  });
});
