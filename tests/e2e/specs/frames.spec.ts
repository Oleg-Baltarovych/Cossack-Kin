// `?frames` (plan UI-06): every `ui-frame` nine-slice at the sizes of debug/frameBoxes.ts on the three phones.
// - Seam guard (functional, permanent): inside every box each device px is a palette colour (no blend = no blur, no soft
//   seam); the piece is painted within 1 device px of where its host lands (`round(edge · dpr)`, frames.ts `frameSnap`);
//   a colour changes only on the image-px grid — except across the run of an axis that repeats, whose tile may sit half
//   an image px off at an odd length (whole device px still, so the palette check covers it).
// - Review shots (@screens @frames, not baselines): reports/screens/<date>/frames/frames-<project>.png plus ×6 zoom
//   crops of each piece's largest box (top-left and bottom-right corner with their joins) → frames-<project>-zoom-<id>.png.
// - The рушник in the game (UI-17): every strip on screen (HUD + its fringe, a window's title, the section rules) is
//   painted on whole device px, each image px one flat palette block — the HUD's fringe on the strip's own grid, its
//   ends flush with the strip's.
// - The documents' `parchment` (M6-19): the corners show the wood under them, never the host's own paper; no word in them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { decodePng, encodePng, type RgbaImage } from '../../../tools/lib/png.ts';
import { FRAME_IDS, FRAME_SPECS, type FrameId } from '../../../src/ui/frames.ts';
import { frameBoxes } from '../../../src/ui/debug/frameBoxes.ts';
import { openMorePage } from '../helpers/more.ts';
import { gotoReady } from '../helpers/world.ts';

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

/** A painted рушник strip on screen, device px: its FrameArt layer and, under the HUD's, the fringe row. */
interface Strip {
  readonly place: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fringe: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null;
}

/** Every visible strip's layer and fringe rects (device px, unrounded) and the image-px size in device px. */
async function strips(page: Page): Promise<{ k: number; list: Strip[] }> {
  return page.evaluate(() => {
    const d = window.devicePixelRatio;
    const k = Math.round(Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px-n')) * d);
    const dev = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.left * d, y: r.top * d, w: r.width * d, h: r.height * d };
    };
    const list = [...document.querySelectorAll<HTMLElement>('[data-rushnyk]')]
      // Wholly on screen and not under a window's backdrop (an inert layer is dimmed).
      .filter((s) => {
        const r = s.getBoundingClientRect();
        const fits = r.top >= 0 && r.bottom + 4 * k <= innerHeight && r.left >= 0 && r.right <= innerWidth;
        return fits && s.checkVisibility() && s.closest('[inert]') === null;
      })
      .map((s) => {
        const layer = s.querySelector('[data-frame="rushnyk"]');
        const fringe = s.querySelector('[data-fringe]');
        return {
          place: s.dataset['rushnyk'] ?? '',
          ...(layer ? dev(layer) : { x: 0, y: 0, w: 0, h: 0 }),
          fringe: fringe ? dev(fringe) : null,
        };
      });
    return { k, list };
  });
}

/** Device px of one strip's image-px blocks that are off the palette or not one flat colour, painted from `x0`,`y0`. */
function blockFaults(shot: RgbaImage, k: number, s: Strip, x0: number, y0: number): { off: number; split: number } {
  const cols = Math.round(s.w / k);
  const h = Math.round(s.h / k);
  /** Image-px rows: the strip, then (HUD) the fringe's two opaque rows and its bottom row's crimson threads (odd px). */
  const rows: { y: number; odd: boolean }[] = [];
  for (let r = 0; r < h; r++) rows.push({ y: y0 + r * k, odd: false });
  if (s.fringe) rows.push({ y: y0 + h * k, odd: false }, { y: y0 + (h + 1) * k, odd: true });
  let off = 0;
  let split = 0;
  for (const { y, odd } of rows)
    for (let c = odd ? 1 : 0; c < cols; c += odd ? 2 : 1) {
      const first = rgb(shot, x0 + c * k, y);
      for (let dy = 0; dy < k; dy++)
        for (let dx = 0; dx < k; dx++) {
          const v = rgb(shot, x0 + c * k + dx, y + dy);
          if (!PALETTE.has(v)) off += 1;
          if (v !== first) split += 1;
        }
    }
  return { off, split };
}

