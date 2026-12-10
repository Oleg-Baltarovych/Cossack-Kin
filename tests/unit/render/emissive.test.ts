import { describe, expect, it } from 'vitest';
import { dayCycle } from '../../../src/render/atmosphere/dayCycle.ts';
import { VIEW_NIGHT } from '../../../src/render/atmosphere/config.ts';
import { emissiveLevel, viewLift } from '../../../src/render/atmosphere/emissive.ts';

const hm = (h: number, m = 0): number => h * 60 + m;

describe('emissiveLevel (night window masks)', () => {
  it('is off by day, on at dusk and night, partial at golden hour', () => {
    expect(emissiveLevel(dayCycle(hm(7)))).toBe(0);
    expect(emissiveLevel(dayCycle(hm(13)))).toBe(0);
    const golden = emissiveLevel(dayCycle(hm(19, 30)));
    expect(golden).toBeGreaterThan(0.1);
    expect(golden).toBeLessThan(0.7);
    expect(emissiveLevel(dayCycle(hm(21)))).toBe(1);
    expect(emissiveLevel(dayCycle(hm(23)))).toBe(1);
    expect(emissiveLevel(dayCycle(hm(2)))).toBe(1);
  });

  it('blends between keys', () => {
    const mid = emissiveLevel(dayCycle(hm(20, 15))); // golden → dusk
    expect(mid).toBeGreaterThan(emissiveLevel(dayCycle(hm(19, 30))));
    expect(mid).toBeLessThan(1);
  });
});

describe('viewLift (M5-21 Б3: a land on view at night starts lower)', () => {
  it('lifts the horizon VIEW_NIGHT.lift rows for a view at night', () => {
    expect(viewLift(true, 23 * 60)).toBe(VIEW_NIGHT.lift);
  });

  it('keeps the horizon for a view by day', () => {
    expect(viewLift(true, 13 * 60)).toBe(0);
  });

  it('keeps the horizon for a world that is not a view, night or day', () => {
    expect(viewLift(false, 23 * 60)).toBe(0);
    expect(viewLift(false, 13 * 60)).toBe(0);
  });
});
