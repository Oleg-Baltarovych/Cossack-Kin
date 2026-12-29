// The `ui-frame` nine-slices (plan UI-06; since ADR 029 the рушник alone): every PNG equals its FRAME_SPECS row, stays in the palette and the
// prop budget, and keeps the seam rules of src/ui/frames.ts — a stretched axis is uniform along its length, a repeated
// tile's joins match — so `border-image` shows no seam at any box size.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPalette } from '../../../assets-src/gen/lib/palette.ts';
import { nineSlice } from '../../../assets-src/gen/ui-frame/pieces.ts';
import { decodePng, type RgbaImage } from '../../../tools/lib/png.ts';
import { frameBoxes } from '../../../src/ui/debug/frameBoxes.ts';
import { atlasIndex, buildAtlases, renderGenerator } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadGenerators } from '../../../tools/lib/sprites/load.ts';
import {
  applyFrames,
  FRAME_IDS,
  FRAME_SPECS,
  frameAtlas,
  frameSnap,
  repeatFits,
  RUSHNYK_TILE,
  rushnykWidth,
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

  it('binary alpha, ≤ 16 colours and ≤ 4 ramps per piece; gold nowhere', () => {
    for (const id of FRAME_IDS) {
      const img = image(id);
      for (let i = 0; i < img.width * img.height; i++) expect([0, 255], id).toContain(img.data[i * 4 + 3]);
      const s = colorStats(img, palette);
      expect(s.colors, id).toBeLessThanOrEqual(16);
      expect(s.ramps.length, id).toBeLessThanOrEqual(4);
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

  it('a repeated axis has an even PNG length, so an even box length keeps its tiles on whole image px', () => {
    for (const id of FRAME_IDS) {
      const { w, h, repeat } = FRAME_SPECS[id];
      if (repeat[0] === 'repeat') expect(w % 2, id).toBe(0);
      if (repeat[1] === 'repeat') expect(h % 2, id).toBe(0);
    }
    expect(repeatFits('rushnyk', 36, 6)).toBe(true);
    expect(repeatFits('rushnyk', 37, 6)).toBe(false);
    expect(repeatFits('rushnyk', 36, 7)).toBe(false);
  });

  it('?frames shows every piece on boxes that keep the rules: parity, whole рушник tiles', () => {
    for (const id of FRAME_IDS) {
      const boxes = frameBoxes(id);
      expect(boxes, id).toHaveLength(4);
      for (const [w, h] of boxes) expect(repeatFits(id, w, h), `${id} ${String(w)}×${String(h)}`).toBe(true);
    }
    for (const [w] of frameBoxes('rushnyk')) expect((w - FRAME_SPECS.rushnyk.w) % RUSHNYK_TILE).toBe(0);
  });

  it('the рушник is linen with a crimson hem and stitches', () => {
    expect(colorStats(image('rushnyk'), palette).ramps).toEqual(['crimson', 'plaster']);
  });
});

describe('ui-frame art (UI-06 art review)', () => {
  /** Ramp + shade of a px, or null when transparent. */
  function shade(id: FrameId, x: number, y: number): string | null {
    const img = image(id);
    const o = (y * img.width + x) * 4;
    if ((img.data[o + 3] ?? 0) === 0) return null;
    const entry = palette.colors.get(
      ((img.data[o] ?? 0) << 16) | ((img.data[o + 1] ?? 0) << 8) | (img.data[o + 2] ?? 0),
    );
    return entry ? `${entry.ramp} ${String(entry.index)}` : '?';
  }

  it('the рушник has mirrored end caps with a half lozenge and is laid out as caps + whole tiles', () => {
    const { w, h } = FRAME_SPECS.rushnyk;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < FRAME_SPECS.rushnyk.slice[3]; x++)
        expect(shade('rushnyk', x, y), `${String(x)},${String(y)}`).toBe(shade('rushnyk', w - 1 - x, y));
    expect(shade('rushnyk', 3, 2)).toBe('crimson 3');
    expect(rushnykWidth(1)).toBe(w);
    expect(rushnykWidth(3) - rushnykWidth(2)).toBe(RUSHNYK_TILE);
  });
});

describe('frames.ts (the DOM side)', () => {
  it('writes one border-image and one border width per piece', () => {
    const set = new Map<string, string>();
    applyFrames({ style: { setProperty: (k, v) => set.set(k, v) } }, '/atlases/');
    expect(set.size).toBe(FRAME_IDS.length * 2);
    expect(set.get('--frame-rushnyk')).toBe(
      'url("/atlases/ui-frame-rushnyk.png") 0 6 0 6 fill / 0px 6px 0px 6px / 0 repeat repeat',
    );
    expect(set.get('--frame-rushnyk-border')).toBe('0px 6px 0px 6px');
  });

  it('frameSnap paints the layer where the host box lands: round(pos · dpr) device px', () => {
    for (const dpr of [3, 3.5]) {
      for (const pos of [0, 4.5625, 5, 6.859375, 7.25, 15.96875, 100.015625]) {
        // Chromium paints the transformed layer from round(pos) css px; the translate takes it the rest of the way.
        const painted = (Math.round(pos) + frameSnap(pos, dpr)) * dpr;
        expect(painted, `${String(pos)}@${String(dpr)}`).toBeCloseTo(Math.round(pos * dpr), 9);
      }
    }
    expect(frameSnap(5, 3)).toBe(0);
  });
});
