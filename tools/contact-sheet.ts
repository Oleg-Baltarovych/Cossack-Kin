// `pnpm sprites:sheet [<id>…]` (plan ART-02): renders every frame of the named generators (all when none is given)
// and writes reports/sprites/<id>.png — ×6 with a px grid, a clean ×3 preview, color/ramp counts per frame.
// `--group <prefix>` puts every generator of the atlases `<prefix>-*` on one sheet `<prefix>-sheet.png` (ui-frame).
// Same generators and seeds as `pnpm sprites`, so the sheet shows exactly what goes into the atlas.
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Palette } from '../assets-src/gen/lib/palette.ts';
import { join } from 'node:path';
import { encodePng } from './lib/png.ts';
import { renderGenerator, SpriteBuildError } from './lib/sprites/atlas.ts';
import { colorStats, contactSheet } from './lib/sprites/contact-sheet.ts';
import { loadGenerators, loadSpritePalettes } from './lib/sprites/load.ts';

const OUT = 'reports/sprites';

/** `--group <prefix>`: every generator of the atlases `<prefix>-*` on one sheet `<prefix>-sheet.png` (UI-06 ui-frame). */
async function group(prefix: string): Promise<void> {
  const palettes = loadSpritePalettes();
  const generators = (await loadGenerators()).filter((g) => g.atlas.startsWith(`${prefix}-`));
  // One sheet over several atlases: the master palette (a land palette is one atlas's own).
  const palette = palettes.master;
  if (generators.length === 0) throw new Error(`sprites:sheet: no atlas ${prefix}-*`);
  const problems: string[] = [];
  const frames = generators.flatMap((g) => renderGenerator(g, palette, problems));
  if (problems.length > 0) throw new SpriteBuildError(problems);
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `${prefix}-sheet.png`);
  writeFileSync(file, encodePng(contactSheet(frames, palette)));
  console.log(`${file}  (${String(frames.length)} frame(s))`);
  report(frames, palette);
}

function report(frames: ReturnType<typeof renderGenerator>, palette: Palette): void {
  for (const f of frames) {
    const s = colorStats(f.image, palette);
    const flag = s.colors > 16 || s.ramps.length > 4 ? '  ← over ART-BIBLE §4 budget' : '';
    console.log(
      `  ${f.name}: ${String(s.colors)} colors, ${String(s.ramps.length)} ramps (${s.ramps.join(', ')})${flag}`,
    );
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--group') {
    await group(args[1] ?? '');
    return;
  }
  const palettes = loadSpritePalettes();
  const wanted = args;
  const generators = (await loadGenerators()).filter((g) => wanted.length === 0 || wanted.includes(g.id));
  const missing = wanted.filter((id) => !generators.some((g) => g.id === id));
  if (missing.length > 0) throw new Error(`sprites:sheet: no generator with id ${missing.join(', ')}`);
  mkdirSync(OUT, { recursive: true });
  for (const gen of generators) {
    const problems: string[] = [];
    const palette = palettes.forAtlas(gen.atlas);
    const frames = renderGenerator(gen, palette, problems);
    if (problems.length > 0) throw new SpriteBuildError(problems);
    const file = join(OUT, `${gen.id}.png`);
    writeFileSync(file, encodePng(contactSheet(frames, palette)));
    console.log(`${file}  (${String(frames.length)} frame(s))`);
    report(frames, palette);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof SpriteBuildError ? error.message : error);
  process.exit(1);
});
