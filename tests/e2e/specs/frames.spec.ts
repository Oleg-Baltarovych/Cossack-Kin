// `?frames` (plan UI-06): every `ui-frame` nine-slice at the sizes of debug/frameBoxes.ts on the three phones.
// - Seam guard (functional, permanent): inside every box each device px is a palette colour (no blend = no blur, no soft
//   seam); the piece is painted within 1 device px of where its host lands (`round(edge · dpr)`, frames.ts `frameSnap`);
//   a colour changes only on the image-px grid — except across the run of an axis that repeats, whose tile may sit half
//   an image px off at an odd length (whole device px still, so the palette check covers it).
// - Review shots (@screens @frames, not baselines): reports/screens/<date>/frames/frames-<project>.png plus ×6 zoom
//   crops of each piece's largest box (top-left and bottom-right corner with their joins) → frames-<project>-zoom-<id>.png.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { decodePng, encodePng, type RgbaImage } from '../../../tools/lib/png.ts';
import { FRAME_IDS, FRAME_SPECS, type FrameId } from '../../../src/ui/frames.ts';
import { frameBoxes } from '../../../src/ui/debug/frameBoxes.ts';

const master = JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')) as {
  ramps: Record<string, string[]>;
};
const PALETTE = new Set(Object.values(master.ramps).flatMap((r) => r.map((hex) => Number.parseInt(hex.slice(1), 16))));
/** The page's day sky behind the boxes (FramesPage.module.css). */
const SKY = Number.parseInt((master.ramps['water']?.[5] ?? '#000000').slice(1), 16);
const ZOOM = 6;
/** Image px of each corner crop. */
const CROP = 14;

interface Box {
  readonly id: FrameId;
  readonly box: string;
  /** The host's padding box, device px (unrounded). */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const rgb = (img: RgbaImage, x: number, y: number): number => {
  const o = (y * img.width + x) * 4;
  return ((img.data[o] ?? 0) << 16) | ((img.data[o + 1] ?? 0) << 8) | (img.data[o + 2] ?? 0);
};

function crop(img: RgbaImage, x0: number, y0: number, w: number, h: number, zoom: number): RgbaImage {
  const data = new Uint8Array(w * zoom * h * zoom * 4);
  for (let y = 0; y < h * zoom; y++)
    for (let x = 0; x < w * zoom; x++) {
      const o = ((y0 + Math.floor(y / zoom)) * img.width + x0 + Math.floor(x / zoom)) * 4;
      data.set(img.data.subarray(o, o + 4), (y * w * zoom + x) * 4);
    }
  return { width: w * zoom, height: h * zoom, data };
}

function sideBySide(a: RgbaImage, b: RgbaImage, gap: number): RgbaImage {
  const width = a.width + gap + b.width;
  const height = Math.max(a.height, b.height);
  const data = new Uint8Array(width * height * 4);
  for (const [img, ox] of [
    [a, 0],
    [b, a.width + gap],
  ] as const)
    for (let y = 0; y < img.height; y++)
      data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), (y * width + ox) * 4);
  return { width, height, data };
}

async function openFrames(page: Page): Promise<{ boxes: Box[]; k: number; shot: Buffer }> {
  await page.goto('/?frames');
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 20_000 });
  const k = await page.evaluate(() =>
    Math.round(
      Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px-n')) *
        window.devicePixelRatio,
    ),
  );
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-box]')].map((b) => {
      const r = b.getBoundingClientRect();
      const d = window.devicePixelRatio;
      return {
        id: b.dataset['id'] ?? '',
        box: b.dataset['box'] ?? '',
        x: r.left * d,
        y: r.top * d,
        w: r.width * d,
        h: r.height * d,
      };
    }),
  );
  // The page lists exactly the sizes of frameBoxes, in order.
  expect(boxes.map((b) => b.box)).toEqual(
    FRAME_IDS.flatMap((id) => frameBoxes(id).map(([w, h]) => `${id}-${String(w)}x${String(h)}`)),
  );
  return { boxes: boxes as Box[], k, shot: await page.screenshot({ fullPage: true }) };
}