/**
 * Problems of one strip in the shot. Where Chromium paints a FrameArt layer is read from the pixels, as the piece check
 * above does (its rect is the unrounded layout box; Chromium starts a layer on a whole css px): the origin within one
 * image px of the layer's rect whose image-px blocks are flat. A strip (or a fringe beside it) off the grid, blended, or a fringe on another phase than its strip
 * has no such origin.
 */
function stripProblems(shot: RgbaImage, k: number, s: Strip): string[] {
  const name = `${s.place}@${String(Math.round(s.x))},${String(Math.round(s.y))}`;
  let best = { off: Number.POSITIVE_INFINITY, split: Number.POSITIVE_INFINITY, at: '' };
  for (let dy = -k; dy <= k; dy++)
    for (let dx = -k; dx <= k; dx++) {
      const f = blockFaults(shot, k, s, Math.round(s.x) + dx, Math.round(s.y) + dy);
      if (f.off + f.split < best.off + best.split) best = { ...f, at: `${String(dx)},${String(dy)}` };
    }
  const out: string[] = [];
  if (s.fringe && (Math.abs(s.fringe.x - s.x) > 0.5 || Math.abs(s.fringe.w - s.w) > 0.5))
    out.push(`${name}: fringe ${String(s.fringe.x)}+${String(s.fringe.w)} ≠ strip ${String(s.x)}+${String(s.w)}`);
  if (best.off > 0) out.push(`${name}: ${String(best.off)} px off the palette (blend), best origin ${best.at}`);
  if (best.split > 0) out.push(`${name}: ${String(best.split)} px differ inside an image px, best origin ${best.at}`);
  return out;
}

test.describe('UI-17 the рушник in the game', () => {
  test.use({ timezoneId: 'Europe/Kyiv' });

  test('HUD strip + fringe, title and section strips: on the device grid, one flat colour per image px', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
    await gotoReady(page, '/?time=13:00&freeze&still&seed=1&state=mid&ui=1');
    const problems: string[] = [];
    const check = async (where: string, want: readonly string[]) => {
      const { k, list: all } = await strips(page);
      const list = all.filter((s) => want.includes(s.place));
      expect(
        list.map((s) => s.place),
        where,
      ).toEqual(expect.arrayContaining([...want]));
      if (want.includes('hud'))
        expect(list.find((s) => s.place === 'hud')?.fringe, `${where}: the HUD strip has its fringe`).toBeTruthy();
      const shot = decodePng(await page.screenshot());
      for (const s of list) problems.push(...stripProblems(shot, k, s).map((p) => `${where}: ${p}`));
    };
    // The HUD's strip and its fringe over the world (a full sheet stands right under the HUD and covers the fringe).
    await expect(page.locator('section[data-state]')).not.toHaveAttribute('data-state', 'full');
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await check('world', ['hud']);
    // The settings page's section stamp: on its first heading only (owner decision 2026-12-04, UI-19).
    await openMorePage(page, 'Ще', 'Налаштування');
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await check('settings', ['section']);
    await expect(page.locator('[data-rushnyk="section"]'), 'one section stamp on the page').toHaveCount(1);
    // A window's title strip (the HUD's power chip opens its sources).
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Січ' }).click();
    await page
      .getByRole('tabpanel')
      .getByRole('button', { name: /^Сила війська .* — джерела$/ })
      .click();
    await expect(page.getByRole('dialog', { name: /джерела$/ })).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await check('window', ['title']);
    expect(problems).toEqual([]);
  });
});

