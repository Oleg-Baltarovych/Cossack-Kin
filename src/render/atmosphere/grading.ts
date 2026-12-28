// Time-of-day color grading (ART-04, ADR 001): the 6 key LUTs of both weather sets from `pnpm luts`
// (public/luts/<HHMM>[-rain].png, 256×16 strips; clear and fog share one) are decoded once to CPU memory; the two keys
// of the current `dayCycle` — and, while the weather changes, the two sets (M6-13) — are blended on the CPU into one
// dynamic texture (rebuilt at most every LUT_UPDATE_MINUTES of game time in a settled weather) that drives a single
// `LitGradeFilter` on the graded world container, with the «under fire» LUT (public/luts/fire.png, M4-15a) beside it.
import { BufferImageSource, type Filter, type TextureSource } from 'pixi.js';
import {
  FIRE_LUT_FILE,
  FLASH,
  LUT_SIZE,
  LUT_UPDATE_MINUTES,
  RAIN_NIGHT_GRADE,
  SKY_KEYS,
  WEATHER_SHIFT,
  lutFile,
  type SkyKeyId,
} from './config.ts';
import { createLitGrade } from './litGrade.ts';
import type { DayCycle } from './dayCycle.ts';
import { rampColor } from '../palette.ts';
import type { Weather } from '../settings.ts';

export const LUT_WIDTH = LUT_SIZE * LUT_SIZE;
export const LUT_HEIGHT = LUT_SIZE;
const LUT_BYTES = LUT_WIDTH * LUT_HEIGHT * 4;
const LUT_DIR = `${import.meta.env.BASE_URL}luts/`;

export type LutSet = Readonly<Record<SkyKeyId, Uint8Array>>;
/** The key LUTs of clear weather (and fog), those of rain (and snow), and the «under fire» LUT (every key). */
export interface Luts {
  readonly clear: LutSet;
  readonly rain: LutSet;
  readonly fire: Uint8Array;
}

/** out = a·(1 − t) + b·t per byte (rounded); t is clamped to 0..1. Pure. */
export function blendLuts(a: Uint8Array, b: Uint8Array, t: number, out: Uint8Array): void {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  for (let i = 0; i < out.length; i++) {
    const x = a[i] ?? 0;
    out[i] = Math.round(x + ((b[i] ?? 0) - x) * k);
  }
}

/** Time bucket the blended LUT belongs to; a new bucket means a rebuild. */
export function lutBucket(minutes: number): number {
  return Math.floor(minutes / LUT_UPDATE_MINUTES);
}

export async function loadLut(file: string): Promise<Uint8Array> {
  const response = await fetch(`${LUT_DIR}${file}`);
  if (!response.ok) throw new Error(`luts/${file}: HTTP ${String(response.status)} — run \`pnpm luts\``);
  // Main-thread decode (CSP: no blob: workers); no color management or premultiplication, so bytes stay exact.
  const bitmap = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  try {
    if (bitmap.width !== LUT_WIDTH || bitmap.height !== LUT_HEIGHT) {
      throw new Error(`luts/${file}: expected ${String(LUT_WIDTH)}×${String(LUT_HEIGHT)} px`);
    }
    const canvas = new OffscreenCanvas(LUT_WIDTH, LUT_HEIGHT);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('luts: no 2D context to decode LUTs');
    ctx.drawImage(bitmap, 0, 0);
    return new Uint8Array(ctx.getImageData(0, 0, LUT_WIDTH, LUT_HEIGHT).data.buffer);
  } finally {
    bitmap.close();
  }
}

async function loadSet(weather: Weather): Promise<LutSet> {
  const entries = await Promise.all(
    SKY_KEYS.map(async (key) => [key.id, await loadLut(lutFile(key.lut, weather))] as const),
  );
  return Object.fromEntries(entries) as Record<SkyKeyId, Uint8Array>;
}

/**
 * Loads every key LUT of both sets (rain has its own grade, M2-29 A4: the weather changes while the world runs, M6-13)
 * and the fire LUT; any missing or malformed file rejects (startWorld then marks `data-ready="error"`).
 */
export async function loadLuts(): Promise<Luts> {
  const [clear, rain, fire] = await Promise.all([loadSet('clear'), loadSet('rain'), loadLut(FIRE_LUT_FILE)]);
  return { clear, rain, fire };
}

export interface Grading {
  readonly filter: Filter;
  /** The night light map the grade mixes the fire LUT by (M4-15a), or `null` by day (none: L = 0). */
  setLightMap(map: TextureSource | null): void;
  /**
   * Rebuilds the blended LUT when the time bucket, the key pair, the closed sky's share (`overcast` 0…1) or the
   * lightning's level (`flash` 0…1) changed.
   */
  update(cycle: DayCycle, minutes: number, overcast: number, flash: number): void;
  /** The LUTs a season has of its own over the clear set (`{}`: none); the next `update` shows them. */
  setSeason(luts: Partial<LutSet>): void;
  destroy(): void;
}

