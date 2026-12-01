// The `ui-frame` nine-slices (plan UI-06, ADR 014): every PNG equals its FRAME_SPECS row, stays in the palette and the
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
import grainGenerator from '../../../assets-src/gen/ui-grain/board/index.ts';
import {
  applyFrames,
  BOARD_GRAIN,
  FRAME_IDS,
  FRAME_SPECS,
  frameAtlas,
  frameBorderImage,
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

  it('a repeated axis has an even PNG length, so an even box length keeps its tiles on whole image px', () => {
    for (const id of FRAME_IDS) {
      const { w, h, repeat } = FRAME_SPECS[id];
      if (repeat[0] === 'repeat') expect(w % 2, id).toBe(0);
      if (repeat[1] === 'repeat') expect(h % 2, id).toBe(0);
    }
    expect(repeatFits('panel', 44, 13)).toBe(true);
    expect(repeatFits('panel', 45, 13)).toBe(false);
    expect(repeatFits('control', 45, 13)).toBe(true);
    expect(repeatFits('rushnyk', 36, 7)).toBe(false);
  });

  it('?frames shows every piece on boxes that keep the rules: parity, whole рушник tiles, frame ≥ 24 px wide', () => {
    for (const id of FRAME_IDS) {
      const boxes = frameBoxes(id);
      expect(boxes, id).toHaveLength(4);
      for (const [w, h] of boxes) expect(repeatFits(id, w, h), `${id} ${String(w)}×${String(h)}`).toBe(true);
    }
    expect(Math.min(...frameBoxes('frame').map(([w]) => w))).toBeGreaterThanOrEqual(24);
    for (const [w] of frameBoxes('rushnyk')) expect((w - FRAME_SPECS.rushnyk.w) % RUSHNYK_TILE).toBe(0);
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
  const middleRow = (id: FrameId): string[] => {
    const { slice, w, h } = FRAME_SPECS[id];
    const y = Math.floor((slice[0] + h - slice[2]) / 2);
    return Array.from({ length: w - slice[1] - slice[3] }, (_, i) => shade(id, slice[3] + i, y) ?? 'none');
  };

  it('the frame board has the same square ink corner at all four outer corners (none lets the panel show through)', () => {
    const { w, h } = FRAME_SPECS.frame;
    const lipTop = h - 2; // the «зубці» rows hang below the board
    const corners = [
      [0, 0],
      [w - 1, 0],
      [0, lipTop - 1],
      [w - 1, lipTop - 1],
    ] as const;
    expect(corners.map(([x, y]) => shade('frame', x, y))).toEqual(['ink 0', 'ink 0', 'ink 0', 'ink 0']);
  });

  it('the frame is a border only: its middle is transparent and not filled', () => {
    expect(FRAME_SPECS.frame.fill).toBe(false);
    expect(new Set(middleRow('frame'))).toEqual(new Set(['none']));
  });

  it('card and plaque bodies carry vertical grain one step from wood 0 (plus one ink 1 seam on the plaque)', () => {
    expect(new Set(middleRow('card'))).toEqual(new Set(['wood 0', 'wood 1']));
    expect(new Set(middleRow('plaque'))).toEqual(new Set(['wood 0', 'wood 1', 'ink 1']));
    expect(middleRow('plaque').filter((s) => s === 'ink 1')).toHaveLength(1);
  });

  it('the plaque has the same 2×2 nail head in all four corners: lit top-left, shaded bottom-right', () => {
    const { w, h } = FRAME_SPECS.plaque;
    for (const [x, y] of [
      [2, 2],
      [w - 4, 2],
      [2, h - 4],
      [w - 4, h - 4],
    ] as const) {
      expect([
        shade('plaque', x, y),
        shade('plaque', x + 1, y),
        shade('plaque', x, y + 1),
        shade('plaque', x + 1, y + 1),
      ]).toEqual(['wood 4', 'wood 2', 'wood 2', 'ink 1']);
    }
  });

  it('the рушник has mirrored end caps with a half lozenge and is laid out as caps + whole tiles', () => {
    const { w, h } = FRAME_SPECS.rushnyk;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < FRAME_SPECS.rushnyk.slice[3]; x++)
        expect(shade('rushnyk', x, y), `${String(x)},${String(y)}`).toBe(shade('rushnyk', w - 1 - x, y));
    expect(shade('rushnyk', 3, 2)).toBe('crimson 3');
    expect(rushnykWidth(1)).toBe(w);
    expect(rushnykWidth(3) - rushnykWidth(2)).toBe(RUSHNYK_TILE);
  });

  it('the parchment wears differently in each corner (burn notch in thatch 2, a thatch 3 fleck), never mirrored', () => {
    const { w, h, slice } = FRAME_SPECS.parchment;
    const c = slice[0];
    const corner = (fx: (i: number) => number, fy: (j: number) => number): string =>
      Array.from({ length: c * c }, (_, k) => shade('parchment', fx(k % c), fy(Math.floor(k / c)))).join('|');
    const tl = corner(
      (i) => i,
      (j) => j,
    );
    const tr = corner(
      (i) => w - 1 - i,
      (j) => j,
    );
    const bl = corner(
      (i) => i,
      (j) => h - 1 - j,
    );
    const br = corner(
      (i) => w - 1 - i,
      (j) => h - 1 - j,
    );
    expect(new Set([tl, tr, bl, br]).size).toBe(4);
    for (const s of [tl, tr, bl, br]) {
      expect(s).toContain('thatch 2');
      expect(s).toContain('thatch 3');
    }
  });
});

