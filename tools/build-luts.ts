// `pnpm luts` (plan ART-04): writes the 6 time-of-day grading LUTs (assets-src/luts/gen.ts) as 256×16 PNG
// strips to public/luts/<HHMM>.png, the rain set (M2-29 A4) to public/luts/<HHMM>-rain.png, winter's golden hour
// (M6-14) to public/luts/1930-winter.png and the «under fire» LUT (M4-15a) to public/luts/fire.png. Generated and git-ignored like public/atlases/; stale files are removed.
// Prints SHA-256 per file (two runs must print the same hashes).
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAllLuts, LUT_HEIGHT, LUT_WIDTH, paletteColors } from '../assets-src/luts/gen.ts';
import { FIRE_LUT_FILE, lutFile, SKY_KEYS, WINTER } from '../src/render/atmosphere/config.ts';
import { encodePng } from './lib/png.ts';

const PALETTE = 'assets-src/palettes/master.json';
const OUT = 'public/luts';

const palette = paletteColors(JSON.parse(readFileSync(PALETTE, 'utf8')) as { ramps: Record<string, string[]> });
const luts = buildAllLuts(palette);

mkdirSync(OUT, { recursive: true });
const written = new Set<string>();
for (const [weather, set] of [
  ['clear', luts.clear],
  ['rain', luts.rain],
] as const) {
  for (const key of SKY_KEYS) {
    const file = lutFile(key.lut, weather);
    const png = encodePng({ width: LUT_WIDTH, height: LUT_HEIGHT, data: set[key.id] });
    writeFileSync(join(OUT, file), png);
    written.add(file);
    console.log(`${createHash('sha256').update(png).digest('hex')}  ${OUT}/${file}  (${key.id}, ${weather})`);
  }
}
for (const [file, data, use] of [
  [WINTER.luts.golden, luts.winter.golden, 'golden, winter'],
  [FIRE_LUT_FILE, luts.fire, 'fire, every key'],
] as const) {
  const png = encodePng({ width: LUT_WIDTH, height: LUT_HEIGHT, data });
  writeFileSync(join(OUT, file), png);
  written.add(file);
  console.log(`${createHash('sha256').update(png).digest('hex')}  ${OUT}/${file}  (${use})`);
}
for (const file of readdirSync(OUT).filter((f) => !written.has(f))) rmSync(join(OUT, file));
console.log(`luts: ${String(written.size)} LUT(s) in ${OUT}/`);
