// The sky under lightning (M6-13, ART-BIBLE §8.6). The level falls through three flat stages — each one whole sky, every
// px by its colour alone, never a mesh of two skies — then the key's own rain sky is back. Pure (no Pixi, no DOM).
import { FLASH, SOLAR_NOON } from './config.ts';
import { dayCycle, type DayCycle } from './dayCycle.ts';
import { paintSkyBase, prepared } from './skyPaint.ts';

/** `lit`: the clouds lit from inside; `noon`: the rain sky of noon; `step`: the key's own rain sky a step up. */
export type FlashStage = 'lit' | 'noon' | 'step';

/**
 * The stage of a flash's level over the sky of `cycle`, or null: the key's own. The light only ever falls through a flash
 * — a stage lighter than the one before it would be one flash more in the second (WCAG 2.3.1). So the keys as light as noon
 * (`FLASH.bright`) go without `step`.
 */
export function flashStage(level: number, { keyA, keyB, t }: DayCycle): FlashStage | null {
  if (level <= 0) return null;
  if (level > FLASH.lit) return 'lit';
  if (level > FLASH.noon) return 'noon';
  return FLASH.bright.has(keyA) || (t > 0 && FLASH.bright.has(keyB)) ? null : 'step';
}

/** The skies of a storm that no key has: painted once, as it comes. */
export interface StormSkies {
  readonly noon: Uint32Array;
  readonly lit: Uint32Array;
}

/** An opaque palette colour as a word of an RGBA buffer (every platform we ship to is little-endian). */
const word = (c: number): number => (0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff)) >>> 0;

/** Every colour of `chains`, `steps` steps lighter on its own chain; where two chains share a colour the last one wins. */
function lighter(chains: readonly (readonly number[])[], steps: number): ReadonlyMap<number, number> {
  const to = new Map<number, number>();
  for (const chain of chains)
    chain.forEach((c, i) => to.set(word(c), word(chain[Math.min(i + steps, chain.length - 1)] ?? c)));
  return to;
}

/** Writes `from` into `out` colour by colour; a colour outside the map stays. */
function remap(from: Uint32Array, out: Uint32Array, map: ReadonlyMap<number, number>): void {
  for (let i = 0; i < out.length; i++) {
    const c = from[i] ?? 0;
    out[i] = map.get(c) ?? c;
  }
}

export function paintStormSkies(w: number, h: number): StormSkies {
  const base = new Uint8Array(w * h * 4);
  paintSkyBase(base, new Float32Array(w * h), w, h, dayCycle(SOLAR_NOON), 'rain');
  const noon = new Uint32Array(base.buffer);
  const lit = new Uint32Array(noon.length);
  remap(noon, lit, lighter([prepared('day', 'rain').chain], FLASH.sky));
  return { noon, lit };
}

/** Turns `out`, the rain sky of `cycle`, into the sky of `stage`. */
export function paintFlash(out: Uint32Array, stage: FlashStage, skies: StormSkies, cycle: DayCycle): void {
  if (stage !== 'step') {
    out.set(skies[stage]);
    return;
  }
  const [less, more] = cycle.t < 0.5 ? [cycle.keyB, cycle.keyA] : [cycle.keyA, cycle.keyB];
  remap(out, out, lighter([prepared(less, 'rain').chain, prepared(more, 'rain').chain], 1));
}
