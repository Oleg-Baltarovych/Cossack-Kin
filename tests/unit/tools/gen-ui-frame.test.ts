// The `ui-frame` nine-slices (plan UI-06, ADR 014): every PNG equals its FRAME_SPECS row, stays in the palette and the
// prop budget, and keeps the seam rules of src/ui/frames.ts — a stretched axis is uniform along its length, a repeated
// tile's joins match — so `border-image` shows no seam at any box size.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPalette } from '../../../assets-src/gen/lib/palette.ts';
import { nineSlice } from '../../../assets-src/gen/ui-frame/pieces.ts';
import { decodePng, type RgbaImage } from '../../../tools/lib/png.ts';
import { atlasIndex, buildAtlases, renderGenerator } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadGenerators } from '../../../tools/lib/sprites/load.ts';
import {
  applyFrames,
  FRAME_IDS,
  FRAME_SPECS,
  frameAtlas,
  frameBorderImage,
  frameSnap,
  type FrameId,
} from '../../../src/ui/frames.ts';

const palette = loadPalette(JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')));

function image(id: FrameId): RgbaImage {
  const problems: string[] = [];
  const [frame] = renderGenerator(nineSlice(id), palette, problems);
  expect(problems).toEqual([]);
  if (!frame) throw new Error(`no frame for ${id}`);
  return frame.image;
}

/** The px as one number (RGBA), 0 = transparent. */
function px(img: RgbaImage, x: number, y: number): number {
  const o = (y * img.width + x) * 4;
  const a = img.data[o + 3] ?? 0;
  if (a === 0) return 0;
  return ((img.data[o] ?? 0) << 24) | ((img.data[o + 1] ?? 0) << 16) | ((img.data[o + 2] ?? 0) << 8) | a;
}
const column = (img: RgbaImage, x: number): number[] => Array.from({ length: img.height }, (_, y) => px(img, x, y));
const row = (img: RgbaImage, y: number): number[] => Array.from({ length: img.width }, (_, x) => px(img, x, y));

describe('ui-frame nine-slices (UI-06)', () => {
  it('one standalone generator per FRAME_IDS entry, and each PNG is exactly its FRAME_SPECS size', async () => {
    const loaded = (await loadGenerators()).filter((g) => g.atlas.startsWith('ui-frame-'));
    expect(loaded.map((g) => g.atlas).sort()).toEqual(FRAME_IDS.map(frameAtlas).sort());
    expect(loaded.every((g) => g.standalone === true)).toBe(true);

    const atlases = buildAtlases(loaded, palette);
    for (const id of FRAME_IDS) {
      const out = atlases.find((a) => a.name === frameAtlas(id));
      const png = decodePng(out?.png ?? Buffer.alloc(0));
      expect([png.width, png.height], id).toEqual([FRAME_SPECS[id].w, FRAME_SPECS[id].h]);
      expect(Buffer.from(png.data).equals(Buffer.from(image(id).data)), id).toBe(true);
      const { slice, w, h } = FRAME_SPECS[id];
      // Slices leave a middle on both axes.
      expect(slice[1] + slice[3], id).toBeLessThan(w);
      expect(slice[0] + slice[2], id).toBeLessThan(h);
    }
    expect(atlasIndex(atlases).atlases).toEqual([]);
  });

  it('binary alpha, ≤ 16 colours and ≤ 4 ramps per piece; crimson only in the рушник, gold nowhere', () => {
    for (const id of FRAME_IDS) {
      const img = image(id);
      for (let i = 0; i < img.width * img.height; i++) expect([0, 255], id).toContain(img.data[i * 4 + 3]);
      const s = colorStats(img, palette);
      expect(s.colors, id).toBeLessThanOrEqual(16);
      expect(s.ramps.length, id).toBeLessThanOrEqual(4);
      expect(s.ramps.includes('crimson'), id).toBe(id === 'rushnyk');
      expect(s.ramps, id).not.toContain('gold');
    }
  });

  it('a stretched axis is uniform along its length: edges and middle', () => {
    for (const id of FRAME_IDS) {
      const img = image(id);
      const { w, h, slice, repeat } = FRAME_SPECS[id];
      const [top, right, bottom, left] = slice;
      if (repeat[0] === 'stretch') {
        // Every column of the middle band (top edge, middle, bottom edge) equals the first one.
        for (let x = left + 1; x < w - right; x++)
          expect(column(img, x), `${id} x=${String(x)}`).toEqual(column(img, left));
      }
      if (repeat[1] === 'stretch') {
        for (let y = top + 1; y < h - bottom; y++) expect(row(img, y), `${id} y=${String(y)}`).toEqual(row(img, top));
      }
    }
  });

  it('a repeated axis has matching joins: the lines on both sides of the tile and its first and last line are equal', () => {
    for (const id of FRAME_IDS) {
      const img = image(id);
      const { w, h, slice, repeat } = FRAME_SPECS[id];
      const [top, right, bottom, left] = slice;
      if (repeat[0] === 'repeat') {
        const join = column(img, left);
        for (const x of [left - 1, w - right - 1, w - right]) {
          if (x >= 0 && x < w) expect(column(img, x), `${id} x=${String(x)}`).toEqual(join);
        }
      }
      if (repeat[1] === 'repeat') {
        const join = row(img, top);
        for (const y of [top - 1, h - bottom - 1, h - bottom]) {
          if (y >= 0 && y < h) expect(row(img, y), `${id} y=${String(y)}`).toEqual(join);
        }
      }
    }
  });

  it('only the рушник repeats on both axes (its box keeps the tile height): a 2-D repeat at a half-px phase jogs', () => {
    const both = FRAME_IDS.filter((id) => FRAME_SPECS[id].repeat.every((r) => r === 'repeat'));
    expect(both).toEqual(['rushnyk']);
  });

  it('the рушник is linen with a crimson hem and stitches; the panel grain is one step of wood', () => {
    expect(colorStats(image('rushnyk'), palette).ramps).toEqual(['crimson', 'plaster']);
    const panel = image('panel');
    const shades = new Set<number>();
    const { top, slice } = { top: FRAME_SPECS.panel.slice[0], slice: FRAME_SPECS.panel.slice };
    for (let x = slice[3]; x < FRAME_SPECS.panel.w - slice[1]; x++) {
      const o = (top * panel.width + x) * 4;
      const rgb = ((panel.data[o] ?? 0) << 16) | ((panel.data[o + 1] ?? 0) << 8) | (panel.data[o + 2] ?? 0);
      const entry = palette.colors.get(rgb);
      expect(entry?.ramp).toBe('wood');
      shades.add(entry?.index ?? -1);
    }
    // The board is wood 1; grain and seam one step either way.
    expect([...shades].sort()).toEqual([0, 1, 2]);
  });
});

describe('frames.ts (the DOM side)', () => {
  it('writes one border-image and one border width per piece', () => {
    const set = new Map<string, string>();
    applyFrames({ style: { setProperty: (k, v) => set.set(k, v) } }, '/atlases/');
    expect(set.size).toBe(FRAME_IDS.length * 2);
    expect(set.get('--frame-frame')).toBe(
      'url("/atlases/ui-frame-frame.png") 3 4 5 4 fill / 3px 4px 5px 4px / 0 repeat stretch',
    );
    expect(set.get('--frame-rushnyk-border')).toBe('0px 2px 0px 2px');
    expect(frameBorderImage('card', 'a/')).toContain('a/ui-frame-card.png');
  });

  it('frameSnap puts the painted layer on a whole device px', () => {
    for (const dpr of [3, 3.5]) {
      for (const pos of [0, 4.5625, 5, 6.859375, 15.96875, 100.015625]) {
        const painted = Math.round(pos) * dpr + frameSnap(pos, dpr) * dpr;
        expect(Math.abs(painted - Math.round(painted)), `${String(pos)}@${String(dpr)}`).toBeLessThan(1e-9);
      }
      expect(frameSnap(7.25, 3)).toBe(0);
    }
    // An odd css px at 3.5 is half a device px off: half a device px forward.
    expect(frameSnap(4.5625, 3.5)).toBeCloseTo(0.5 / 3.5, 12);
  });
});
