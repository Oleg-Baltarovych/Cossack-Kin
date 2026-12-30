// The world's time of day (SPEC §6.3; ADR 031), a pure function of time: the same for every player and every zone.
import { WORLD_DAY } from '../../content/world-time.ts';

const MIN_PER_DAY = 1440;

/** Minutes after the world's midnight at `t` (ms), fractional, 0…1440 (exclusive). */
export function worldMinutes(t: number): number {
  const into = ((t % WORLD_DAY.lengthMs) + WORLD_DAY.lengthMs) % WORLD_DAY.lengthMs;
  return ((into / WORLD_DAY.lengthMs) * MIN_PER_DAY + WORLD_DAY.atHour) % MIN_PER_DAY;
}
