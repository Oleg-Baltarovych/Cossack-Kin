// Snowflakes (M6-13): the flake tile and its scroll. Pure (no Pixi), like rain.ts: the light layer owns the textures.
import { hashUnit } from '../../core/rng.ts';

/** A `tile`×`tile` RGBA tile of `count` flakes: `size` px squares (a 2-px one loses a corner now and then), wrapped. */
export function paintFlakeTile(tile: number, count: number, size: number, seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(tile * tile * 4);
  for (let i = 0; i < count; i++) {
    const x0 = Math.floor(hashUnit(seed, i * 3) * tile);
    const y0 = Math.floor(hashUnit(seed, i * 3 + 1) * tile);
    const round = size > 1 && hashUnit(seed, i * 3 + 2) < 0.5;
    for (let dy = 0; dy < size; dy++)
      for (let dx = 0; dx < size; dx++) {
        if (round && dx === size - 1 && dy === 0) continue;
        out.set([255, 255, 255, 255], (((y0 + dy) % tile) * tile + ((x0 + dx) % tile)) * 4);
      }
  }
  return out;
}

/** Whole-px scroll (0 ≤ x, y < tile): falling at `speed` px/s, drifting `slant` px per px, swaying about the path. */
export function flakeOffset(
  seconds: number,
  { speed, sway, swayPeriod }: { readonly speed: number; readonly sway: number; readonly swayPeriod: number },
  tile: number,
  slant: number,
): { x: number; y: number } {
  const fall = Math.round(seconds * speed);
  const mod = (v: number): number => ((v % tile) + tile) % tile;
  return { x: mod(Math.round(fall * slant + sway * Math.sin((2 * Math.PI * seconds) / swayPeriod))), y: mod(fall) };
}
