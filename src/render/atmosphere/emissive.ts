// Per-key levels blended between the two keys of the current `dayCycle`: emissive night masks (ART-05) and
// cloud-shadow strength (ART-07).
import { CLOUD_SHADOW_LEVELS, EMISSIVE_LEVELS, VIEW_NIGHT, type SkyKeyId } from './config.ts';
import { dayCycle, type DayCycle } from './dayCycle.ts';

export function keyLevel(levels: Readonly<Record<SkyKeyId, number>>, cycle: DayCycle): number {
  const a = levels[cycle.keyA];
  return a + (levels[cycle.keyB] - a) * cycle.t;
}

export const emissiveLevel = (cycle: DayCycle): number => keyLevel(EMISSIVE_LEVELS, cycle);
export const cloudShadowLevel = (cycle: DayCycle): number => keyLevel(CLOUD_SHADOW_LEVELS, cycle);

/**
 * Rows the horizon starts higher for a world (M5-21 Б3, `VIEW_NIGHT`): a land on view whose start (`minutes` of the day)
 * is night by the emissive level; 0 for any other world or by day.
 */
export function viewLift(view: boolean, minutes: number): number {
  return view && emissiveLevel(dayCycle(minutes)) >= VIEW_NIGHT.minEmissive ? VIEW_NIGHT.lift : 0;
}
