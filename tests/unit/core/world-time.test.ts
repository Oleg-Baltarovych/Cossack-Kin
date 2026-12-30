import { describe, expect, it } from 'vitest';
import { WORLD_DAY } from '../../../src/content/world-time.ts';
import { worldMinutes } from '../../../src/core/systems/world-time.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 30, 14);

describe('worldMinutes: a day of the world lasts an hour (ADR 031)', () => {
  it('runs a whole day in one hour, noon on the hour', () => {
    expect(WORLD_DAY.lengthMs).toBe(HOUR);
    expect(worldMinutes(T0)).toBe(12 * 60);
    expect(worldMinutes(T0 + HOUR / 4)).toBe(18 * 60);
    expect(worldMinutes(T0 + HOUR / 2)).toBe(0);
    expect(worldMinutes(T0 + HOUR)).toBe(12 * 60);
  });

  it('moves smoothly and never reaches 1440', () => {
    expect(worldMinutes(T0 + 1250)).toBeCloseTo(720.5, 9);
    expect(worldMinutes(T0 + HOUR / 2 - 1)).toBeLessThan(1440);
    expect(worldMinutes(T0 + HOUR / 2 - 1)).toBeGreaterThan(1439.9);
  });

  it('holds before 1970 too', () => {
    expect(worldMinutes(-HOUR / 4)).toBe(6 * 60);
  });
});
