import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FarPlane } from '../../../src/content/villages/khortytsia.layout.ts';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { dayCycle } from '../../../src/render/atmosphere/dayCycle.ts';
import {
  HAZE_ALPHA_STEPS,
  paintHazeBand,
  paintPlane,
  planeProfile,
} from '../../../src/render/atmosphere/landscapePaint.ts';
import { airHaze, PLANE_ROWS } from '../../../src/render/layers/landscape.ts';

const master = JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')) as {
  ramps: Record<string, string[]>;
};
const PALETTE = new Set(Object.values(master.ramps).flatMap((r) => r.map((h) => Number.parseInt(h.slice(1), 16))));

const steppe: FarPlane = { kind: 'steppe', layer: 'far', depth: 0.5, seed: 1, kurgans: [[50, 10, 6]] };
const cliffs: FarPlane = { kind: 'cliffs', layer: 'far', depth: 1.4, seed: 2, plateaus: [[40, 80, 20]] };
const grove: FarPlane = { kind: 'grove', layer: 'mid', depth: 2.3, seed: 3, groves: [[20, 60, 12]] };

const W = 120;
const H = 40;
function paint(plane: FarPlane, minutes: number, weather: 'clear' | 'fog' = 'clear', snow?: boolean): Uint8Array {
  const out = new Uint8Array(W * H * 4);
  const cycle = dayCycle(minutes);
  paintPlane(out, W, H, plane, planeProfile(plane, W), cycle, {
    ...airHaze(cycle, weather),
    ...(snow === undefined ? {} : { snow }),
  });
  return out;
}
const colors = (out: Uint8Array): number[] => {
  const list: number[] = [];
  for (let i = 0; i < out.length; i += 4) {
    if ((out[i + 3] ?? 0) > 0) list.push(((out[i] ?? 0) << 16) | ((out[i + 1] ?? 0) << 8) | (out[i + 2] ?? 0));
  }
  return list;
};
const luma = (c: number): number => 0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255);
const meanLuma = (out: Uint8Array): number => {
  const c = colors(out);
  return c.reduce((s, v) => s + luma(v), 0) / Math.max(1, c.length);
};

describe('planeProfile (ART-08)', () => {
  it('kurgans rise above the low steppe line', () => {
    const p = planeProfile(steppe, W);
    expect(p.height[50]).toBeGreaterThanOrEqual(13);
    expect(p.height[10]).toBeLessThanOrEqual(11);
  });

  it('bluffs: a steep scarp on the sun side, a longer slope on the right, trees on the crest', () => {
    const p = planeProfile(cliffs, W);
    const at = (x: number): number => p.height[x] ?? 0;
    expect(at(60)).toBeGreaterThanOrEqual(19);
    expect(at(32)).toBeLessThan(at(92)); // 8 px left of the plateau is lower than 12 px right of it
    expect(Array.from(p.height).some((h, x) => h > (p.rock[x] ?? 0))).toBe(true);
  });

  it('every plane fits the layer buffer', () => {
    for (const plane of KHORTYTSIA_WORLD.farPlanes) {
      expect(Math.max(...planeProfile(plane, 1200).height)).toBeLessThan(PLANE_ROWS);
    }
  });

  it('the steppe is a continuous band (never a sliver) with kurgans above it', () => {
    const p = planeProfile(steppe, W);
    expect(Math.min(...p.height)).toBeGreaterThanOrEqual(8);
    expect(p.height[50]).toBeGreaterThan(Math.min(...p.height) + 3);
  });
});

describe('paintPlane: aerial perspective in the sky colours', () => {
  it('paints only master-palette colours, at every key', () => {
    for (const minutes of [330, 420, 780, 1170, 1260, 1380]) {
      for (const plane of [steppe, cliffs, grove]) {
        const off = colors(paint(plane, minutes)).filter((c) => !PALETTE.has(c));
        expect(off.slice(0, 3), `${plane.kind} at ${String(minutes)}`).toEqual([]);
      }
    }
  });

  it('nearer planes are darker than farther ones (depth), and night planes darker than day ones', () => {
    expect(meanLuma(paint(cliffs, 780))).toBeLessThan(meanLuma(paint(steppe, 780)));
    expect(meanLuma(paint(cliffs, 1380))).toBeLessThan(meanLuma(paint(cliffs, 780)));
  });

  it('winter: snow lights the bare tops and only them; a grove loses its leaves (M6-14)', () => {
    const changed = (plane: FarPlane): number[] => {
      const [was, now] = [paint(plane, 780, 'clear', false), paint(plane, 780, 'clear', true)];
      const { height } = planeProfile(plane, W);
      const depths: number[] = [];
      for (let i = 0; i < W * H; i++) {
        if ([0, 1, 2, 3].every((c) => was[i * 4 + c] === now[i * 4 + c])) continue;
        depths.push(Math.floor(i / W) - (H - (height[i % W] ?? 0)));
      }
      return depths;
    };
    const top = changed(cliffs);
    expect(top.length).toBeGreaterThan(10);
    expect(Math.max(...top)).toBeLessThanOrEqual(1);
    expect(changed(grove).length).toBeGreaterThan(0);
    for (const plane of [steppe, cliffs, grove]) {
      expect(colors(paint(plane, 780, 'clear', true)).every((c) => PALETTE.has(c))).toBe(true);
      expect(paint(plane, 780, 'clear', false)).toEqual(paint(plane, 780));
    }
  });

  it('fog thins the planes toward the horizon colour (lighter)', () => {
    expect(meanLuma(paint(cliffs, 420, 'fog'))).toBeGreaterThan(meanLuma(paint(cliffs, 420)));
  });
});

describe('paintHazeBand', () => {
  it('is most opaque right under the horizon, falls off in dithered steps (no flat seams), empty at its bottom', () => {
    const w = 64;
    const rows = 20;
    const out = new Uint8Array(w * 40 * 4);
    paintHazeBand(out, w, rows, dayCycle(330), 0.6);
    const alphaAt = (x: number, r: number): number => out[(r * w + x) * 4 + 3] ?? 0;
    const mean = (r: number): number =>
      Array.from({ length: w }, (_, x) => alphaAt(x, r)).reduce((a, b) => a + b, 0) / w;
    expect(mean(0)).toBeGreaterThan(mean(rows - 5));
    // Averaged over a Bayer cell (4 rows) the opacity never rises going down.
    const cell = (r: number): number => (mean(r) + mean(r + 1) + mean(r + 2) + mean(r + 3)) / 4;
    for (let r = 4; r + 3 < rows; r += 4) expect(cell(r)).toBeLessThanOrEqual(cell(r - 4) + 1e-9);
    expect(mean(rows)).toBe(0);
    const levels = new Set<number>();
    for (let r = 0; r < rows; r++) for (let x = 0; x < w; x++) levels.add(alphaAt(x, r));
    expect(levels.size).toBeLessThanOrEqual(HAZE_ALPHA_STEPS + 1);
    for (let r = 0; r < rows; r++) {
      // Each row dithers between at most two neighbouring levels, so no row is a flat step edge across the band.
      const row = new Set(Array.from({ length: w }, (_, x) => alphaAt(x, r)));
      expect(row.size).toBeLessThanOrEqual(2);
    }
    // One solid colour (premultiplied by alpha): no dotted chain dither inside the haze.
    const full = Array.from({ length: w }, (_, x) => x).filter(
      (x) => alphaAt(x, 0) === Math.max(...Array.from({ length: w }, (_, k) => alphaAt(k, 0))),
    );
    expect(new Set(full.map((x) => out[x * 4] ?? 0)).size).toBe(1);
  });
});
