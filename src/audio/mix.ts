// The sliders → bus levels (SPEC §7.1, Q4): pure. «Музика» drives the music bus; «Звуки» drives ambience and SFX.
import { MIX } from './config.ts';

export type Bus = 'music' | 'ambience' | 'sfx';

/** The two device-pref volumes (`ck.prefs`, 0…10). */
export interface Volumes {
  readonly music: number;
  readonly sfx: number;
}

export const SLIDER_MAX = 10;

/** A slider step 0…10 → a linear gain: 0 is silence (the bus goes off), 10 is 0 dB, each step below is quieter. */
export function sliderGain(step: number): number {
  return step <= 0 ? 0 : 10 ** ((-(SLIDER_MAX - Math.min(step, SLIDER_MAX)) * MIX.sliderDbPerStep) / 20);
}

/** The slider each bus follows. */
export function sliderOf(volumes: Volumes, bus: Bus): number {
  return bus === 'music' ? volumes.music : volumes.sfx;
}
