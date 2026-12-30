// The app's icon (assets-src/icon/mill.ts, tools/build-icon.ts): the committed pictures are the drawing's, the mill fits
// what every launcher mask shows, and the Android resources name them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../../../capacitor.config.ts';
import { drawIcon, drawMonochrome, ICON_PX } from '../../../assets-src/icon/mill.ts';
import { iconFiles } from '../../../tools/build-icon.ts';
import { decodePng, type RgbaImage } from '../../../tools/lib/png.ts';
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const RES = 'android/app/src/main/res';
/** The circle every launcher mask keeps: 66 of the 108 dp. */
const SAFE_R = ((66 / 108) * ICON_PX) / 2;
const alpha = (img: RgbaImage, x: number, y: number): number => img.data[(y * img.width + x) * 4 + 3] ?? 0;

describe('the app icon', () => {
  it('the committed files are the drawing (run `pnpm icon` after changing it)', () => {
    for (const [path, image] of iconFiles()) {
      const file = decodePng(readFileSync(path));
      expect([file.width, file.height], path).toEqual([image.width, image.height]);
      expect(Buffer.compare(file.data, image.data), path).toBe(0);
    }
  });

  it('is opaque to its edges, and the mill stands inside the circle every mask keeps', () => {
    const { master } = loadSpritePalettes();
    const icon = drawIcon(master);
    const mono = drawMonochrome(master);
    let drawn = 0;
    for (let y = 0; y < ICON_PX; y++)
      for (let x = 0; x < ICON_PX; x++) {
        expect(alpha(icon, x, y)).toBe(255);
        if (alpha(mono, x, y) === 0) continue;
        drawn += 1;
        const r = Math.hypot(x + 0.5 - ICON_PX / 2, y + 0.5 - ICON_PX / 2);
        expect(r, `mill px ${String(x)},${String(y)}`).toBeLessThanOrEqual(SAFE_R + 1);
      }
    expect(drawn).toBeGreaterThan(300);
  });

  it('a notification shows the mill as a white shape that fills its 24 dp (M9-02)', () => {
    const icon = iconFiles().get(`${RES}/drawable-xxhdpi/ic_stat_mill.png`);
    if (!icon) throw new Error('no small icon');
    expect([icon.width, icon.height]).toEqual([72, 72]);
    const xs: number[] = [];
    const ys: number[] = [];
    const colours = new Set<string>();
    for (let i = 0; i < 72 * 72; i++) {
      if (icon.data[i * 4 + 3] === 0) continue;
      xs.push(i % 72);
      ys.push(Math.floor(i / 72));
      colours.add(icon.data.subarray(i * 4, i * 4 + 3).join());
    }
    // Android reads the alpha alone: a coloured picture would be a full square in the status bar.
    expect([...colours]).toEqual(['255,255,255']);
    expect(xs.length / (72 * 72)).toBeLessThan(0.6);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(56);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(56);
    // The plugin finds it by this name; a name it cannot find is the system's «i».
    expect(config.plugins?.LocalNotifications?.smallIcon).toBe('ic_stat_mill');
  });

  it('the adaptive icons and the start screen use it', () => {
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      const xml = readFileSync(`${RES}/mipmap-anydpi-v26/${name}.xml`, 'utf8');
      for (const layer of ['background', 'foreground', 'monochrome']) expect(xml).toContain(`<${layer} `);
    }
    const styles = readFileSync(`${RES}/values/styles.xml`, 'utf8');
    expect(styles).toContain('@mipmap/ic_launcher_foreground');
  });
});
