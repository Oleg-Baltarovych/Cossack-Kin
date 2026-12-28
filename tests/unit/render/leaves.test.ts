// Falling leaves (plan M6-14, docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §2): a pure function of the seconds,
// at most 40 in the world, out of the oaks' and willows' crowns, none in the Sich, in rain or snow.
import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { LEAVES } from '../../../src/render/atmosphere/config.ts';
import { createLeafWinds, leafAt, leafCount, leafCrowns } from '../../../src/render/fx/leaves.ts';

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

  it('half are gold, a quarter straw, a quarter brown', () => {
    const crowns = leafCrowns(KHORTYTSIA_WORLD.props);
    const share = new Map<string, number>();
    const many = 4000;
    for (let i = 0; i < many; i++) {
      const colour = SECONDS.slice(0, 40).flatMap((s) => leafAt(crowns, i, s, 0)?.colour ?? [])[0];
      const name = LEAVES.colours[colour ?? 0] ?? '';
      share.set(name, (share.get(name) ?? 0) + 1 / many);
    }
    expect(share.get('b')).toBeCloseTo(0.5, 1);
    expect(share.get('a')).toBeCloseTo(0.25, 1);
    expect(share.get('c')).toBeCloseTo(0.25, 1);
  });

  it('a gale that comes up does not throw a leaf in mid-air: it takes the next one', () => {
    const crowns = leafCrowns(KHORTYTSIA_WORLD.props);
    const windOf = createLeafWinds();
    let [flown, thrown] = [0, 0];
    const FRAME = 1 / 30;
    for (let i = 0; i < 40; i++) {
      let last = null;
      for (let f = 0; f < 30 * 24; f++) {
        const s = f * FRAME;
        // Calm for six seconds, then a gale at once, as the game's wind comes.
        const leaf = leafAt(crowns, i, s, windOf(i, s, s < 6 ? 0.15 : 0.95));
        // A new life starts at the crown: only within one is a jump a jump.
        if (leaf && last && leaf.y >= last.y) thrown = Math.max(thrown, Math.abs(leaf.x - last.x));
        if (leaf && last && s > 16 && leaf.y > last.y && leaf.x > last.x) flown++;
        last = leaf;
      }
    }
    expect(thrown).toBeLessThanOrEqual(2);
    expect(flown).toBeGreaterThan(0);
  });

  it('while the clock stands a leaf has the wind of now, whenever it came', () => {
    const windOf = createLeafWinds();
    expect([windOf(0, 20, 0.15), windOf(0, 20, 0.95), windOf(0, 20, 0.5)]).toEqual([0.15, 0.95, 0.5]);
  });

  it('no trees, no leaves', () => {
    expect(leafAt([], 0, 1, 1)).toBeNull();
  });
});
