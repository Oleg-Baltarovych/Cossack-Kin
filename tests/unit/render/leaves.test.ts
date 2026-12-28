// Falling leaves (plan M6-14, docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §2): a pure function of the seconds,
// at most 40 in the world, out of the oaks' and willows' crowns, none in the Sich, in rain or snow.
import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { LEAVES } from '../../../src/render/atmosphere/config.ts';
import { leafAt, leafCount, leafCrowns } from '../../../src/render/fx/leaves.ts';

const clear = { clear: 1, rain: 0, fog: 0, snow: 0 };
const SECONDS = Array.from({ length: 400 }, (_, i) => i * 0.37);

describe('falling leaves', () => {
  it('0 / 20 / 40 in the world by tier, none in rain or snow, fewer as the rain comes', () => {
    expect((['low', 'med', 'high'] as const).map((t) => leafCount(t, clear))).toEqual([0, 20, 40]);
    expect(leafCount('high', { ...clear, clear: 0, rain: 1 })).toBe(0);
    expect(leafCount('high', { ...clear, clear: 0, snow: 1 })).toBe(0);
    expect(leafCount('high', { ...clear, clear: 0.5, rain: 0.5 })).toBe(20);
  });

  it.each([
    ['land 1', KHORTYTSIA_WORLD],
    ['land 2', LUH_WORLD],
  ] as const)('%s: every leaf stays between a crown and the ground under it, however hard it blows', (_, world) => {
    const crowns = leafCrowns(world.props);
    const sich = world.zones.find((z) => z.id === 'sich');
    if (!sich) throw new Error('no Sich');
    expect(crowns.length).toBeGreaterThan(2);
    for (const c of crowns) expect(c.x1).toBeLessThan(sich.x0);
    let seen = 0;
    for (const s of SECONDS)
      for (let i = 0; i < 40; i++) {
        const leaf = leafAt(crowns, i, s, 1);
        const crown = crowns[i % crowns.length];
        if (!leaf || !crown) continue;
        seen++;
        expect(leaf.y).toBeGreaterThanOrEqual(Math.floor(crown.y0));
        expect(leaf.y).toBeLessThanOrEqual(crown.ground);
        expect(leaf.x).toBeGreaterThanOrEqual(crown.x0 - LEAVES.sway - 1);
        expect(leaf.x).toBeLessThanOrEqual(crown.x1 + LEAVES.sway + 1 + LEAVES.drift * LEAVES.life);
      }
    expect(seen).toBeGreaterThan(SECONDS.length * 10);
  });

  it('the same second gives the same leaf; a second later it is lower; a wind takes it downwind', () => {
    const crowns = leafCrowns(KHORTYTSIA_WORLD.props);
    const falling = SECONDS.flatMap((s) => {
      const [a, again, later, calm] = [
        leafAt(crowns, 3, s, 0.5),
        leafAt(crowns, 3, s, 0.5),
        leafAt(crowns, 3, s + 1, 0.5),
        leafAt(crowns, 3, s, 0),
      ];
      expect(again).toEqual(a);
      const mid = a && later && calm && later.y > a.y;
      return mid ? [{ a, calm }] : [];
    });
    expect(falling.length).toBeGreaterThan(50);
    for (const { a, calm } of falling) expect(a.x).toBeGreaterThanOrEqual(calm.x);
  });

  it('no trees, no leaves', () => {
    expect(leafAt([], 0, 1, 1)).toBeNull();
  });
});
