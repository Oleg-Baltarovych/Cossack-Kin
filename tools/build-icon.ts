// The app's icon from its drawing (assets-src/icon/mill.ts): `pnpm icon` writes the Android launcher pictures, the
// notifications' small icon, the web page's icon and the loading screen's mill. They are committed (the Android build reads them from `res/`); tests/unit/tools/app-icon.test.ts
// fails when they no longer match the drawing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { drawIcon, drawMonochrome, ICON_PX, ICON_VISIBLE_PX } from '../assets-src/icon/mill.ts';
import { encodePng, type RgbaImage } from './lib/png.ts';
import { loadSpritePalettes } from './lib/sprites/load.ts';

/** Android's densities: device px per dp. */
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 } as const;
const ADAPTIVE_DP = 108;
const LEGACY_DP = 48;
const STATUS_DP = 24;
/** The part of the picture a notification's icon shows: the mill alone, to the tips of its sails. */
const STATUS_SHOWN_PX = 44;
const WEB_PX = 192;
/** The loading screen's frames (src/ui/loading.css): the sails' quarter turn, after which the mill looks the same. */
export const LOADING_FRAMES = 12;

/** Is (u, v), each −1…1, inside the mask? */
type Mask = (u: number, v: number) => boolean;
const full: Mask = () => true;
const circle: Mask = (u, v) => u * u + v * v <= 1;
const squircle: Mask = (u, v) => Math.abs(u) ** 5 + Math.abs(v) ** 5 <= 1;

/** The middle `shown` px of the picture at `side` px: the mean of 8×8 samples a px, so a px cut by the grid blends. */
export function scaled(from: RgbaImage, shown: number, side: number, mask: Mask): RgbaImage {
  const N = 8;
  const data = new Uint8Array(side * side * 4);
  const margin = (from.width - shown) / 2;
  for (let i = 0; i < side * side; i++) {
    const sum = [0, 0, 0, 0];
    for (let s = 0; s < N * N; s++) {
      const u = ((i % side) + ((s % N) + 0.5) / N) / side;
      const v = (Math.floor(i / side) + (Math.floor(s / N) + 0.5) / N) / side;
      if (!mask(2 * u - 1, 2 * v - 1)) continue;
      const at = (Math.floor(margin + v * shown) * from.width + Math.floor(margin + u * shown)) * 4;
      const a = from.data[at + 3] ?? 0;
      for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (from.data[at + c] ?? 0) * a;
      sum[3] = (sum[3] ?? 0) + a;
    }
    const a = sum[3] ?? 0;
    if (a === 0) continue;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round((sum[c] ?? 0) / a);
    data[i * 4 + 3] = Math.round(a / (N * N));
  }
  return { width: side, height: side, data };
}

/** The shape alone in pure white: Android colours a notification's icon by its alpha. */
const white = (img: RgbaImage): RgbaImage => ({
  ...img,
  data: img.data.map((v, i) => (i % 4 === 3 || (img.data[i - (i % 4) + 3] ?? 0) === 0 ? v : 255)),
});

/** Pictures of one size side by side. */
function strip(frames: readonly RgbaImage[]): RgbaImage {
  const [first] = frames;
  if (!first) throw new Error('a strip of no frames');
  const { width, height } = first;
  const data = new Uint8Array(width * frames.length * height * 4);
  frames.forEach((f, n) => {
    for (let y = 0; y < height; y++)
      data.set(f.data.subarray(y * width * 4, (y + 1) * width * 4), (y * frames.length + n) * width * 4);
  });
  return { width: width * frames.length, height, data };
}

/** Every picture of the icon by its path. */
export function iconFiles(): Map<string, RgbaImage> {
  const { master } = loadSpritePalettes();
  const icon = drawIcon(master);
  const mono = drawMonochrome(master);
  const out = new Map<string, RgbaImage>();
  for (const [name, density] of Object.entries(DENSITIES)) {
    const dir = `android/app/src/main/res/mipmap-${name}`;
    out.set(`${dir}/ic_launcher_foreground.png`, scaled(icon, ICON_PX, ADAPTIVE_DP * density, full));
    out.set(`${dir}/ic_launcher_monochrome.png`, scaled(mono, ICON_PX, ADAPTIVE_DP * density, full));
    const status = `android/app/src/main/res/drawable-${name}/ic_stat_mill.png`;
    out.set(status, white(scaled(mono, STATUS_SHOWN_PX, STATUS_DP * density, full)));
    // Android 7 (API 24–25) has no adaptive icons: the picture comes with its shape.
    out.set(`${dir}/ic_launcher.png`, scaled(icon, ICON_VISIBLE_PX, LEGACY_DP * density, squircle));
    out.set(`${dir}/ic_launcher_round.png`, scaled(icon, ICON_VISIBLE_PX, LEGACY_DP * density, circle));
  }
  out.set('public/icon.png', scaled(icon, ICON_VISIBLE_PX, WEB_PX, squircle));
  const spun = Array.from({ length: LOADING_FRAMES }, (_, n) => drawIcon(master, (n * Math.PI) / 2 / LOADING_FRAMES));
  out.set('public/loading.png', strip(spun.map((f) => scaled(f, ICON_VISIBLE_PX, ICON_VISIBLE_PX, full))));
  return out;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = iconFiles();
  for (const [path, image] of files) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, encodePng(image));
  }
  console.log(`icon: ${String(files.size)} file(s)`);
}
