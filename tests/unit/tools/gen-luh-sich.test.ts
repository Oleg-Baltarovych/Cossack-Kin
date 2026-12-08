// Land 2's Sich (plan M5-13, Q13): the Khortytsia Sich generators in land 2's material (`lib/sich-material.ts`) — the
// same frames, sizes, pivots and tiers under `luh-` ids in the `velykyi-luh` atlas, inside land 1's Sich budget, the
// roofs in the island's reed (no straw); «Рибальські коші» I–IV lit at night from tier I and growing tier by tier; the
// nets have a frame per slot state and the boat rows in 4 frames.
import { describe, expect, it } from 'vitest';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadGenerators, loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palette = loadSpritePalettes().forAtlas('velykyi-luh');
const all = await loadGenerators();
const gen = (id: string): SpriteGenerator => all.find((g) => g.id === id) ?? fail(id);
function fail(id: string): never {
  throw new Error(`no generator ${id}`);
}
function frames(g: SpriteGenerator): Map<string, FrameImage> {
  const problems: string[] = [];
  const out = renderGenerator(g, palette, problems);
  expect(problems).toEqual([]);
  return new Map(out.map((f) => [f.name, f]));
}
const ROOFED = ['gate', 'brama', 'wall-tower', 'kurin', 'kurin-b', 'kurin-c', 'koshovyi', 'palisade'] as const;
const AS_IS = ['treasury', 'church', 'pokrova', 'belfry', 'cannon', 'flagpole', 'banner', 'kazan', 'campfire'] as const;
/** Gate family: 7 ramps in land 1 (owner exception, gen-sich); every other base ≤ 6. */
const rampsOf = (id: string): number => (id === 'gate' || id === 'brama' ? 7 : 6);

describe('the island Sich (M5-13)', () => {
  it.each([...ROOFED, ...AS_IS])('luh-%s mirrors the land-1 generator: atlas, size, pivot, frames, tiers', (id) => {
    const a = gen(id);
    const b = gen(`luh-${id}`);
    expect([a.atlas, b.atlas]).toEqual(['khortytsia', 'velykyi-luh']);
    expect([b.size, b.anchor, b.frames, b.variants, b.layers]).toEqual([
      a.size,
      a.anchor,
      a.frames,
      a.variants,
      a.layers,
    ]);
  });

  it.each(ROOFED)('luh-%s: the land-1 Sich budget, reed and silt instead of straw and ink', (id) => {
    for (const f of frames(gen(`luh-${id}`)).values()) {
      if (f.name.includes('@')) continue;
      const s = colorStats(f.image, palette);
      expect(s.colors, f.name).toBeLessThanOrEqual(24);
      expect(s.ramps.length, f.name).toBeLessThanOrEqual(rampsOf(id));
      expect(s.ramps, f.name).toContain('reed');
      expect(s.ramps, f.name).not.toContain('thatch');
    }
  });

  it('«Рибальські коші»: tiers I–IV in the building budget, lit at night from I, each tier adds to the silhouette', () => {
    const fs = frames(gen('koshi'));
    let prev = 0;
    for (const t of ['t1', 't2', 't3', 't4']) {
      const base = fs.get(`koshi.${t}/idle/00`) ?? fail(t);
      const s = colorStats(base.image, palette);
      expect(s.colors, t).toBeLessThanOrEqual(24);
      expect(s.ramps.length, t).toBeLessThanOrEqual(6);
      const em = fs.get(`koshi.${t}@emissive/idle/00`) ?? fail(t);
      expect(
        em.image.data.some((v, i) => i % 4 === 3 && v > 0),
        t,
      ).toBe(true);
      const solid = base.image.data.filter((v, i) => i % 4 === 3 && v > 0).length;
      expect(solid, t).toBeGreaterThan(prev + 12);
      prev = solid;
    }
  });

  it('nets: empty stakes, set, catch — each a prop, each different; the boat: moored + 4 rowing frames', () => {
    const nets = frames(gen('luh-net'));
    expect([...nets.keys()]).toEqual(['luh-net.empty/idle/00', 'luh-net.set/idle/00', 'luh-net.catch/idle/00']);
    const keys = [...nets.values()].map((f) => Buffer.from(f.image.data).toString('base64'));
    expect(new Set(keys).size).toBe(3);
    const boat = frames(gen('luh-boat'));
    expect([...boat.keys()].filter((k) => k.includes('/row/'))).toHaveLength(4);
    for (const f of [...nets.values(), ...boat.values()]) {
      const s = colorStats(f.image, palette);
      expect([s.colors <= 16, s.ramps.length <= 4], f.name).toEqual([true, true]);
    }
  });
});