test.describe('UI-06 ui-frame nine-slices', () => {
  test('every piece at every size: on palette, where its host lands, on the image-px grid', async ({ page }) => {
    const { boxes, k, shot: png } = await openFrames(page);
    const shot = decodePng(png);
    const problems: string[] = [];
    for (const b of boxes) {
      // The pieces painted in the box: the border-only frame lies over a panel (FramesPage).
      const specs = (b.id === 'frame' ? (['panel', 'frame'] as const) : [b.id]).map((id) => FRAME_SPECS[id]);
      // Where the piece is painted, read from the shot: the first non-sky px across a few lines.
      const scan = (along: 'x' | 'y'): number => {
        let best = Number.POSITIVE_INFINITY;
        for (let i = 1; i < 4; i++) {
          const fixed = along === 'x' ? Math.round(b.y + (b.h * i) / 4) : Math.round(b.x + (b.w * i) / 4);
          for (let p = Math.floor(along === 'x' ? b.x : b.y) - k; p < best; p++) {
            if ((along === 'x' ? rgb(shot, p, fixed) : rgb(shot, fixed, p)) !== SKY) {
              best = p;
              break;
            }
          }
        }
        return best;
      };
      const x0 = scan('x');
      const y0 = scan('y');
      if (Math.abs(x0 - Math.round(b.x)) > 1 || Math.abs(y0 - Math.round(b.y)) > 1)
        problems.push(`${b.box}: painted at ${String(x0)},${String(y0)}, host at ${String(b.x)},${String(b.y)}`);
      const w = Math.round(b.w / k) * k;
      const h = Math.round(b.h / k) * k;
      let off = 0;
      let grid = 0;
      let firstEdge = '';
      for (let y = y0; y < y0 + h; y++)
        for (let x = x0; x < x0 + w; x++) {
          if (!PALETTE.has(rgb(shot, x, y))) off += 1;
          const rx = x - x0;
          const ry = y - y0;
          const inRepeatX = specs.some(
            ({ repeat, slice }) => repeat[0] === 'repeat' && rx >= slice[3] * k && rx < w - slice[1] * k,
          );
          const inRepeatY = specs.some(
            ({ repeat, slice }) => repeat[1] === 'repeat' && ry >= slice[0] * k && ry < h - slice[2] * k,
          );
          const edge =
            (rx % k !== 0 && !inRepeatX && rgb(shot, x, y) !== rgb(shot, x - 1, y)) ||
            (ry % k !== 0 && !inRepeatY && rgb(shot, x, y) !== rgb(shot, x, y - 1));
          if (edge && grid++ === 0) firstEdge = `${String(rx)},${String(ry)}`;
        }
      if (off > 0) problems.push(`${b.box}: ${String(off)} px off the palette (blend)`);
      if (grid > 0) problems.push(`${b.box}: ${String(grid)} colour edges inside an image px (first at ${firstEdge})`);
    }
    expect(problems).toEqual([]);
  });

  test('review shots @screens @frames', async ({ page }, testInfo) => {
    const { boxes, k, shot: png } = await openFrames(page);
    const dir = join(screensDir(), 'frames');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `frames-${testInfo.project.name}.png`), png);
    const shot = decodePng(png);
    // ×6 zoom: the largest box of each piece, its top-left and bottom-right corners with their joins.
    for (const id of FRAME_IDS) {
      const b = boxes.filter((x) => x.id === id).at(-1);
      if (!b) continue;
      const cw = Math.min(CROP * k, Math.round(b.w));
      const ch = Math.min(CROP * k, Math.round(b.h));
      const pad = k;
      const tl = crop(shot, Math.round(b.x) - pad, Math.round(b.y) - pad, cw + pad, ch + pad, ZOOM);
      const br = crop(shot, Math.round(b.x + b.w) - cw, Math.round(b.y + b.h) - ch, cw + pad, ch + pad, ZOOM);
      writeFileSync(
        join(dir, `frames-${testInfo.project.name}-zoom-${id}.png`),
        encodePng(sideBySide(tl, br, ZOOM * 2)),
      );
    }
  });
});
