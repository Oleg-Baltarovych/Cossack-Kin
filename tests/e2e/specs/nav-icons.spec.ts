// TEMPORARY review shots for UI-07 (`nav` icons, plan M4.5): delete once art-director ✅ — UI-08 puts the icons in the
// real tab bar and its own shots replace these (.claude/rules/testing.md: review-only shots live in a temporary spec).
// On the `?frames` page (dev/test only: the app's scale vars and font, no game) it draws a mock tab bar at natural size —
// icon over label, «Хутір» selected (wood 0, crimson frame), the rest unselected (wood 1), once at full strength and
// once dimmed (`-dim` frames, meta-coloured labels) — plus the gear, «Назад» and «Про гру» beside a label on the HUD's wood 0. Every icon box sits on a whole
// device px, like `Icon`'s snap. Output: reports/screens/<date>/nav/nav-<project>.png and a ×3 crop of the bars.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { decodePng, encodePng, type RgbaImage } from '../../../tools/lib/png.ts';
import { NAV_ICONS as NAV_ICON_IDS } from '../../../assets-src/gen/nav/icon/index.ts';

const master = JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')) as {
  ramps: Record<string, string[]>;
};
const PALETTE = new Set(Object.values(master.ramps).flatMap((r) => r.map((hex) => Number.parseInt(hex.slice(1), 16))));

const TABS = [
  ['tab-farm', 'Хутір'],
  ['tab-sich', 'Січ'],
  ['tab-culture', 'Культура'],
  ['tab-kray', 'Край'],
  ['tab-more', 'Ще'],
] as const;
const OTHERS = [
  ['gear', 'Налаштування'],
  ['back', 'Назад'],
  ['about', 'Про гру'],
] as const;
/** The dimmed row's label colour (the icon itself is its `-dim` frame, never CSS opacity — art-director UI-07). */
const DIM_LABEL = 'var(--ui-meta)';

function zoom(img: RgbaImage, y0: number, h: number, z: number): RgbaImage {
  const w = img.width;
  const data = new Uint8Array(w * z * h * z * 4);
  for (let y = 0; y < h * z; y++)
    for (let x = 0; x < w * z; x++) {
      const o = ((y0 + Math.floor(y / z)) * w + Math.floor(x / z)) * 4;
      data.set(img.data.subarray(o, o + 4), (y * w * z + x) * 4);
    }
  return { width: w * z, height: h * z, data };
}