/**
 * The day cycle the world grade uses under `weather`: under rain the night key weighs at most RAIN_NIGHT_GRADE (the
 * rest from the other key of the blend, dusk when both are night). Otherwise the cycle itself.
 */
export function gradeCycle(cycle: DayCycle, weather: Weather): DayCycle {
  if (weather !== 'rain') return cycle;
  const night = (cycle.keyA === 'night' ? 1 - cycle.t : 0) + (cycle.keyB === 'night' ? cycle.t : 0);
  if (night <= RAIN_NIGHT_GRADE) return cycle;
  const other = cycle.keyA !== 'night' ? cycle.keyA : cycle.keyB !== 'night' ? cycle.keyB : 'dusk';
  return { ...cycle, keyA: other, keyB: 'night', t: RAIN_NIGHT_GRADE };
}

const lutSource = (resource: Uint8Array<ArrayBuffer>): BufferImageSource =>
  new BufferImageSource({
    resource,
    width: LUT_WIDTH,
    height: LUT_HEIGHT,
    // Uint8Array would default to bgra8unorm; the LUT is plain RGBA and fully opaque.
    format: 'rgba8unorm',
    alphaMode: 'no-premultiply-alpha',
    autoGenerateMipmaps: false,
  });

/** The LUT the land takes under lightning (FLASH): the rain's day key lifted toward a cold white. */
export function flashLut(day: Uint8Array): Uint8Array {
  const light = rampColor(...FLASH.light);
  const to = [(light >> 16) & 0xff, (light >> 8) & 0xff, light & 0xff, 255];
  return day.map((v, i) => Math.round(v + ((to[i % 4] ?? v) - v) * FLASH.lift));
}

/** What a blend reads: both sets, the lightning's LUT (`flashLut(rain.day)`) and a buffer of its own to work in. */
export interface GradeParts extends Pick<Luts, 'clear' | 'rain'> {
  readonly lightning: Uint8Array;
  readonly scratch: Uint8Array;
}

/** Writes the world grade's LUT: the keys of the clear set, of the rain set, or both sets by `overcast`, then the flash. */
export function composeLut(
  out: Uint8Array,
  { clear, rain, lightning, scratch }: GradeParts,
  cycle: DayCycle,
  overcast: number,
  flash = 0,
): void {
  const set = (luts: LutSet, c: DayCycle, into: Uint8Array): void => {
    blendLuts(luts[c.keyA], luts[c.keyB], c.t, into);
  };
  if (overcast < 1) set(clear, cycle, out);
  if (overcast >= 1) set(rain, gradeCycle(cycle, 'rain'), out);
  else if (overcast > 0) {
    set(rain, gradeCycle(cycle, 'rain'), scratch);
    blendLuts(out, scratch, overcast, out);
  }
  if (flash > 0) blendLuts(out, lightning, flash * FLASH.grade, out);
}

/** The world grade's LUT kept up to date: `update` composes it again only when what it shows changed. */
export interface LutMix {
  readonly data: Uint8Array<ArrayBuffer>;
  /** True when `data` was written. */
  update(cycle: DayCycle, minutes: number, overcast: number, flash: number): boolean;
  setSeason(luts: Partial<LutSet>): void;
}

export function createLutMix({ clear, rain }: Pick<Luts, 'clear' | 'rain'>): LutMix {
  const data = new Uint8Array(LUT_BYTES);
  const own = { rain, lightning: flashLut(rain.day), scratch: new Uint8Array(LUT_BYTES) };
  let parts: GradeParts = { ...own, clear };
  let lastKey = '';
  return {
    data,
    update(cycle, minutes, overcast, flash) {
      const wet = Math.round(overcast * WEATHER_SHIFT.gradeSteps) / WEATHER_SHIFT.gradeSteps;
      const key = `${String(lutBucket(minutes))}:${cycle.keyA}:${cycle.keyB}:${String(wet)}:${String(flash)}`;
      if (key === lastKey) return false;
      lastKey = key;
      composeLut(data, parts, cycle, wet, flash);
      return true;
    },
    setSeason(luts) {
      parts = { ...own, clear: { ...clear, ...luts } };
      lastKey = '';
    },
  };
}

export function createGrading({ clear, rain, fire }: Luts): Grading {
  const mix = createLutMix({ clear, rain });
  const source = lutSource(mix.data);
  const fireSource = lutSource(new Uint8Array(fire));
  // Linear sampling between the 16 lattice steps (set by the filter on both LUTs).
  const lit = createLitGrade(source, fireSource);

  return {
    filter: lit.filter,
    setLightMap: (map) => {
      lit.setLightMap(map);
    },
    update(cycle, minutes, overcast, flash) {
      if (mix.update(cycle, minutes, overcast, flash)) source.update();
    },
    setSeason: (luts) => {
      mix.setSeason(luts);
    },
    destroy() {
      lit.destroy();
      source.destroy();
      fireSource.destroy();
    },
  };
}
