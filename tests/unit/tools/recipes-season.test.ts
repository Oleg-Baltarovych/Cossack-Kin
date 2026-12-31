// Season recipes (plan M6-14): what a snow cap may and may not touch, how the ground and still water turn to winter.
// Synthetic buffers with known shapes; the real sheets are held by gen-winter.test.ts.
import { describe, expect, it } from 'vitest';
import { createIndexBuffer, type IndexBuffer, type RampName } from '../../../assets-src/gen/lib/buffer.ts';
import { freezeWater, snowCap, snowGround } from '../../../assets-src/gen/lib/recipes-season.ts';
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palette = loadSpritePalettes().master;
const buffer = (w: number, h: number): IndexBuffer => createIndexBuffer(w, h, palette);
const fill = (b: IndexBuffer, x0: number, x1: number, y0: number, y1: number, ramp: RampName, shade = 3): void => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) b.set(x, y, { ramp, shade });
};
const ramps = (b: IndexBuffer): (RampName | null)[] =>
  Array.from({ length: b.width * b.height }, (_, i) => b.get(i % b.width, Math.floor(i / b.width)).ramp);
const isSnow = (b: IndexBuffer, x: number, y: number): boolean => b.get(x, y).ramp === 'plaster';

/** A hipped thatch roof 40 px wide, rows 4–33, on a wood wall down to row 50. */
function house(): IndexBuffer {
  const b = buffer(48, 56);
  for (let y = 4; y <= 33; y++) {
    const inset = Math.max(0, 14 - Math.floor((y - 4) / 2));
    fill(b, 4 + inset, 43 - inset, y, y, 'thatch');
  }
  fill(b, 7, 40, 34, 50, 'wood');
  return b;
}

describe('snowCap', () => {
  it('stays inside the silhouette: not one px appears or disappears', () => {
    const b = house();
    const before = ramps(b).map((r) => r !== null);
    snowCap(b, 'house');
    expect(ramps(b).map((r) => r !== null)).toEqual(before);
    expect(ramps(b).filter((r) => r === 'plaster').length).toBeGreaterThan(100);
  });

  it('covers a thatch from the ridge down, thinning, and leaves the last rows over the eave bare', () => {
    const b = house();
    snowCap(b, 'house');
    const share = (y0: number, y1: number): number => {
      let snow = 0;
      let all = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = 18; x <= 29; x++) {
          all++;
          if (isSnow(b, x, y)) snow++;
        }
      }
      return snow / all;
    };
    expect(share(4, 8)).toBeGreaterThan(0.9);
    expect(share(14, 18)).toBeLessThan(share(4, 8));
    expect(share(14, 18)).toBeGreaterThan(0.2);
    expect(share(24, 33)).toBe(0);
    // The walls under the eave keep their wood.
    for (let y = 34; y <= 50; y++) for (let x = 7; x <= 40; x++) expect(b.get(x, y).ramp).toBe('wood');
  });

  it('never covers gilt, рушники, windows or whitewash', () => {
    for (const ramp of ['gold', 'crimson', 'ink', 'cloth'] as const) {
      const b = buffer(12, 12);
      fill(b, 2, 9, 2, 10, ramp);
      snowCap(b, ramp);
      expect(ramps(b).filter((r) => r !== null && r !== ramp)).toEqual([]);
    }
  });

  it('a dome takes snow on its lit left shoulder only, two px deep; a gilt one stays clean', () => {
    const dome = (ramp: RampName): IndexBuffer => {
      const b = buffer(24, 20);
      for (let y = 2; y < 14; y++) {
        const half = Math.min(9, 2 + (y - 2));
        fill(b, 12 - half, 11 + half, y, y, ramp);
      }
      snowCap(b, 'dome', { domes: [[2, 21, 2, 14]] });
      return b;
    };
    const b = dome('stone');
    for (let y = 2; y < 20; y++) {
      const row = Array.from({ length: 24 }, (_, x) => x).filter((x) => isSnow(b, x, y));
      if (y <= 9) expect(row.length, `row ${String(y)}`).toBeGreaterThanOrEqual(2);
      expect(row.length, `row ${String(y)}`).toBeLessThanOrEqual(4);
      expect(
        row.every((x) => x < 12),
        `row ${String(y)}`,
      ).toBe(true);
      if (y > 10) expect(row).toEqual([]);
    }
    expect(ramps(dome('gold')).filter((r) => r === 'plaster')).toEqual([]);
  });

  it('keeps a melted ring round a chimney', () => {
    const b = house();
    fill(b, 24, 27, 0, 8, 'stone', 5);
    snowCap(b, 'chimney');
    for (let y = 0; y <= 10; y++)
      for (let x = 22; x <= 29; x++) expect(isSnow(b, x, y), `${String(x)},${String(y)}`).toBe(false);
    expect(isSnow(b, 19, 5)).toBe(true);
  });
});

