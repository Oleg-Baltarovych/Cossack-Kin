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

  it('a falling leaf is 2 px, flat or on edge, in each of its colours', () => {
    for (const c of LEAVES.colours)
      for (const n of ['00', '01']) {
        const f = frame('khortytsia-autumn', `autumn-leaf.${c}/idle/${n}`);
        expect(pixels(f, 'khortytsia-autumn').filter((p) => p !== null)).toHaveLength(2);
      }
  });
});

describe('spring', () => {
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
