// Time-of-day color grading (ART-04, ADR 001): the 6 key LUTs of the weather's set from `pnpm luts`
// (public/luts/<HHMM>[-rain].png, 256×16 strips) are decoded once to CPU memory; the two keys of the current `dayCycle` are blended on the CPU
// into one dynamic texture (rebuilt at most every LUT_UPDATE_MINUTES of game time) that drives a single
// `LitGradeFilter` on the graded world container, with the «under fire» LUT (public/luts/fire.png, M4-15a) beside it.
import { BufferImageSource, type Filter, type TextureSource } from 'pixi.js';
import {
  FIRE_LUT_FILE,
  LUT_SIZE,
  LUT_UPDATE_MINUTES,
  RAIN_NIGHT_GRADE,
  SKY_KEYS,
  lutFile,
  type SkyKeyId,
} from './config.ts';
import { createLitGrade } from './litGrade.ts';
import type { DayCycle } from './dayCycle.ts';
import type { Weather } from '../settings.ts';

export const LUT_WIDTH = LUT_SIZE * LUT_SIZE;
export const LUT_HEIGHT = LUT_SIZE;
const LUT_BYTES = LUT_WIDTH * LUT_HEIGHT * 4;
const LUT_DIR = `${import.meta.env.BASE_URL}luts/`;

export type LutSet = Readonly<Record<SkyKeyId, Uint8Array>>;
/** The key LUTs of one weather and the «under fire» LUT (every key). */
export interface Luts {
  readonly keys: LutSet;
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

async function loadLut(file: string): Promise<Uint8Array> {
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

/**
 * Loads every key LUT of `weather`'s set (rain has its own grade, M2-29 A4) and the fire LUT; any missing or malformed
 * file rejects (startWorld then marks `data-ready="error"`).
 */
export async function loadLuts(weather: Weather): Promise<Luts> {
  const [entries, fire] = await Promise.all([
    Promise.all(SKY_KEYS.map(async (key) => [key.id, await loadLut(lutFile(key.lut, weather))] as const)),
    loadLut(FIRE_LUT_FILE),
  ]);
  return { keys: Object.fromEntries(entries) as Record<SkyKeyId, Uint8Array>, fire };
}

export interface Grading {
  readonly filter: Filter;
  /** The night light map the grade mixes the fire LUT by (M4-15a), or `null` by day (none: L = 0). */
  setLightMap(map: TextureSource | null): void;
  /** Rebuilds the blended LUT when the time bucket or the key pair changed. */
  update(cycle: DayCycle, minutes: number): void;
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

export function createGrading({ keys: luts, fire }: Luts): Grading {
  const data = new Uint8Array(LUT_BYTES);
  const source = lutSource(data);
  const fireSource = lutSource(new Uint8Array(fire));
  // Linear sampling between the 16 lattice steps (set by the filter on both LUTs).
  const lit = createLitGrade(source, fireSource);

  let lastKey = '';
  return {
    filter: lit.filter,
    setLightMap: (map) => {
      lit.setLightMap(map);
    },
    update(cycle, minutes) {
      const key = `${String(lutBucket(minutes))}:${cycle.keyA}:${cycle.keyB}`;
      if (key === lastKey) return;
      lastKey = key;
      blendLuts(luts[cycle.keyA], luts[cycle.keyB], cycle.t, data);
      source.update();
    },
    destroy() {
      lit.destroy();
      source.destroy();
      fireSource.destroy();
    },
  };
}
