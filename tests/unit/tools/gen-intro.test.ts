// The intro's sheet (plan M9-05): three whole pictures at the places src/ui/intro.ts tells the window.
import { expect, it } from 'vitest';
import intro from '../../../assets-src/gen/intro/scenes/index.ts';
import { INTRO, INTRO_SCENES } from '../../../src/ui/intro.ts';
import { decodePng } from '../../../tools/lib/png.ts';
import { buildAtlases } from '../../../tools/lib/sprites/atlas.ts';
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

it('every scene is opaque edge to edge, with clear rows between them, and no two are alike', () => {
  const [atlas] = buildAtlases([intro], loadSpritePalettes().forAtlas('intro'));
  if (!atlas) throw new Error('no sheet');
  const png = decodePng(atlas.png);
  expect(png.width).toBe(INTRO.w);
  const rows = (from: number, count: number) => png.data.slice(from * INTRO.w * 4, (from + count) * INTRO.w * 4);
  const alphas = (data: Uint8Array): Set<number | undefined> => new Set(data.filter((_, i) => i % 4 === 3));
  const scenes = INTRO_SCENES.map((_, i) => rows(i * INTRO.pitch, INTRO.h));
  for (const [i, scene] of scenes.entries()) {
    expect(alphas(scene)).toEqual(new Set([255]));
    expect(alphas(rows(i * INTRO.pitch + INTRO.h, INTRO.pitch - INTRO.h))).toEqual(new Set([0]));
  }
  expect(new Set(scenes.map((s) => Buffer.from(s).toString('base64'))).size).toBe(INTRO_SCENES.length);
});
