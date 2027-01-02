// The store listing's pictures (docs/release/listing.md): `pnpm store` shoots them from the game itself (the test build,
// fixed presets) and writes `reports/store/`: the icon, the feature graphic and the phone screenshots, uk and en. Google
// Play asks for a 512 px icon, a 1024×500 graphic and 9:16 screenshots of at least 1080×1920 without alpha.
// `--build` makes `dist-test/` anew first; `--only <name,…>` shoots a part.
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from '@playwright/test';
import { preview } from 'vite';
import { drawIcon, ICON_VISIBLE_PX } from '../assets-src/icon/mill.ts';
import { scaled } from './build-icon.ts';
import { encodePng } from './lib/png.ts';
import { loadSpritePalettes } from './lib/sprites/load.ts';

const OUT = 'reports/store';
const PORT = 4320;
const ICON_SIDE = 512;
/** Css px; × `SCALE` = 1296×2304. The caption's band is an eighth of it (Play: a fifth at most). */
const SHOT = { w: 432, h: 768, band: 96 } as const;
const BANNER = { w: 1024, h: 500 } as const;
/** The banner is cut from a taller view, so that its name stands in the sky: its height and the first row shown. */
const BANNER_VIEW = { h: 900, top: 60 } as const;
/** What a window draws after it opens (the raid map, a portrait) has come by then. */
const DRAWN_MS = 1500;
const SCALE = 3;

const LANGS = ['uk', 'en'] as const;
type Lang = (typeof LANGS)[number];
type Words = Readonly<Record<Lang, string>>;

interface Shot {
  readonly name: string;
  readonly caption: Words;
  /** The game's own URL parameters (`ui/debug/gameDebug.ts`, `render/debug/params.ts`). */
  readonly query: string;
  /** What to press before the picture: the accessible names. */
  readonly open?: (page: Page, lang: Lang) => Promise<void>;
}

const tab = (name: Words) => async (page: Page, lang: Lang) => {
  await page.getByRole('tab', { name: name[lang] }).click();
};
const SICH: Words = { uk: 'Січ', en: 'Sich' };

const SHOTS: readonly Shot[] = [
  {
    name: '1-evening',
    caption: { uk: 'Оживи козацьке село над Дніпром', en: 'Bring a Cossack village back to life' },
    query: 'state=showcase&cam=40&time=19:30&ui=0',
  },
  {
    name: '2-farm',
    caption: { uk: 'Хутір росте, навіть коли тебе нема', en: 'The farm grows even while you are away' },
    query: 'state=showcase&zone=suburb&time=13:00&ui=1',
  },
  {
    name: '3-sich-night',
    caption: { uk: 'Ночі біля січового вогнища', en: 'Nights by the fire of the Sich' },
    query: 'state=showcase&zone=sich&time=23:00&ui=0',
  },
  {
    name: '4-raids',
    caption: { uk: 'Виряджай загони в похід', en: 'Send your squads on raids' },
    query: 'state=showcase&time=13:00&ui=1',
    open: async (page, lang) => {
      await tab(SICH)(page, lang);
      await page
        .getByRole('button', { name: lang === 'uk' ? 'Обрати похід' : 'Choose a raid' })
        .first()
        .click();
    },
  },
  {
    name: '5-heroes',
    caption: { uk: 'Герої Січі, музика і звичаї', en: 'Heroes of the Sich, music and customs' },
    query: 'state=culture&zone=sich&time=13:00&ui=1',
    open: tab({ uk: 'Культура', en: 'Culture' }),
  },
  {
    name: '6-wetland',
    caption: { uk: 'Веди свій рід у нові краї', en: 'Lead your kin to new lands' },
    query: 'state=tiers&tier=4&land=velykyi-luh&cam=60&time=09:00&ui=0',
  },
  {
    name: '7-winter',
    caption: { uk: 'Пори року, погода, день і ніч', en: 'Seasons, weather, day and night' },
    query: 'state=showcase&cam=40&time=13:00&season=winter&ui=0',
  },
  {
    name: '8-return',
    caption: { uk: 'Повертайся до повної скрині', en: 'Come back to a full chest' },
    query: 'state=away&time=19:30&ui=1',
  },
];

const font = (file: string): string =>
  `url(data:font/woff2;base64,${readFileSync(`src/ui/fonts/${file}`).toString('base64')})`;
