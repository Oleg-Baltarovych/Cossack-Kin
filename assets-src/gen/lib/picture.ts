// A still picture put together from the game's own sprites (M9-05: the intro's scenes): each part is drawn by its
// generator with the world's seed, so a redrawn sprite brings the picture along. Only master-ramp indices are written.
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';
import { createIndexBuffer, type IndexBuffer, type RampName } from './buffer.ts';
import { seededRng } from './rng.ts';
import type { SpriteGenerator } from './types.ts';

/** One solid colour of a ramp. */
export type Tone = readonly [ramp: RampName, shade: number];

export interface PartAt {
  readonly gen: SpriteGenerator;
  readonly variant?: string;
  readonly anim?: string;
  readonly frame?: number;
  /** Where the sprite's anchor px stands. */
  readonly x: number;
  readonly y: number;
  readonly flip?: boolean;
  /** Only the top `rows` of the frame (someone sitting in a boat). */
  readonly rows?: number;
  /** Its `@emissive` layer too (a burning fire). */
  readonly lit?: boolean;
}

export interface Canvas {
  readonly w: number;
  readonly h: number;
  put(x: number, y: number, tone: Tone): void;
  /** Moves the px `by` shades along its own ramp (a cast shadow, a glow on the grass). */
  shift(x: number, y: number, by: number): void;
  part(at: PartAt): void;
}

/** Bayer 4×4 in quarters: the art bible's sky dither. */
const BAYER = [0, 2, 0, 2, 3, 1, 3, 1, 0, 2, 0, 2, 3, 1, 3, 1] as const;
/** The step of `count` colours at `t` (0..1), dithered in quarters towards the next. */
export function ditherStep(t: number, count: number, x: number, y: number): number {
  const at = Math.min(1, Math.max(0, t)) * (count - 1);
  const i = Math.floor(at);
  const quarter = Math.round((at - i) * 4);
  return Math.min(count - 1, i + (quarter > (BAYER[(y & 3) * 4 + (x & 3)] ?? 0) ? 1 : 0));
}

/** A canvas of `w`×`h` px whose top-left is (`ox`, `oy`) of `buffer`; what falls outside it is not drawn. */
export function canvasOn(
  buffer: IndexBuffer,
  rampSize: (ramp: RampName) => number,
  { ox, oy, w, h }: { readonly ox: number; readonly oy: number; readonly w: number; readonly h: number },
): Canvas {
  const palettes = loadSpritePalettes();
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h;
  const put = (x: number, y: number, [ramp, shade]: Tone): void => {
    if (inside(x, y)) buffer.set(ox + x, oy + y, { ramp, shade });
  };
  const shift = (x: number, y: number, by: number): void => {
    if (!inside(x, y)) return;
    const px = buffer.get(ox + x, oy + y);
    if (px.ramp === null) return;
    const shade = Math.min(rampSize(px.ramp) - 1, Math.max(0, px.shade + by));
    buffer.set(ox + x, oy + y, { ramp: px.ramp, shade });
  };
  return {
    w,
    h,
    put,
    shift,
    part({
      gen,
      variant = null,
      anim = Object.keys(gen.frames)[0] ?? 'idle',
      frame = 0,
      x,
      y,
      flip = false,
      rows,
      lit = false,
    }) {
      const make = (): IndexBuffer => createIndexBuffer(gen.size.w, gen.size.h, palettes.forAtlas(gen.atlas));
      const sprite = make();
      const layers = Object.fromEntries((gen.layers ?? []).map((l) => [l, make()]));
      const entity = variant === null ? gen.id : `${gen.id}.${variant}`;
      const name = `${gen.atlas}:${entity}/${anim}/${String(frame).padStart(2, '0')}`;
      gen.generate(seededRng(name), { variant, anim, frame, buffer: sprite, layers, rampSize });
      const anchor = gen.anchor ?? { x: 0.5, y: 1 };
      const ax = Math.round(anchor.x * gen.size.w);
      const ay = Math.round(anchor.y * gen.size.h);
      const each = (from: IndexBuffer, draw: (px: number, py: number, tone: Tone) => void): void => {
        for (let sy = 0; sy < Math.min(gen.size.h, rows ?? gen.size.h); sy++) {
          for (let sx = 0; sx < gen.size.w; sx++) {
            const px = from.get(sx, sy);
            if (px.ramp !== null) draw(x + (flip ? ax - sx : sx - ax), y + sy - ay, [px.ramp, px.shade]);
          }
        }
      };
      const { shadow } = layers;
      if (shadow && rows === undefined) {
        each(shadow, (px, py) => {
          shift(px, py, -1);
        });
      }
      each(sprite, put);
      if (lit && layers.emissive) each(layers.emissive, put);
    },
  };
}