describe('frames.ts (the DOM side)', () => {
  it('writes one border-image and one border width per piece; only filled pieces fill', () => {
    const set = new Map<string, string>();
    applyFrames({ style: { setProperty: (k, v) => set.set(k, v) } }, '/atlases/');
    // + the board's grain tile and its offset under the caps (UI-10 art re-check).
    expect(set.size).toBe(FRAME_IDS.length * 2 + 2);
    expect(set.get('--frame-board-grain')).toBe(`url("/atlases/${BOARD_GRAIN.atlas}.png")`);
    expect(set.get('--frame-frame')).toBe(
      'url("/atlases/ui-frame-frame.png") 3 4 5 4 / 3px 4px 5px 4px / 0 repeat stretch',
    );
    expect(set.get('--frame-panel')).toContain(' 1 2 1 2 fill / ');
    expect(set.get('--frame-rushnyk-border')).toBe('0px 6px 0px 6px');
    expect(frameBorderImage('card', 'a/')).toContain('a/ui-frame-card.png');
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

describe('the board grain tile (UI-10 art re-check)', () => {
  const problems: string[] = [];
  const [frame] = renderGenerator(grainGenerator, palette, problems);
  const img = frame?.image;
  /** A wood shade as `px` reads it (RGBA in one number). */
  const wood = (shade: number): number => ((palette.ramps.get('wood')?.[shade] ?? 0) << 8) | 255;

  it('is the BOARD_GRAIN size, wood 0 with wood 1 streaks only, opaque', () => {
    expect(problems).toEqual([]);
    if (!img) throw new Error('no grain');
    expect([img.width, img.height]).toEqual([BOARD_GRAIN.w, BOARD_GRAIN.h]);
    const seen = new Set<number>();
    for (let y = 0; y < img.height; y++) for (const v of row(img, y)) seen.add(v);
    expect([...seen].sort()).toEqual([wood(0), wood(1)].sort());
  });

  it('a streak every 4–5 px (across the vertical join too), each 50–60 % dashes, no dash start shared by neighbours', () => {
    if (!img) throw new Error('no grain');
    const streaks = Array.from({ length: img.height }, (_, y) => y).filter((y) => row(img, y).includes(wood(1)));
    const gaps = streaks.map(
      (y, i) => (streaks[(i + 1) % streaks.length] ?? 0) - y + (i === streaks.length - 1 ? img.height : 0),
    );
    for (const g of gaps) expect([4, 5]).toContain(g);
    for (const y of streaks) {
      const lit = row(img, y).filter((v) => v === wood(1)).length / img.width;
      expect(lit, `row ${String(y)}`).toBeGreaterThanOrEqual(0.5);
      expect(lit, `row ${String(y)}`).toBeLessThanOrEqual(0.6);
    }
    // Neighbouring streaks (across the join too) never start a dash in the same column: the dashes do not stack.
    const starts = (y: number): number[] =>
      row(img, y).flatMap((v, x) =>
        v === wood(1) && px(img, (x + img.width - 1) % img.width, y) !== wood(1) ? [x] : [],
      );
    streaks.forEach((y, i) => {
      const next = starts(streaks[(i + 1) % streaks.length] ?? 0);
      expect(
        starts(y).filter((x) => next.includes(x)),
        `streak ${String(y)}`,
      ).toEqual([]);
    });
  });
});
