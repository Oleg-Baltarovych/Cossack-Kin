// Generator discovery shared by `pnpm sprites` and `pnpm sprites:sheet`: every assets-src/gen/<atlas>/<entity>/index.ts
// (assets-src/gen/lib/ is the shared library, not a generator; a season's assets-src/gen/<land>-<season>/index.ts exports
// a list), imported in sorted path order.
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extendPalette, loadPalette, type Palette } from '../../../assets-src/gen/lib/palette.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';

const GENERATORS = 'assets-src/gen/**/index.ts';
const LIBRARY = 'assets-src/gen/lib/';
const MASTER = 'assets-src/palettes/master.json';
const LAND_PALETTES = 'assets-src/palettes/*.json';

/** Seasons that have a sheet of their own (`<land atlas>-<season>`); summer is the land's atlas itself. */
export const SEASON_SHEETS = ['winter'] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Shape check of a module's default export; the full contract is validated by buildAtlases. */
function isGenerator(value: unknown): value is SpriteGenerator {
  if (!isObject(value)) return false;
  const { atlas, id, size, frames, generate } = value;
  return (
    typeof atlas === 'string' &&
    typeof id === 'string' &&
    isObject(size) &&
    typeof size['w'] === 'number' &&
    typeof size['h'] === 'number' &&
    isObject(frames) &&
    Object.values(frames).every((n) => typeof n === 'number') &&
    typeof generate === 'function'
  );
}

/**
 * Generator ids are unique across atlases (M3-12 review): frame names start with the id and `pnpm sprites:sheet <id>`
 * writes reports/sprites/<id>.png, so a shared id would mix two sheets. Throws on the first duplicate.
 */
export function assertUniqueIds(generators: readonly Pick<SpriteGenerator, 'atlas' | 'id'>[]): void {
  const seen = new Map<string, string>();
  for (const g of generators) {
    const atlas = seen.get(g.id);
    if (atlas !== undefined) throw new Error(`generator id ${g.id} is used twice: atlases ${atlas} and ${g.atlas}`);
    seen.set(g.id, g.atlas);
  }
}

export async function loadGenerators(): Promise<SpriteGenerator[]> {
  // Sorted paths + sorted atlases/frames downstream: output never depends on directory listing order.
  const files = globSync(GENERATORS)
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => !f.startsWith(LIBRARY))
    .sort();
  const generators: SpriteGenerator[] = [];
  for (const file of files) {
    const mod = (await import(pathToFileURL(resolve(file)).href)) as { default?: unknown };
    // A season's sheet (M6-14) exports the list: its generators are the summer ones, turned (`seasonal`).
    const list: readonly unknown[] = Array.isArray(mod.default) ? mod.default : [mod.default];
    for (const generator of list) {
      if (!isGenerator(generator)) throw new Error(`${file}: default export is not a SpriteGenerator`);
      generators.push(generator);
    }
  }
  assertUniqueIds(generators);
  return generators;
}

export interface SpritePalettes {
  /** The master palette (every atlas without its own). */
  readonly master: Palette;
  /** Land atlas → master + the land's ramps (`extendPalette`, plan M5 Q13). */
  readonly lands: ReadonlyMap<string, Palette>;
  /** The palette atlas `atlas` is built and checked with. */
  readonly forAtlas: (atlas: string) => Palette;
}

/** The master palette and every land palette file beside it (sorted paths: output never depends on listing order). */
export function loadSpritePalettes(): SpritePalettes {
  const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
  const master = loadPalette(read(MASTER));
  const lands = new Map<string, Palette>();
  const files = globSync(LAND_PALETTES)
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f !== MASTER)
    .sort();
  for (const file of files) {
    const { atlas, palette } = extendPalette(master, read(file));
    if (lands.has(atlas)) throw new Error(`${file}: atlas ${atlas} already has a land palette`);
    lands.set(atlas, palette);
    // The land's season sheets redraw its frames, so they are drawn in its colours (M6-14).
    for (const season of SEASON_SHEETS) lands.set(`${atlas}-${season}`, palette);
  }
  return { master, lands, forAtlas: (atlas) => lands.get(atlas) ?? master };
}
