// Far planes of Великий Луг (plan M5-11, SPEC §3.7 «плавні, острів-гора»): the isle-hill (Томаківка) and the reed
// horizon of the плавні, painted like land 1's planes in the sky's own colours (ART-BIBLE §8.4).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FarPlane } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_FAR_PLANES } from '../../../src/content/villages/velykyi-luh.far.ts';
import { dayCycle } from '../../../src/render/atmosphere/dayCycle.ts';
import { paintPlane, planeProfile } from '../../../src/render/atmosphere/landscapePaint.ts';
import { airHaze, PLANE_ROWS } from '../../../src/render/layers/landscape.ts';

const master = JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')) as {
  ramps: Record<string, string[]>;
};
const PALETTE = new Set(Object.values(master.ramps).flatMap((r) => r.map((h) => Number.parseInt(h.slice(1), 16))));

const isle: FarPlane = { kind: 'isle', layer: 'far', depth: 1.2, seed: 5, hills: [[20, 120, 8]] };
const reeds: FarPlane = {
  kind: 'reeds',
  layer: 'mid',
  depth: 1.8,
  seed: 6,
  beds: [
    [0, 50],
    [60, 120],
  ],
  willows: [30],
};
const W = 140;

describe('planeProfile — land 2 kinds (M5-11)', () => {
  it('isle: a low flat-topped mound — flanks no steeper than 1:5, a flat top, water on both sides, wooded crest', () => {
    const p = planeProfile(isle, W);
    const rock = (x: number): number => p.rock[x] ?? 0;
    expect(rock(10)).toBe(0);
    expect(rock(130)).toBe(0);
    // Flat top: the middle (60–80) within 1 px of the given height.
    for (let x = 60; x <= 80; x++) expect(Math.abs(rock(x) - 8)).toBeLessThanOrEqual(1);
    // Flanks: never more than 1 px of rise over 5 px of run (rounding adds at most 1).
    for (let x = 20; x + 5 <= 120; x++) expect(Math.abs(rock(x + 5) - rock(x))).toBeLessThanOrEqual(2);
    expect(rock(30)).toBeLessThanOrEqual(3);
    expect(Math.max(...Array.from(p.rock))).toBeLessThanOrEqual(9);
    expect(Array.from(p.height).some((h, x) => h > rock(x))).toBe(true);
  });

  it('reeds: a low ragged band over each bed, open water in the gaps, a willow crown standing above it', () => {
    const p = planeProfile(reeds, W);
    const band = Array.from(p.height.slice(62, 118));
    expect(Math.min(...band)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...band)).toBeLessThanOrEqual(8);
    expect(new Set(band).size).toBeGreaterThan(2); // ragged plumes, not a ruled line
    expect(p.height[55]).toBe(0);
    expect(p.height[30] ?? 0).toBeGreaterThanOrEqual(6);
  });

  it('paints only master-palette colours at every key, and every land-2 plane fits its layer buffer', () => {
    for (const minutes of [330, 420, 780, 1170, 1260, 1380]) {
      for (const plane of [isle, reeds]) {
        const out = new Uint8Array(W * 40 * 4);
        const cycle = dayCycle(minutes);
        paintPlane(out, W, 40, plane, planeProfile(plane, W), cycle, airHaze(cycle, 'clear'));
        for (let i = 0; i < out.length; i += 4) {
          if ((out[i + 3] ?? 0) === 0) continue;
          const c = ((out[i] ?? 0) << 16) | ((out[i + 1] ?? 0) << 8) | (out[i + 2] ?? 0);
          expect(PALETTE.has(c)).toBe(true);
        }
      }
    }
    for (const plane of LUH_FAR_PLANES) {
      expect(Math.max(...Array.from(planeProfile(plane, 1200).height))).toBeLessThanOrEqual(PLANE_ROWS);
    }
  });
});
