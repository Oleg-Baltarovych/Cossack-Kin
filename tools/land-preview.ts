// `pnpm sprites:land` (plan M5-11): a review board of land 2's world pieces before render wiring (M5-14) — one
// 384×216 logical panel per water level (rows: low, mid, high, flood) and time of day (columns: 13:00, 19:30,
// 23:00), ×2, written to reports/sprites/velykyi-luh-world.png. Each panel: the sky (paintSkyBase) with land 2's far
// and mid planes (LUH_FAR_PLANES, the landscape painter), a river band mirroring the sky over a level-dependent
// number of rows, the bank strip of the level at its waterline, ground rows of `luh-ground` tiles, a channel row
// (`protoka-end` + `protoka`) and, at the flood, the `flood` overlay; reed beds and pollard willows on it. The ground
// and the sprites go through the key's LUT (GRADE_LOOKS, trilinear like the shader); sky, planes and river do not —
// as in the game. A composition sketch for the art-director, not the layout M5-14 builds; frame 0 of every animation.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PaletteColors } from '../assets-src/luts/gen.ts';
import type { DayCycle } from '../src/render/atmosphere/dayCycle.ts';
import type { PaintPlaneOptions } from '../src/render/atmosphere/landscapePaint.ts';
import { allowJsonImports } from './lib/json-imports.ts';
import { encodePng, type RgbaImage } from './lib/png.ts';
import { renderGenerator, SpriteBuildError, type FrameImage } from './lib/sprites/atlas.ts';
import { loadGenerators, loadSpritePalettes } from './lib/sprites/load.ts';

const ATLAS = 'velykyi-luh';
const OUT = 'reports/sprites';
const PW = 384;
const PH = 216;
const HORIZON = 64;
const SCALE = 2;
const GAP = 4;
const LEVELS = ['low', 'mid', 'high', 'flood'] as const;
const TIMES: readonly (readonly [string, number])[] = [
  ['1300', 13 * 60],
  ['1930', 19 * 60 + 30],
  ['2300', 23 * 60],
];
/** River rows under the horizon per level: the bank moves down (toward the viewer) as the water rises. */
const RIVER_ROWS: Readonly<Record<(typeof LEVELS)[number], number>> = { low: 12, mid: 16, high: 20, flood: 24 };

type Level = (typeof LEVELS)[number];

// The render modules import master.json without an import attribute (Vite style): load them after the hook.
allowJsonImports();
const { buildLut, lutLookup, paletteColors } = await import('../assets-src/luts/gen.ts');
const { LUH_FAR_PLANES } = await import('../src/content/villages/velykyi-luh.far.ts');
const { FOG, GRADE_LOOKS, HAZE_DEPTH_K, HAZE_LEVELS } = await import('../src/render/atmosphere/config.ts');
const { dayCycle } = await import('../src/render/atmosphere/dayCycle.ts');
const { keyLevel } = await import('../src/render/atmosphere/emissive.ts');
const { paintPlane, planeProfile } = await import('../src/render/atmosphere/landscapePaint.ts');
const { paintSkyBase } = await import('../src/render/atmosphere/skyPaint.ts');

function main(): void {
  const palettes = loadSpritePalettes();
  void loadGenerators().then((all) => {
    const problems: string[] = [];
    const frames = new Map<string, FrameImage>();
    for (const gen of all.filter((g) => g.atlas === ATLAS)) {
      for (const f of renderGenerator(gen, palettes.forAtlas(gen.atlas), problems)) frames.set(f.name, f);
    }
    if (problems.length > 0) throw new SpriteBuildError(problems);
    const master = JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')) as {
      ramps: Record<string, string[]>;
    };
    const lutPalette = paletteColors(master);
    const cols = TIMES.length;
    const board: RgbaImage = {
      width: (cols * (PW + GAP) + GAP) * SCALE,
      height: (LEVELS.length * (PH + GAP) + GAP) * SCALE,
      data: new Uint8Array(0),
    };
    const data = new Uint8Array(board.width * board.height * 4).fill(0x1b);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    LEVELS.forEach((level, r) => {
      TIMES.forEach(([, minutes], c) => {
        const panel = paintPanel(level, minutes, frames, lutPalette);
        const ox = (GAP + c * (PW + GAP)) * SCALE;
        const oy = (GAP + r * (PH + GAP)) * SCALE;
        for (let y = 0; y < PH * SCALE; y++) {
          for (let x = 0; x < PW * SCALE; x++) {
            const i = (Math.floor(y / SCALE) * PW + Math.floor(x / SCALE)) * 4;
            data.set(panel.subarray(i, i + 4), ((oy + y) * board.width + ox + x) * 4);
          }
        }
      });
    });
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `${ATLAS}-world.png`);
    writeFileSync(file, encodePng({ ...board, data }));
    console.log(`${file}  (rows ${LEVELS.join(', ')} × columns ${TIMES.map(([t]) => t).join(', ')})`);
  });
}

/** The far planes' paint options for a clear sky (render/layers/landscape.ts `airHaze`, without Pixi). */
function clearAir(cycle: DayCycle): PaintPlaneOptions {
  const haze = keyLevel(HAZE_LEVELS, cycle);
  return { haze, depthScale: 1 - HAZE_DEPTH_K * haze, fog: false, maxDepth: FOG.maxDepth, weather: 'clear' };
}

