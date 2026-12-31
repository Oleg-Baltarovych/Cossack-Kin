// The guests' sprites (plan M6-15, SPEC §2.6, §3.9): two birds one tells apart by their shape and colours, the sign's two
// states, the deal's pennant — palette only, whole and inside their frames, the birds' feet on the pivot row where they
// stand.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import dealPennant from '../../../assets-src/gen/meta/deal-pennant/index.ts';
import { magpie, MAGPIE_FEET, magpieNight } from '../../../assets-src/gen/meta/magpie/index.ts';
import stork, { STORK_FEET } from '../../../assets-src/gen/meta/stork/index.ts';
import visitMark from '../../../assets-src/gen/meta/visit-mark/index.ts';
import { drawn } from '../../../assets-src/gen/lib/drawn.ts';
import { loadPalette } from '../../../assets-src/gen/lib/palette.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { BIRD, VISIT_MARK } from '../../../src/render/atmosphere/config.ts';

const palette = loadPalette(JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')));
function render(gen: SpriteGenerator): FrameImage[] {
  const problems: string[] = [];
  const frames = renderGenerator(gen, palette, problems);
  expect(problems, gen.id).toEqual([]);
  return frames;
}
/** The opaque box of a frame and its colours. */
function shape({ image }: FrameImage) {
  let [x0, y0, x1, y1] = [image.width, image.height, -1, -1];
  const colours = new Map<string, number>();
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if ((image.data[i + 3] ?? 0) === 0) continue;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      const c = [0, 1, 2].map((k) => String(image.data[i + k])).join(',');
      colours.set(c, (colours.get(c) ?? 0) + 1);
    }
  return { x0, y0, x1, y1, colours };
}
const key = (f: FrameImage): string => Buffer.from(f.image.data).toString('base64');
const named = (frames: readonly FrameImage[], part: string): FrameImage[] =>
  frames.filter((f) => f.name.includes(part));

describe('the birds (M6-15)', () => {
  const birds = [
    { gen: stork, feet: STORK_FEET, frames: render(stork) },
    { gen: magpie, feet: MAGPIE_FEET, frames: render(magpie) },
  ] as const;

  it('fly 4, landing 6; every frame its own drawing', () => {
    for (const { gen, frames } of birds) {
      expect(gen.frames).toEqual({ fly: 4, landing: BIRD.landFrames });
      expect(new Set(frames.map(key)).size).toBe(frames.length);
    }
  });

  it('the landed bird stands on the pivot row, and no frame hangs under it', () => {
    for (const { feet, frames } of birds) {
      const landed = named(frames, 'landing').at(-1);
      if (!landed) throw new Error('no landed frame');
      expect(shape(landed).y1).toBe(feet.y);
      for (const f of frames) expect(shape(f).y1, f.name).toBeLessThanOrEqual(feet.y);
    }
  });

  it('each fits the box the flight counts with', () => {
    for (const { feet, frames } of birds)
      for (const f of named(frames, 'fly')) {
        const s = shape(f);
        expect(feet.x - s.x0, f.name).toBeLessThanOrEqual(BIRD.half);
        expect(s.x1 - feet.x, f.name).toBeLessThanOrEqual(BIRD.half);
        expect(feet.y - s.y0, f.name).toBeLessThanOrEqual(2 * BIRD.body);
      }
  });

  it('the magpie of the night is the same bird, all of it paler than the night sky behind (M9-11)', () => {
    const night = render(magpieNight);
    const day = render(magpie);
    /** The night sky's own dark blue (`water` 1), and the moonlight the bird is multiplied by. */
    const [sky, moon] = [
      [0x14, 0x2f, 0x52],
      [0xa8, 0xd8, 0xea],
    ];
    const luma = ([r = 0, g = 0, b = 0]: readonly number[]): number => 0.3 * r + 0.59 * g + 0.11 * b;
    night.forEach((f, i) => {
      const { colours } = shape(f);
      const count = (m: ReadonlyMap<string, number>): number => [...m.values()].reduce((a, n) => a + n, 0);
      expect(count(colours)).toBe(count(shape(day[i] ?? f).colours));
      for (const c of colours.keys()) {
        const lit = c.split(',').map((v, k) => (Number(v) * (moon[k] ?? 255)) / 255);
        expect(luma(lit), `${f.name} ${c}`).toBeGreaterThan(luma(sky));
      }
    });
  });

  it('the magpie is no small stork: no red on it, and mostly dark where the stork is mostly light', () => {
    const [s, m] = birds.map(({ frames }) => {
      const landed = named(frames, 'landing').at(-1);
      if (!landed) throw new Error('no landed frame');
      const { colours } = shape(landed);
      const rgb = [...colours].map(([c, n]) => ({ c: c.split(',').map(Number), n }));
      const sum = rgb.reduce((a, { n }) => a + n, 0);
      const light = rgb.reduce((a, { c, n }) => a + (Math.min(...c) > 150 ? n : 0), 0) / sum;
      const red = rgb.some(({ c: [r = 0, g = 0, b = 0] }) => r > 120 && g < 70 && b < 90);
      return { light, red };
    });
    expect(s?.red).toBe(true);
    expect(m?.red).toBe(false);
    expect(s?.light ?? 0).toBeGreaterThan(m?.light ?? 1);
  });
});

describe('the sign and the pennant (M6-15)', () => {
  it('«tap me» and «done» differ by shape, not by colour alone; both stand over the head', () => {
    const [ask, done] = ['.ask/', '.done/'].map((v) => named(render(visitMark), v)[0]);
    if (!ask || !done) throw new Error('two signs');
    const alpha = (f: FrameImage): string => f.image.data.filter((_, i) => i % 4 === 3).join();
    expect(alpha(ask)).not.toBe(alpha(done));
    expect(VISIT_MARK.lift).toBeGreaterThanOrEqual(VISIT_MARK.figure.h);
  });

  it('the pennant waves in 4 frames on a pole that stands still, with its shadow on the ground', () => {
    const frames = render(dealPennant);
    const base = frames.filter((f) => !f.name.includes('@'));
    expect(base).toHaveLength(4);
    expect(new Set(base.map(key)).size).toBe(4);
    expect(new Set(base.map((f) => `${String(shape(f).x0)}:${String(shape(f).y1)}`)).size).toBe(1);
    expect(named(frames, '@shadow').length).toBeGreaterThan(0);
  });
});

describe('drawn: a figure written px by px', () => {
  it('sets every named px at its place and refuses a character out of the legend', () => {
    const plot = drawn(['.a', 'a.'], { a: ['ink', 1] }, 3, 5);
    expect(plot.get(4, 5)).toBeTruthy();
    expect(plot.get(3, 6)).toBeTruthy();
    expect(() => drawn(['.b'], { a: ['ink', 1] })).toThrow(/legend/u);
  });
});
