// Every DOM icon sheet samples whole device px (UI-09 review): a DOM icon is a CSS background scaled ×N by a transform,
// and at dpr 3 a sheet of some heights split a glyph row (113×56 `nav`: one row 2 device px tall, the next 4). This
// guard puts frames of each sheet (`ui`, `loot`, `culture`, `nav`, `shop`, `holiday`: first, middle, last) into the HUD's snapped ducat
// box one by one and checks that every icon px is a solid block, at dpr 3 and 3.5. `map` is drawn by its own scale
// (`--mpx`) and has its own pixel checks (raid-map.spec).
import { expect, test } from '../helpers/test.ts';
import { decodePng } from '../../../tools/lib/png.ts';
import { bestSplit, crop } from '../helpers/iconBlocks.ts';
import { gotoReady } from '../helpers/world.ts';

const SHEETS = ['ui', 'loot', 'culture', 'nav', 'shop', 'holiday'] as const;

interface SheetJson {
  readonly frames: Readonly<Record<string, { readonly frame: { x: number; y: number; w: number; h: number } }>>;
}

test.describe('UI-09 DOM icon sheets', () => {
  test('a frame from the start, middle and end of every DOM sheet draws whole device-px blocks', async ({ page }) => {
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=mid&ui=1');
    const sprite = page.locator('header [data-icon="ducat"] > span');
    await expect.poll(() => sprite.evaluate((e) => (e as HTMLElement).style.backgroundImage)).toContain('ui.png');
    // The frames' grain would cross the block grid: a flat fill under the icon.
    await page.evaluate(() => {
      for (const e of document.querySelectorAll<HTMLElement>('header [data-frame]')) e.style.visibility = 'hidden';
    });
    const base = await sprite.evaluate((e) => {
      const url = /url\("(.+)"\)/.exec((e as HTMLElement).style.backgroundImage)?.[1] ?? '';
      return new URL(url.replace(/ui\.png.*$/, ''), document.baseURI).href;
    });
    const dpr = await page.evaluate(() => devicePixelRatio);
    const scale = Math.round(
      await page.evaluate(
        () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) * devicePixelRatio,
      ),
    );
    const failures: string[] = [];
    for (const sheet of SHEETS) {
      const json = (await (await page.request.get(`${base}${sheet}.json`)).json()) as SheetJson;
      const names = Object.keys(json.frames).sort();
      expect(names.length, sheet).toBeGreaterThan(0);
      const picks = [...new Set([names[0], names[Math.floor(names.length / 2)], names[names.length - 1]])];
      for (const name of picks) {
        if (name === undefined) continue;
        const f = json.frames[name]?.frame;
        if (!f) continue;
        await sprite.evaluate(
          async (e, { url, x, y }) => {
            const img = new Image();
            img.src = url;
            await img.decode();
            const el = e as HTMLElement;
            el.style.backgroundImage = `url("${url}")`;
            el.style.backgroundPosition = `${String(-x)}px ${String(-y)}px`;
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          },
          { url: `${base}${sheet}.png`, x: f.x, y: f.y },
        );
        // One shot of the HUD from its whole-px origin, cut to the icon (a clip at a fractional box shifts the grid).
        const hud = await page.locator('header').boundingBox();
        const box = await page.locator('header [data-icon="ducat"]').boundingBox();
        if (!hud || !box) throw new Error('no HUD or ducat box');
        const shot = decodePng(await page.screenshot({ clip: hud, scale: 'device' }));
        const img = crop(shot, (box.x - hud.x) * dpr, (box.y - hud.y) * dpr, box.width * dpr, box.height * dpr);
        const bad = bestSplit(img, scale);
        if (bad !== 0) failures.push(`${sheet} ${name}: ${String(bad)} split px`);
      }
    }
    expect(failures).toEqual([]);
  });
});