function paintPanel(
  level: Level,
  minutes: number,
  frames: ReadonlyMap<string, FrameImage>,
  lutPalette: PaletteColors,
): Uint8Array {
  const out = new Uint8Array(PW * PH * 4);
  const cycle = dayCycle(minutes);
  // Sky and far planes (never graded).
  const sky = new Uint8Array(PW * HORIZON * 4);
  paintSkyBase(sky, new Float32Array(PW * HORIZON), PW, HORIZON, cycle);
  for (const layer of ['far', 'mid'] as const) {
    for (const plane of LUH_FAR_PLANES.filter((p) => p.layer === layer)) {
      paintPlane(sky, PW, HORIZON, plane, planeProfile(plane, PW), cycle, clearAir(cycle));
    }
  }
  out.set(sky, 0);
  // River: the rows over the horizon mirrored, waves as whole-px shifts on the near rows, a step darker (no tint).
  const rows = RIVER_ROWS[level];
  for (let r = 0; r < rows; r++) {
    const src = HORIZON - 1 - r;
    const shift = r > rows / 2 ? (r % 3) - 1 : 0;
    for (let x = 0; x < PW; x++) {
      const sx = Math.min(PW - 1, Math.max(0, x + shift));
      const i = (src * PW + sx) * 4;
      const o = ((HORIZON + r) * PW + x) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = Math.round((sky[i + k] ?? 0) * (0.85 - (0.15 * r) / rows));
      out[o + 3] = 255;
    }
  }
  // Ground (graded): a canvas of sprites under the river.
  const ground = new Uint8Array(PW * PH * 4);
  const blit = (name: string, x: number, y: number): void => {
    const f = frames.get(name);
    if (!f) throw new Error(`land-preview: no frame ${name}`);
    const ax = Math.round(f.anchor.x * f.image.width);
    const ay = Math.round(f.anchor.y * f.image.height);
    for (let sy = 0; sy < f.image.height; sy++) {
      for (let sx = 0; sx < f.image.width; sx++) {
        const i = (sy * f.image.width + sx) * 4;
        if ((f.image.data[i + 3] ?? 0) === 0) continue;
        const px = x - ax + sx;
        const py = y - ay + sy;
        if (px < 0 || py < 0 || px >= PW || py >= PH) continue;
        ground.set(f.image.data.subarray(i, i + 4), (py * PW + px) * 4);
      }
    }
  };
  const tiles = (row: number, name: (col: number) => string): void => {
    for (let col = 0; col < PW / 64; col++) {
      const n = name(col);
      if (n !== '') blit(n, col * 64, row);
    }
  };
  const waterline = HORIZON + rows;
  // Rows: meadow, the channel (its silted end on the left), the near meadow / the isle on the right, the path,
  // sedge at the bottom. Each row starts under the bank strip.
  const top = waterline;
  tiles(top, () => 'luh-ground.meadow/idle/00');
  tiles(top + 32, (c) => (c === 0 ? `protoka-end.${level}/idle/00` : `protoka.${level}/idle/00`));
  tiles(top + 64, (c) =>
    c >= 4
      ? `luh-ground.island${c % 2 === 0 ? '' : '-b'}/idle/00`
      : `luh-ground.luh${['', '-b', '-c'][c % 3] ?? ''}/idle/00`,
  );
  tiles(top + 96, () => 'luh-ground.path/idle/00');
  tiles(top + 128, (c) => (c % 2 === 0 ? 'luh-ground.sedge/idle/00' : 'luh-ground.silt/idle/00'));
  if (level === 'flood') {
    // The meadow row drowned: the flood's far edge over it, the sheet over the channel row, its lip over the next.
    tiles(top, () => 'flood.edge/idle/00');
    tiles(top + 64, (c) => (c >= 4 ? '' : 'flood.lip/idle/00'));
  }
  // The bank strip on the waterline (over the river's last rows and the meadow's first).
  tiles(waterline, () => `luh-bank.${level}/idle/00`);
  // Props: reed beds at the channel's far bank and around its end, willows on the meadow, by the isle.
  blit('plavni.edge/idle/02', 40, top + 40);
  blit('plavni.a/idle/02', 96, top + 40);
  blit('plavni.b/idle/02', 300, top + 40);
  blit('luh-willow@shadow/idle/02', 200, top + 30);
  blit('luh-willow/idle/02', 200, top + 30);
  blit('luh-willow@shadow/idle/02', 330, top + 88);
  blit('luh-willow/idle/02', 330, top + 88);
  blit('plavni.a/idle/02', 160, top + 150);
  // Grade every ground px with the key's LUT (the dominant key; the board shows held keys only).
  const key = cycle.t < 0.5 ? cycle.keyA : cycle.keyB;
  const lut = buildLut(GRADE_LOOKS[key], lutPalette);
  for (let i = 0; i < ground.length; i += 4) {
    if ((ground[i + 3] ?? 0) === 0) continue;
    const [r, g, b] = lutLookup(lut, [ground[i] ?? 0, ground[i + 1] ?? 0, ground[i + 2] ?? 0]);
    out.set([r, g, b, 255], i);
  }
  return out;
}

main();