test('UI-07 nav icons at natural size @screens @nav', async ({ page }, testInfo) => {
  await page.goto('/?frames');
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 20_000 });
  const json = (await (await page.request.get('/atlases/nav.json')).json()) as {
    frames: Record<string, { frame: { x: number; y: number } }>;
  };
  const at = Object.fromEntries(
    NAV_ICON_IDS.map((id) => {
      const f = json.frames[`nav-icon.${id}/idle/00`]?.frame;
      if (!f) throw new Error(`nav.json: no ${id}`);
      return [id, f];
    }),
  );
  const barsH = await page.evaluate(
    ({ tabs, others, at, dimLabel }) => {
      const icon = (id: string): HTMLElement => {
        const box = document.createElement('span');
        box.dataset['navIcon'] = id;
        Object.assign(box.style, {
          display: 'block',
          width: 'calc(16 * var(--px))',
          height: 'calc(16 * var(--px))',
          margin: '0 auto',
        });
        const f = at[id] ?? { x: 0, y: 0 };
        const sprite = document.createElement('span');
        Object.assign(sprite.style, {
          display: 'block',
          position: 'relative',
          left: 'calc(-1 * var(--px))',
          top: 'calc(-1 * var(--px))',
          width: '18px',
          height: '18px',
          backgroundImage: 'url("/atlases/nav.png")',
          backgroundPosition: `${String(-f.x)}px ${String(-f.y)}px`,
          backgroundRepeat: 'no-repeat',
          imageRendering: 'pixelated',
          transform: 'scale(var(--px-n, 1))',
          transformOrigin: '0 0',
        });
        box.append(sprite);
        return box;
      };
      const label = (text: string): HTMLElement => {
        const s = document.createElement('span');
        s.textContent = text;
        Object.assign(s.style, { display: 'block', marginTop: 'calc(2 * var(--px))', whiteSpace: 'nowrap' });
        return s;
      };
      const bar = (dimmed: boolean): HTMLElement => {
        const b = document.createElement('div');
        Object.assign(b.style, { display: 'flex', background: 'var(--ui-panel)', marginBottom: 'calc(6 * var(--px))' });
        tabs.forEach(([id, text], n) => {
          const tab = document.createElement('div');
          const on = n === 0;
          Object.assign(tab.style, {
            flex: '1 1 auto',
            textAlign: 'center',
            padding: 'calc(3 * var(--px)) calc(2 * var(--px))',
            background: on ? 'var(--ui-frame)' : 'var(--ui-panel)',
            color: on ? 'var(--ui-title)' : 'var(--ui-desc)',
            boxShadow: on
              ? 'inset 0 calc(2 * var(--px)) 0 var(--ui-select), inset calc(2 * var(--px)) 0 0 var(--ui-select), inset calc(-2 * var(--px)) 0 0 var(--ui-select)'
              : 'var(--ui-raised)',
          });
          const l = label(text);
          if (!on && dimmed) l.style.color = dimLabel;
          tab.append(icon(!on && dimmed ? `${id}-dim` : id), l);
          b.append(tab);
        });
        return b;
      };
      const root = document.createElement('div');
      Object.assign(root.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        right: '0',
        zIndex: '10',
        background: 'var(--c-water-5)',
        fontSize: 'var(--font-s)',
        // The game's pixel font and word spacing (the page's headings carry them).
        fontFamily: getComputedStyle(document.querySelector('h2') ?? document.body).fontFamily,
        wordSpacing: '-0.5em',
        lineHeight: 'normal',
        padding: 'calc(4 * var(--px)) 0',
      });
      root.append(bar(false), bar(true));
      const hud = document.createElement('div');
      Object.assign(hud.style, {
        display: 'flex',
        flexDirection: 'column',
        gap: 'calc(4 * var(--px))',
        background: 'var(--ui-frame)',
        color: 'var(--ui-name)',
        padding: 'calc(4 * var(--px))',
      });
      for (const [id, text] of others) {
        const row = document.createElement('div');
        Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: 'calc(3 * var(--px))' });
        const ic = icon(id);
        ic.style.margin = '0';
        row.append(ic, document.createTextNode(text));
        hud.append(row);
      }
      root.append(hud);
      document.body.append(root);
      // Each icon box on a whole device px (Icon's useDeviceSnap does the same in the app).
      const d = window.devicePixelRatio;
      for (const el of document.querySelectorAll<HTMLElement>('[data-nav-icon]')) {
        const r = el.getBoundingClientRect();
        el.style.transform = `translate(${String(Math.round(r.left * d) / d - r.left)}px, ${String(Math.round(r.top * d) / d - r.top)}px)`;
      }
      return root.getBoundingClientRect().height;
    },
    { tabs: TABS, others: OTHERS, at, dimLabel: DIM_LABEL },
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  const dir = join(screensDir(), 'nav');
  mkdirSync(dir, { recursive: true });
  const png = await page.screenshot();
  writeFileSync(join(dir, `nav-${testInfo.project.name}.png`), png);
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  const shot = decodePng(png);
  const h = Math.min(shot.height, Math.ceil(barsH * dpr));
  writeFileSync(join(dir, `nav-${testInfo.project.name}-x3.png`), encodePng(zoom(shot, 0, h, 3)));
  // Crisp: every icon box starts on a whole device px and holds palette colours only (no blend at 3.5).
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-nav-icon]')].map((el) => {
      const r = el.getBoundingClientRect();
      const d = window.devicePixelRatio;
      return { id: el.dataset['navIcon'] ?? '', x: r.left * d, y: r.top * d, w: r.width * d, h: r.height * d };
    }),
  );
  const problems: string[] = [];
  for (const b of boxes) {
    if (Math.abs(b.x - Math.round(b.x)) > 0.01 || Math.abs(b.y - Math.round(b.y)) > 0.01)
      problems.push(`${b.id}: box at ${String(b.x)},${String(b.y)} device px`);
    let off = 0;
    for (let y = Math.round(b.y); y < Math.round(b.y + b.h); y++)
      for (let x = Math.round(b.x); x < Math.round(b.x + b.w); x++) {
        const o = (y * shot.width + x) * 4;
        const c = ((shot.data[o] ?? 0) << 16) | ((shot.data[o + 1] ?? 0) << 8) | (shot.data[o + 2] ?? 0);
        if (!PALETTE.has(c)) off += 1;
      }
    if (off > 0) problems.push(`${b.id}: ${String(off)} px off the palette`);
  }
  expect(problems).toEqual([]);
});