const FONTS = `@font-face{font-family:R;src:${font('Rubik-cyrillic.woff2')};font-weight:400 800;unicode-range:U+0301,U+0400-045F,U+0490-0491,U+2116}
@font-face{font-family:R;src:${font('Rubik-latin.woff2')};font-weight:400 800;unicode-range:U+0000-00FF,U+02BB-02BC,U+2000-206F}`;

/** Opens the game and hands its picture over (PNG). */
async function shootGame(
  browser: Browser,
  size: { w: number; h: number },
  scale: number,
  shot: Shot,
  lang: Lang,
): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: scale });
  const page = await context.newPage();
  await page.goto(`http://localhost:${String(PORT)}/?seed=1&freeze=1.3&still&noswatch&lang=${lang}&${shot.query}`);
  await page.locator('body[data-ready="1"]').waitFor();
  await page.locator('#loading').waitFor({ state: 'detached' });
  await shot.open?.(page, lang);
  await page.waitForTimeout(DRAWN_MS);
  const png = await page.screenshot();
  await context.close();
  return png;
}

/** Lays `html` out at `size` and hands the picture over. */
async function shootHtml(
  browser: Browser,
  size: { w: number; h: number },
  scale: number,
  html: string,
): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: scale });
  const page = await context.newPage();
  await page.setContent(
    `<style>${FONTS}*{margin:0;box-sizing:border-box}body{font-family:R}img{display:block;image-rendering:pixelated}</style>${html}`,
  );
  await page.evaluate('document.fonts.ready.then(() => true)');
  const png = await page.screenshot();
  await context.close();
  return png;
}

const dataUrl = (png: Buffer): string => `data:image/png;base64,${png.toString('base64')}`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1]?.split(',') : undefined;
  const wanted = (name: string): boolean => only === undefined || only.some((o) => name.startsWith(o));
  if (args.includes('--build')) execSync('pnpm exec vite build --mode test --outDir dist-test', { stdio: 'inherit' });
  for (const lang of LANGS) mkdirSync(`${OUT}/${lang}`, { recursive: true });

  if (wanted('icon')) {
    const icon = scaled(drawIcon(loadSpritePalettes().master), ICON_VISIBLE_PX, ICON_SIDE, () => true);
    writeFileSync(`${OUT}/icon.png`, encodePng(icon));
  }
  const server = await preview({
    mode: 'test',
    build: { outDir: 'dist-test' },
    preview: { port: PORT, strictPort: true },
  });
  const browser = await chromium.launch();
  try {
    if (wanted('feature')) {
      const world = await shootGame(
        browser,
        { w: BANNER.w, h: BANNER_VIEW.h },
        1,
        { name: 'feature', caption: { uk: '', en: '' }, query: 'state=showcase&cam=20&time=19:30&ui=0' },
        'uk',
      );
      const html = `<img src="${dataUrl(world)}" width="${String(BANNER.w)}" style="margin-top:-${String(BANNER_VIEW.top)}px">
<h1 style="position:absolute;left:0;right:0;top:80px;text-align:center;font-size:104px;font-weight:800;line-height:1;color:#fffaf0;text-shadow:0 6px 0 #21162a,0 0 2px #21162a">Cossack Kin</h1>`;
      writeFileSync(`${OUT}/feature.png`, await shootHtml(browser, BANNER, 1, html));
    }
    for (const shot of SHOTS.filter((s) => wanted(s.name)))
      await Promise.all(
        LANGS.map(async (lang) => {
          const game = await shootGame(browser, { w: SHOT.w, h: SHOT.h - SHOT.band }, SCALE, shot, lang);
          const html = `<div style="height:${String(SHOT.band)}px;display:flex;align-items:center;justify-content:center;padding:0 20px;background:#21162a;border-bottom:3px solid #b21f3d;color:#fffaf0;font-size:25px;font-weight:700;line-height:1.15;text-align:center;text-wrap:balance">${shot.caption[lang]}</div><img src="${dataUrl(game)}" width="${String(SHOT.w)}">`;
          writeFileSync(`${OUT}/${lang}/${shot.name}.png`, await shootHtml(browser, SHOT, SCALE, html));
          console.log(`${OUT}/${lang}/${shot.name}.png`);
        }),
      );
  } finally {
    await browser.close();
    await server.close();
  }
}

await main();