describe('snowGround', () => {
  const tile = (): IndexBuffer => {
    const b = buffer(64, 32);
    fill(b, 0, 63, 0, 31, 'grass', 2);
    for (let i = 0; i < 40; i++) fill(b, (i * 7) % 60, ((i * 7) % 60) + 2, (i * 5) % 32, (i * 5) % 32, 'grass', 4);
    return b;
  };

  it('leaves no green and shows both snow and dry grass', () => {
    const b = tile();
    snowGround(b, 'ground.test');
    const all = ramps(b);
    expect(all.filter((r) => r === 'grass' || r === 'foliage')).toEqual([]);
    const share = (ramp: RampName): number => all.filter((r) => r === ramp).length / all.length;
    expect(share('stone')).toBeGreaterThan(0.85);
    expect(share('thatch')).toBeGreaterThan(0);
  });

  it('drifts continue across every tile edge: neighbours of any variant meet', () => {
    // Two variants of a tile side by side and one under the other: along the shared edges the drift pattern agrees.
    const flat = (key: string): IndexBuffer => {
      const b = buffer(64, 32);
      fill(b, 0, 63, 0, 31, 'grass', 2);
      snowGround(b, key);
      return b;
    };
    const a = flat('ground.a');
    const c = flat('ground.c');
    for (let y = 0; y < 32; y++) expect(a.get(0, y).shade).toBe(c.get(0, y).shade);
    for (let x = 0; x < 64; x++) expect(a.get(x, 31).shade).toBe(c.get(x, 31).shade);
    expect(ramps(a).length).toBe(ramps(c).length);
    let differs = 0;
    for (let y = 8; y < 24; y++) for (let x = 12; x < 52; x++) if (a.get(x, y).shade !== c.get(x, y).shade) differs++;
    expect(differs).toBeGreaterThan(50);
  });

  it('trodden snow is grey on a third of it, bare earth on under a third, on every variant differently, and runs on over every edge', () => {
    const flat = (key: string, wear: number): IndexBuffer => {
      const b = buffer(64, 32);
      fill(b, 0, 63, 0, 31, 'earth', 3);
      snowGround(b, key, { earth: 'trodden', wear });
      return b;
    };
    const greys = (b: IndexBuffer): number => {
      let n = 0;
      for (let y = 0; y < b.height; y++)
        for (let x = 0; x < b.width; x++) if (b.get(x, y).ramp === 'stone' && b.get(x, y).shade === 4) n += 1;
      return n;
    };
    const tiles = [flat('ground.maidan', -0.06), flat('ground.maidan-b', 0), flat('ground.maidan-c', 0.06)];
    const bare = (b: IndexBuffer, x: number, y: number): boolean => b.get(x, y).ramp === 'earth';
    const share = tiles.map((b) => ramps(b).filter((r) => r === 'earth').length / (64 * 32));
    const grey = tiles.map((b) => greys(b) / (64 * 32));
    const mean = (xs: readonly number[]): number => xs.reduce((a, s) => a + s, 0) / xs.length;
    expect(mean(share)).toBeGreaterThan(0.15);
    expect(mean(share)).toBeLessThan(0.3);
    expect(mean(grey)).toBeGreaterThan(0.2);
    expect(mean(grey)).toBeLessThan(0.4);
    expect(new Set(share).size).toBe(3);
    // The tile's first row and column are the same on every variant: what a neighbour's last ones run into.
    for (const b of tiles.slice(1)) {
      for (let x = 0; x < 64; x++) expect(bare(b, x, 0), `x ${String(x)}`).toBe(bare(tiles[0] ?? b, x, 0));
      for (let y = 0; y < 32; y++) expect(bare(b, 0, y), `y ${String(y)}`).toBe(bare(tiles[0] ?? b, 0, y));
    }
  });

  it('never touches a water px', () => {
    const b = tile();
    fill(b, 0, 63, 10, 14, 'water', 3);
    snowGround(b, 'ground.moat');
    for (let y = 10; y <= 14; y++)
      for (let x = 0; x < 64; x++) expect(b.get(x, y)).toMatchObject({ ramp: 'water', shade: 3 });
  });
});

describe('freezeWater', () => {
  it('turns every water px to ice and nothing else', () => {
    const b = buffer(64, 32);
    fill(b, 0, 63, 0, 9, 'earth', 2);
    fill(b, 0, 63, 10, 20, 'water', 1);
    freezeWater(b, 'moat');
    for (let x = 0; x < 64; x++) {
      expect(b.get(x, 9)).toMatchObject({ ramp: 'earth', shade: 2 });
      for (let y = 10; y <= 20; y++) {
        const px = b.get(x, y);
        expect(px.ramp === 'stone' || (px.ramp === 'water' && px.shade >= 5)).toBe(true);
      }
    }
  });
});
