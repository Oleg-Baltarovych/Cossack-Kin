// The autumn and spring sheets (plan M6-14): a frame redraws a summer frame at its size; land 2's water stays; the
// brief's rejects that a test can see (docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §7).
import { describe, expect, it } from 'vitest';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { LEAVES } from '../../../src/render/atmosphere/config.ts';
import { buildAtlases, renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { loadGenerators, loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palettes = loadSpritePalettes();
const all = await loadGenerators();
const of = (...atlases: string[]): SpriteGenerator[] => all.filter((g) => atlases.includes(g.atlas));
const draw = (gens: readonly SpriteGenerator[]): Map<string, FrameImage> => {
  const problems: string[] = [];
  const out = new Map<string, FrameImage>();
  for (const g of gens) for (const f of renderGenerator(g, palettes.forAtlas(g.atlas), problems)) out.set(f.name, f);
  expect(problems).toEqual([]);
  return out;
};
const summer = draw(of('khortytsia', 'velykyi-luh', 'orchard'));
const SEASONS = ['autumn', 'spring'] as const;
const LANDS = ['khortytsia', 'velykyi-luh'] as const;
const sheets = SEASONS.flatMap((season) =>
  LANDS.map((land) => ({ season, land, atlas: `${land}-${season}`, frames: draw(of(`${land}-${season}`)) })),
);
const LEAF = /^autumn-leaf\./;

/** Ramp and shade of every px, null when transparent. */
const pixels = (f: FrameImage, atlas: string) => {
  const { colors } = palettes.forAtlas(atlas);
  const { data, width, height } = f.image;
  return Array.from({ length: width * height }, (_, i) =>
    (data[i * 4 + 3] ?? 0) === 0
      ? null
      : (colors.get(((data[i * 4] ?? 0) << 16) | ((data[i * 4 + 1] ?? 0) << 8) | (data[i * 4 + 2] ?? 0)) ?? null),
  );
};
const frame = (atlas: string, name: string): FrameImage => {
  const f = sheets.find((s) => s.atlas === atlas)?.frames.get(name);
  if (!f) throw new Error(`${atlas}: no ${name}`);
  return f;
};

describe.each(sheets)('$atlas', ({ season, atlas, frames }) => {
  it('is a texture any phone takes', () => {
    const out = buildAtlases(of(atlas), palettes.forAtlas(atlas)).find((a) => a.name === atlas);
    expect(out?.json.meta.size.w).toBeLessThanOrEqual(2048);
    expect(out?.json.meta.size.h).toBeLessThanOrEqual(1024);
  });

  it('redraws summer frames at their size, so anchors, taps and layouts hold', () => {
    expect(frames.size).toBeGreaterThan(20);
    for (const [name, { image, anchor }] of frames) {
      if (LEAF.test(name)) continue;
      const twin = summer.get(name.replace(`${season}-`, ''));
      expect([image.width, image.height, anchor], name).toEqual([twin?.image.width, twin?.image.height, twin?.anchor]);
    }
  });

  it('does not change a px of water', () => {
    for (const [name, f] of frames) {
      if (LEAF.test(name)) continue;
      const twin = summer.get(name.replace(`${season}-`, ''));
      if (!twin) continue;
      const now = pixels(f, atlas);
      pixels(twin, 'velykyi-luh').forEach((px, i) => {
        if (px?.ramp === 'water') expect(now[i], `${name} px ${String(i)}`).toEqual(px);
      });
    }
  });
});

const SWARDS = [
  { atlas: 'khortytsia-autumn', stem: 'autumn-ground.grass' },
  { atlas: 'velykyi-luh-autumn', stem: 'autumn-luh-ground.luh' },
] as const;
/** The px of a ground tile that went dry (thatch 1; its tufts are 2 and 3). */
const dryMap = (atlas: string, stem: string): boolean[] =>
  pixels(frame(atlas, `${stem}/idle/00`), atlas).map((p) => p?.ramp === 'thatch' && p.index === 1);

describe('autumn', () => {
  it('oaks are russet: wood, not a px of the straw a roof is made of', () => {
    for (const [atlas, name] of [
      ['khortytsia-autumn', 'autumn-oak/idle/00'],
      ['velykyi-luh-autumn', 'autumn-bort.t3/idle/00'],
    ] as const) {
      const f = frame(atlas, name);
      // The crown: the upper half.
      const crown = pixels(f, atlas)
        .slice(0, Math.floor(f.image.height / 2) * f.image.width)
        .filter((p) => p !== null);
      expect(crown.length).toBeGreaterThan(200);
      expect(
        crown.filter((p) => p.ramp === 'thatch' || p.ramp === 'grass'),
        name,
      ).toEqual([]);
      // The rest are the gold specks and the rim.
      expect(crown.filter((p) => p.ramp === 'wood').length / crown.length).toBeGreaterThan(0.7);
    }
  });

  it('the sward keeps most of its green, its dry tufts never the yellow of a roof', () => {
    for (const v of ['grass', 'grass-b', 'grass-c']) {
      const px = pixels(frame('khortytsia-autumn', `autumn-ground.${v}/idle/00`), 'khortytsia-autumn');
      expect(px.filter((p) => p?.ramp === 'grass').length / px.length).toBeGreaterThan(0.6);
      const dry = px.filter((p) => p?.ramp === 'thatch');
      expect(dry.length / px.length).toBeGreaterThan(0.12);
      for (const p of dry) expect(p?.index).toBeLessThanOrEqual(3);
    }
  });

  it('a dry patch is a streak, three rows high at most, whichever variants stand side by side', () => {
    for (const { atlas, stem } of SWARDS) {
      const tiles = ['', '-b', '-c'].map((v) => dryMap(atlas, `${stem}${v}`));
      for (const left of tiles)
        for (const right of tiles) {
          const [w, h] = [128, 32];
          const dry = (x: number, y: number): boolean => (x < 64 ? left : right)[y * 64 + (x % 64)] === true;
          const seen = new Set<number>();
          let patches = 0;
          for (let start = 0; start < w * h; start++) {
            if (seen.has(start) || !dry(start % w, Math.floor(start / w))) continue;
            patches++;
            const rows = new Set<number>();
            const open = [start];
            for (let at = open.pop(); at !== undefined; at = open.pop()) {
              if (seen.has(at)) continue;
              seen.add(at);
              const [x, y] = [at % w, Math.floor(at / w)];
              rows.add(y);
              for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++) {
                  const [nx, ny] = [x + dx, y + dy];
                  if (nx >= 0 && nx < w && ny >= 0 && ny < h && dry(nx, ny)) open.push(ny * w + nx);
                }
            }
            expect(rows.size, `${stem} at ${String(start % w)}`).toBeLessThanOrEqual(3);
          }
          expect(patches).toBeGreaterThan(10);
        }
    }
  });

  it('the tile grid does not show: dry px come back a tile further on seldom, over the variants a row mixes', () => {
    for (const { atlas, stem } of SWARDS) {
      const tiles = ['', '-b', '-c'].map((v) => dryMap(atlas, `${stem}${v}`));
      // Any two variants are neighbours equally often: the correlation of a px with the one 64 px on.
      const all_ = tiles.flat();
      const share = all_.filter(Boolean).length / all_.length;
      let both = 0;
      for (const a of tiles) for (const b of tiles) both += a.filter((d, i) => d && b[i]).length;
      const recurrence = (both / (9 * 64 * 32) - share ** 2) / (share * (1 - share));
      expect(share, stem).toBeGreaterThan(0.1);
      expect(recurrence, stem).toBeLessThanOrEqual(0.3);
    }
  });

  it('the streak over a tile’s side is one on every tile, so none is cut there', () => {
    const sides = SWARDS.flatMap(({ atlas, stem }) =>
      ['', '-b', '-c'].map((v) => {
        const dry = dryMap(atlas, `${stem}${v}`);
        return [0, 63].map((x) =>
          Array.from({ length: 32 }, (_, y) => (dry[y * 64 + x] ? y : -1)).filter((y) => y >= 0),
        );
      }),
    );
    const rows = new Set(sides.flat(2));
    expect(rows.size).toBeGreaterThan(0);
    expect(rows.size).toBeLessThanOrEqual(2);
  });

  it('the turf of a mound stays under the sward’s lit tufts: no grass 5', () => {
    for (const t of ['t1', 't2', 't3', 't4'])
      for (const [atlas, stem] of [
        ['khortytsia-autumn', 'autumn-treasury'],
        ['velykyi-luh-autumn', 'autumn-luh-treasury'],
      ] as const) {
        const px = pixels(frame(atlas, `${stem}.${t}/idle/00`), atlas).filter((p) => p?.ramp === 'grass');
        expect(px.length).toBeGreaterThan(20);
        expect(px.filter((p) => (p?.index ?? 0) > 4)).toEqual([]);
      }
  });

  it('a falling leaf is 2 px, flat or on edge, in each of its colours', () => {
    for (const c of LEAVES.colours)
      for (const n of ['00', '01']) {
        const f = frame('khortytsia-autumn', `autumn-leaf.${c}/idle/${n}`);
        expect(pixels(f, 'khortytsia-autumn').filter((p) => p !== null)).toHaveLength(2);
      }
  });
});

describe('the apiary without its mallows', () => {
  it('no crimson among the flowers in either season, and no pole of a mallow left standing', () => {
    for (const { season, atlas } of sheets.filter((s) => s.land === 'khortytsia'))
      for (const t of ['t1', 't2', 't3', 't4', 't5', 't6']) {
        const name = `apiary.${t}/idle/00`;
        const f = frame(atlas, `${season}-${name}`);
        const w = f.image.width;
        const px = pixels(f, atlas);
        expect(px.filter((p, i) => p?.ramp === 'crimson' && i >= 24 * w)).toEqual([]);
        // A mallow's green stands 11 px over the meadow, whose own grass is at most 10 deep.
        const summerGreen = (rows: number): number =>
          pixels(summer.get(name) ?? f, 'khortytsia').filter((p, i) => p?.ramp === 'grass' && i < rows * w).length;
        const green = px.filter((p, i) => (p?.ramp === 'grass' || p?.ramp === 'thatch') && i < 27 * w && t === 't2');
        if (t === 't2') expect(summerGreen(28)).toBeGreaterThan(0);
        expect(green).toEqual([]);
      }
  });
});

describe('spring', () => {
  it('a part of the steppe’s dry tussocks is green, with a tulip or two more on a tile than summer has', () => {
    let straw = 0;
    let greened = 0;
    for (const v of ['steppe', 'steppe-b', 'steppe-c']) {
      const px = pixels(frame('khortytsia-spring', `spring-ground.${v}/idle/00`), 'khortytsia-spring');
      const was = pixels(summer.get(`ground.${v}/idle/00`) ?? frame('', ''), 'khortytsia');
      const tufts = was.flatMap((p, i) => (p?.ramp === 'thatch' && p.index >= 3 ? [i] : []));
      straw += tufts.length;
      greened += tufts.filter((i) => px[i]?.ramp === 'grass').length;
      const tulips = px.filter((p, i) => {
        const before = was[i]?.ramp;
        return (p?.ramp === 'crimson' || p?.ramp === 'gold') && before !== 'crimson' && before !== 'gold';
      }).length;
      expect(tulips, v).toBeGreaterThanOrEqual(1);
      expect(tulips, v).toBeLessThanOrEqual(2);
    }
    // A tile has only a few dry tussocks since the steppe flowers (ADR 031), so the share is of all three.
    expect(greened / straw).toBeGreaterThan(0.15);
    expect(greened / straw).toBeLessThan(0.55);
  });

  it('no ripe ear on the field: green blades or sprouts, and nothing reaped', () => {
    const gold = (name: string, f: FrameImage, atlas: string): number =>
      name.includes('@')
        ? 0
        : pixels(f, atlas).filter((p) => p?.ramp === 'gold' || (p?.ramp === 'thatch' && p.index >= 4)).length;
    for (const t of [3, 4, 5, 6]) {
      const name = `field.t${String(t)}/idle/00`;
      const ripe = summer.get(name);
      if (!ripe) throw new Error(name);
      const now = gold(name, frame('khortytsia-spring', `spring-${name}`), 'khortytsia-spring');
      expect(now, name).toBeLessThan(gold(name, ripe, 'khortytsia') / 4);
    }
  });
});
