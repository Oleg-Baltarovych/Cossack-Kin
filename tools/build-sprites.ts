// `pnpm sprites` (plan M0-08, ADR 004): runs every generator in assets-src/gen/<atlas>/<entity>/index.ts
// (assets-src/gen/lib/ is the shared library, not a generator), checks and packs the frames, and writes
// public/atlases/<atlas>.png|json (Pixi Spritesheet) plus public/atlases/index.json (the list render loads).
// Standalone images (`SpriteGenerator.standalone`, the рушник's nine-slice, the buildings' `<land>-thumbs`) are written as `<atlas>.png` only.
// The output directory is generated and git-ignored: .png/.json files of atlases that no longer exist are
// removed. Prints SHA-256 per file (two runs must print the same hashes) and atlas utilisation.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { atlasIndex, buildAtlases, SpriteBuildError } from './lib/sprites/atlas.ts';
import { loadGenerators, loadSpritePalettes } from './lib/sprites/load.ts';

const OUT = 'public/atlases';
const INDEX = 'index.json';

const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');

async function main(): Promise<void> {
  const palettes = loadSpritePalettes();
  const generators = await loadGenerators();
  const atlases = buildAtlases(generators, palettes.master, palettes.lands);

  mkdirSync(OUT, { recursive: true });
  const written = new Set<string>();
  const write = (file: string, data: Buffer | string): void => {
    writeFileSync(join(OUT, file), data);
    written.add(file);
    console.log(`${sha256(data)}  ${OUT}/${file}`);
  };
  for (const atlas of atlases) {
    write(`${atlas.name}.png`, atlas.png);
    if (atlas.jsonText !== null) write(`${atlas.name}.json`, atlas.jsonText);
    const { w, h } = atlas.json.meta.size;
    const frames = Object.keys(atlas.json.frames).length;
    const used = (atlas.utilisation * 100).toFixed(1);
    const what = atlas.standalone ? 'standalone image' : `${String(frames)} frame(s), ${used}% used`;
    console.log(`  ${atlas.name}: ${String(w)}×${String(h)} px, ${what}`);
  }
  write(INDEX, `${JSON.stringify(atlasIndex(atlases), null, 2)}\n`);

  const stale = readdirSync(OUT).filter((f) => !written.has(f) && ['.png', '.json'].includes(extname(f)));
  for (const file of stale) rmSync(join(OUT, file));
  console.log(`sprites: ${String(generators.length)} generator(s) → ${String(atlases.length)} atlas(es) in ${OUT}/`);
}

main().catch((error: unknown) => {
  console.error(error instanceof SpriteBuildError ? error.message : error);
  process.exit(1);
});