test.describe('M6-19 documents on parchment', () => {
  const PIECE = 'public/atlases/ui-frame-parchment.png';
  const PAPER = Number.parseInt((master.ramps['thatch']?.[6] ?? '').slice(1), 16);
  const RIM = Number.parseInt((master.ramps['thatch']?.[4] ?? '').slice(1), 16);

  /** The page's parchment sheet: its host's box (device px) and the words that reach into its worn corners. */
  const sheet = (page: Page, corner: number) =>
    page.locator('[data-frame="parchment"]').evaluate((layer, size) => {
      const host = layer.parentElement;
      if (!host) throw new Error('no host');
      const d = devicePixelRatio;
      const px = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px-n'));
      const r = host.getBoundingClientRect();
      const c = size * px;
      const words: string[] = [];
      const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const t of range.getClientRects()) {
          const x = t.left < r.left + c - 0.5 || t.right > r.right - c + 0.5;
          const y = t.top < r.top + c - 0.5 || t.bottom > r.bottom - c + 0.5;
          if (t.width > 0 && x && y) words.push(n.textContent ?? '');
        }
      }
      return { k: Math.round(px * d), x: r.left * d, y: r.top * d, w: r.width * d, h: r.height * d, words };
    }, corner);

  for (const text of ['normal', 'large'] as const)
    test(`the corners are worn through to the wood, no word in them, no blended row (${text})`, async ({ page }) => {
      const piece = decodePng(readFileSync(PIECE));
      const { slice, w: pw, h: ph } = FRAME_SPECS.parchment;
      const size = slice[0];
      const problems: string[] = [];
      const check = async (where: string): Promise<void> => {
        await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running'));
        const s = await sheet(page, size);
        if (s.words.length > 0) problems.push(`${where}: in a corner: ${s.words.join(' | ')}`);
        const shot = decodePng(await page.screenshot());
        // Where the piece is painted: its second px in (thatch 4) along the middle of the left and of the top edge.
        const from = (along: 'x' | 'y'): number => {
          const [start, mid] = along === 'x' ? [s.x, Math.round(s.y + s.h / 2)] : [s.y, Math.round(s.x + s.w / 2)];
          for (let p = Math.floor(start) - s.k; p < start + 3 * s.k; p++)
            if ((along === 'x' ? rgb(shot, p, mid) : rgb(shot, mid, p)) === RIM) return p - s.k;
          throw new Error(`${where}: no parchment edge along ${along}`);
        };
        const [x0, y0] = [from('x'), from('y')];
        const cols = Math.round(s.w / s.k);
        const rows = Math.round(s.h / s.k);
        let bare = 0;
        for (const bottom of [false, true])
          for (const right of [false, true])
            for (let v = 0; v < size; v++)
              for (let u = 0; u < size; u++) {
                const [cx, cy] = [right ? cols - 1 - u : u, bottom ? rows - 1 - v : v];
                const alpha = piece.data[((bottom ? ph - 1 - v : v) * pw + (right ? pw - 1 - u : u)) * 4 + 3];
                const [dx, dy] = [x0 + cx * s.k, y0 + cy * s.k];
                if (dy + s.k > shot.height) continue;
                for (let i = 0; i < s.k * s.k; i++) {
                  const c = rgb(shot, dx + (i % s.k), dy + Math.floor(i / s.k));
                  if (alpha === 0 && c === PAPER)
                    problems.push(`${where}: paper outside the rim at ${String(cx)},${String(cy)}`);
                  if (alpha !== 0 && !PALETTE.has(c)) problems.push(`${where}: a blend at ${String(cx)},${String(cy)}`);
                }
                if (alpha === 0) bare += 1;
              }
        expect(bare, 'the piece is worn').toBeGreaterThan(0);
      };
      const open = async (query: string): Promise<void> => {
        await gotoReady(page, `/?time=13:00&freeze&still&ui=1&${query}`);
        if (text === 'large')
          await page.evaluate(() => {
            window.__CK_GAME__?.prefs.set({ text: 'large' });
          });
      };
      await open('seed=1&state=away');
      await check('return');
      await open('seed=1&state=fresh');
      await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'tap' }));
      await expect(page.getByRole('dialog', { name: 'Берег Дніпра' })).toBeVisible();
      await check('story');
      await open('seed=45&state=news');
      await page.getByRole('tab', { name: 'Ще' }).click();
      await page.getByRole('button', { name: /^Вісті дня/u }).click();
      await expect(page.locator('[data-news-window]')).toBeVisible();
      await check('news');
      await open('seed=1&state=mid');
      await openMorePage(page, 'Ще', 'Про гру');
      await check('about');
      expect(problems).toEqual([]);
    });
});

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
