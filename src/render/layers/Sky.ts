// Layer 0 — sky (parallax 0, ART-04). The sky band above the horizon is painted on the CPU at logical
// resolution (atmosphere/skyPaint.ts: dithered palette gradient per ART-BIBLE §8 key, sun/moon with halo,
// twinkling stars) into one buffer texture drawn by one sprite. The base is repainted when the game-time
// minute bucket or the view size changes; stars are re-composited on each twinkle step. The sky is the light
// source, so it is not graded by the world LUT (its key colors already are the time of day).
// Weather (M6-13): each weather on screen has its own painted base; a change dissolves one into the other px by px, the
// lightning lights that sky up for an instant, and the rainbow is painted over the result — all palette colours, no
// extra draw call, and the river mirrors them.
import { BufferImageSource, Sprite, Texture } from 'pixi.js';
import { createCosmeticRng } from '../clock.ts';
import { lutBucket } from '../atmosphere/grading.ts';
import { dayCycle } from '../atmosphere/dayCycle.ts';
import { paintRainbow } from '../atmosphere/rainbow.ts';
import { makeStars, paintSkyBase, paintStars, starDensity, weatherLook, type Star } from '../atmosphere/skyPaint.ts';
import { FLASH, SOLAR_NOON, STARS } from '../atmosphere/config.ts';
import { rampColor } from '../palette.ts';
import { dissolve, dissolveAt, ditherBounds, ditherShows, type DitherBounds } from '../atmosphere/weather.ts';
import { WEATHERS, type Weather } from '../settings.ts';
import { contentWidth, createLayer, type LayerFrame, type WorldLayer } from './Layer.ts';

const PARALLAX = 0;
/** Fixed star-field seed: the same sky every session (and in every screenshot). */
const STAR_SEED = 0x5ea7;
/** The rainbow's levels: one per threshold of the Bayer pattern. */
const BAYER_STEPS = 16;

/** The sky under one weather, painted for time bucket and keys `key`; `light` = what the star pass reads. */
interface Painting {
  key: string;
  readonly base: Uint8Array;
  readonly light: Float32Array;
}

interface Band {
  readonly w: number;
  readonly h: number;
  readonly pixels: Uint8Array;
  readonly paintings: Map<Weather, Painting>;
  /** The sky of the lightning, painted with the first storm. */
  lit: Uint32Array | null;
  readonly stars: readonly Star[];
  readonly source: BufferImageSource;
  readonly texture: Texture;
}

const newPainting = (w: number, h: number): Painting => ({
  key: '',
  base: new Uint8Array(w * h * 4),
  light: new Float32Array(w * h),
});

/** The lightning's sky: the rain's sky of noon, every step of its chain FLASH.sky steps lighter. */
function paintLitSky(w: number, h: number): Uint32Array {
  const { base, light } = newPainting(w, h);
  paintSkyBase(base, light, w, h, dayCycle(SOLAR_NOON), 'rain');
  const chain = weatherLook('day', 'rain').chain.map(([ramp, index]) => rampColor(ramp, index));
  const lit = new Map(chain.map((c, i) => [c, chain[Math.min(i + FLASH.sky, chain.length - 1)] ?? c]));
  for (let i = 0; i < base.length; i += 4) {
    const c = ((base[i] ?? 0) << 16) | ((base[i + 1] ?? 0) << 8) | (base[i + 2] ?? 0);
    const to = lit.get(c) ?? c;
    base[i] = (to >> 16) & 0xff;
    base[i + 1] = (to >> 8) & 0xff;
    base[i + 2] = to & 0xff;
  }
  return new Uint32Array(base.buffer);
}

/** Lays the lit sky over `out` on a share of its px. */
function light(out: Uint32Array, lit: Uint32Array, w: number, share: number): void {
  for (let i = 0; i < out.length; i++) if (dissolveAt(i % w, Math.floor(i / w)) < share) out[i] = lit[i] ?? 0;
}

export function createSkyLayer(): WorldLayer {
  return createLayer('sky', PARALLAX, (container) => {
    const sprite = new Sprite({ roundPixels: true, label: 'sky' });
    container.addChild(sprite);
    let band: Band | null = null;
    let shownKey = '';

    const freeBand = (): void => {
      if (!band) return;
      sprite.texture = Texture.EMPTY;
      band.texture.destroy(true);
      band = null;
    };

    return {
      resize: (size) => {
        const w = contentWidth(PARALLAX, size);
        const h = size.horizon;
        if (band && band.w === w && band.h === h) return;
        freeBand();
        if (w <= 0 || h <= 0) return;
        const pixels = new Uint8Array(w * h * 4);
        const source = new BufferImageSource({
          resource: pixels,
          width: w,
          height: h,
          format: 'rgba8unorm',
          alphaMode: 'premultiplied-alpha', // opaque, so premultiplied = straight
          scaleMode: 'nearest',
          autoGenerateMipmaps: false,
        });
        const texture = new Texture({ source });
        band = {
          w,
          h,
          pixels,
          paintings: new Map(),
          lit: null,
          stars: makeStars(w, h, createCosmeticRng(STAR_SEED)),
          source,
          texture,
        };
        sprite.texture = texture;
        shownKey = '';
      },
      update: (frame: LayerFrame) => {
        if (!band) return;
        const { cycle, sky } = frame;
        const { w, h, pixels, paintings } = band;
        const bounds: DitherBounds = ditherBounds(sky.mix);
        const density = starDensity(cycle) * sky.mix.clear;
        const step = density > 0 ? Math.floor(frame.ambient * STARS.hz) : 0;
        const bow = Math.ceil(sky.rainbow * BAYER_STEPS) / BAYER_STEPS;
        const key = `${String(lutBucket(frame.minutes))}:${cycle.keyA}:${cycle.keyB}`;
        const show = [key, step, bounds.clear, bounds.rain, sky.flash, bow].join(':');
        // The lit sky is painted as the storm comes, not in the frame of its first strike.
        if (sky.thunder && !band.lit && frame.mayPaint()) band.lit = paintLitSky(w, h);
        if (show === shownKey) return;
        const incoming = WEATHERS.some((w) => ditherShows(bounds, w) && !paintings.has(w));
        if (incoming && paintings.size > 0 && !frame.mayPaint()) return;
        shownKey = show;
        const words: Partial<Record<Weather, Uint32Array>> = {};
        for (const weather of WEATHERS) {
          if (!ditherShows(bounds, weather)) {
            paintings.delete(weather);
            continue;
          }
          const p = paintings.get(weather) ?? newPainting(w, h);
          if (p.key !== key) {
            p.key = key;
            paintSkyBase(p.base, p.light, w, h, cycle, weather);
            paintings.set(weather, p);
          }
          words[weather] = new Uint32Array(p.base.buffer);
        }
        const out = new Uint32Array(pixels.buffer);
        dissolve(out, w, words, bounds);
        const clear = paintings.get('clear');
        if (clear) paintStars(pixels, clear.light, w, h, band.stars, density, frame.ambient);
        if (bow > 0) paintRainbow(pixels, w, h, cycle.sun, bow);
        if (sky.flash > 0 && band.lit) light(out, band.lit, w, sky.flash);
        band.source.update();
      },
      dispose: freeBand,
    };
  });
}
