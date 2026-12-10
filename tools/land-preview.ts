// `pnpm sprites:land [<building>…]` (plans M5-11, M5-12): a review board of land 2's world pieces before render wiring (M5-14) — one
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
const { EMISSIVE_LEVELS, FOG, GRADE_LOOKS, HAZE_DEPTH_K, HAZE_LEVELS } =
  await import('../src/render/atmosphere/config.ts');
const { dayCycle } = await import('../src/render/atmosphere/dayCycle.ts');
const { keyLevel } = await import('../src/render/atmosphere/emissive.ts');
const { paintPlane, planeProfile } = await import('../src/render/atmosphere/landscapePaint.ts');
const { paintSkyBase } = await import('../src/render/atmosphere/skyPaint.ts');
const { LUH_BUILDING_IDS, VELYKYI_LUH } = await import('../src/content/villages/velykyi-luh.ts');

/** The buildings board (plan M5-12): every land-2 building by tier, day and night. */
const BUILDING_TIMES: readonly (readonly [string, number])[] = [
  ['1300', 13 * 60],
  ['2300', 23 * 60],
];
const CELL_W = 168;
const CELL_H = 104;
/** Rows of sky over each cell's ground; the building's pivot row. */
const CELL_SKY = 16;
const CELL_PIVOT = 94;
/** Tiers per board row: a building takes two rows (I–III, IV–VI). */
const PER_ROW = 3;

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
    // Boards per zone (farm, suburb); `pnpm sprites:land <id>…` only those buildings, a file named after them.
    const args = process.argv.slice(2);
    // `sich` asks for the Sich board alone (M5-13); building ids ask for those buildings' boards.
    const only = args.filter((a) => a !== 'sich');
    const zone = (z: string): string[] => VELYKYI_LUH.buildings.filter((b) => b.zone === z).map((b) => b.id);
    const groups: readonly (readonly [string, readonly string[]])[] =
      only.length > 0
        ? [[only.join('-'), LUH_BUILDING_IDS.filter((id) => only.includes(id))]]
        : [
            ['farm', zone('farm')],
            ['suburb', zone('suburb')],
          ];
    for (const [name, ids] of args.length > 0 && only.length === 0 ? [] : groups) {
      for (const [label, minutes] of BUILDING_TIMES) {
        const out = join(OUT, `${ATLAS}-buildings-${name}-${label}.png`);
        writeFileSync(out, encodePng(buildingsBoard(minutes, ids, frames, lutPalette)));
        console.log(`${out}  (${ids.join(', ')}: tiers I–III over IV–VI)`);
      }
    }
    // M5-13: the island's Sich by tier (columns I–IV), its special «Рибальські коші», the nets and the boat.
    if (args.length === 0 || args.includes('sich')) {
      for (const [label, minutes] of BUILDING_TIMES) {
        const out = join(OUT, `${ATLAS}-sich-${label}.png`);
        writeFileSync(out, encodePng(sichBoard(minutes, frames, lutPalette)));
        console.log(`${out}  (rows: ${SICH_ROWS.map(([n]) => n).join(', ')} × tiers I–IV)`);
      }
    }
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
  // At the flood the beds and the willow in the drowned rows wade (`wet` frames, no shadow on the water; M5-21 Б3).
  const wet = level === 'flood' ? 'wet' : 'idle';
  blit(`plavni.edge/${wet}/02`, 40, top + 40);
  blit(`plavni.a/${wet}/02`, 96, top + 40);
  blit(`plavni.b/${wet}/02`, 300, top + 40);
  if (level !== 'flood') blit('luh-willow@shadow/idle/02', 200, top + 30);
  blit(`luh-willow/${wet}/02`, 200, top + 30);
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

/** Blits a frame's opaque px with its anchor at (x, y) into a `w`-wide RGBA canvas. */
function blitInto(out: Uint8Array, w: number, h: number, f: FrameImage, x: number, y: number): void {
  const ax = Math.round(f.anchor.x * f.image.width);
  const ay = Math.round(f.anchor.y * f.image.height);
  for (let sy = 0; sy < f.image.height; sy++) {
    for (let sx = 0; sx < f.image.width; sx++) {
      const i = (sy * f.image.width + sx) * 4;
      if ((f.image.data[i + 3] ?? 0) === 0) continue;
      const px = x - ax + sx;
      const py = y - ay + sy;
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      out.set(f.image.data.subarray(i, i + 4), (py * w + px) * 4);
    }
  }
}

/**
 * Two rows per land-2 building (tiers I–III, IV–VI), ×2: the key's sky over a strip of meadow, the tier's
 * `@shadow` and base graded by the key's LUT, the `@emissive` mask over it post-grade at the key's emissive level (as
 * the game draws windows) — the buildings in context before M5-14 places them.
 */
function buildingsBoard(
  minutes: number,
  ids: readonly string[],
  frames: ReadonlyMap<string, FrameImage>,
  lutPalette: PaletteColors,
): RgbaImage {
  const cycle = dayCycle(minutes);
  const key = cycle.t < 0.5 ? cycle.keyA : cycle.keyB;
  const lut = buildLut(GRADE_LOOKS[key], lutPalette);
  const glow = keyLevel(EMISSIVE_LEVELS, cycle);
  const tiers = [1, 2, 3, 4, 5, 6];
  const bw = (GAP + PER_ROW * (CELL_W + GAP)) * SCALE;
  const bh = (GAP + ((ids.length * tiers.length) / PER_ROW) * (CELL_H + GAP)) * SCALE;
  const data = new Uint8Array(bw * bh * 4).fill(0x1b);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const sky = new Uint8Array(CELL_W * CELL_SKY * 4);
  paintSkyBase(sky, new Float32Array(CELL_W * CELL_SKY), CELL_W, CELL_SKY, cycle);
  ids.forEach((id, b) => {
    tiers.forEach((t, k) => {
      const r = b * (tiers.length / PER_ROW) + Math.floor(k / PER_ROW);
      const c = k % PER_ROW;
      const cell = new Uint8Array(CELL_W * CELL_H * 4);
      const ground = new Uint8Array(CELL_W * CELL_H * 4);
      for (let col = 0; col * 64 < CELL_W; col++) {
        for (let row = 0; CELL_SKY + row * 32 < CELL_H; row++) {
          const tile = frames.get(`luh-ground.${row === 0 ? 'meadow' : 'luh'}/idle/00`);
          if (tile) blitInto(ground, CELL_W, CELL_H, tile, col * 64, CELL_SKY + row * 32);
        }
      }
      // The frame centred in the cell (the pivot sits where the frame's middle column lands on the cell's).
      const base = frames.get(`${id}.t${String(t)}/idle/00`);
      const px = base
        ? CELL_W / 2 - Math.floor(base.image.width / 2) + Math.round(base.anchor.x * base.image.width)
        : 0;
      for (const layer of ['@shadow', '']) {
        const f = frames.get(`${id}.t${String(t)}${layer}/idle/00`);
        if (f) blitInto(ground, CELL_W, CELL_H, f, px, CELL_PIVOT);
      }
      cell.set(sky, 0);
      for (let i = 0; i < ground.length; i += 4) {
        if ((ground[i + 3] ?? 0) === 0) continue;
        const [cr, cg, cb] = lutLookup(lut, [ground[i] ?? 0, ground[i + 1] ?? 0, ground[i + 2] ?? 0]);
        cell.set([cr, cg, cb, 255], i);
      }
      const em = frames.get(`${id}.t${String(t)}@emissive/idle/00`);
      if (em && glow > 0) {
        const lit = new Uint8Array(CELL_W * CELL_H * 4);
        blitInto(lit, CELL_W, CELL_H, em, px, CELL_PIVOT);
        for (let i = 0; i < lit.length; i += 4) {
          if ((lit[i + 3] ?? 0) === 0) continue;
          for (let k = 0; k < 3; k++) {
            cell[i + k] = Math.round((cell[i + k] ?? 0) * (1 - glow) + (lit[i + k] ?? 0) * glow);
          }
        }
      }
      const ox = (GAP + c * (CELL_W + GAP)) * SCALE;
      const oy = (GAP + r * (CELL_H + GAP)) * SCALE;
      for (let y = 0; y < CELL_H * SCALE; y++) {
        for (let x = 0; x < CELL_W * SCALE; x++) {
          const i = (Math.floor(y / SCALE) * CELL_W + Math.floor(x / SCALE)) * 4;
          data.set(cell.subarray(i, i + 4), ((oy + y) * bw + ox + x) * 4);
        }
      }
    });
  });
  return { width: bw, height: bh, data };
}

/** One part of a Sich cell: a frame name without `/idle/00` and its pivot offset from the cell's ground centre. */
type SichPart = readonly [name: string, dx: number, dy?: number];
const palisade = (x0: number, x1: number, dy = -40): SichPart[] =>
  Array.from({ length: Math.ceil((x1 - x0) / 16) }, (_, i) => [
    `luh-palisade.h${String(i % 4)}`,
    x0 + i * 16 - Math.round((16 * 0) / 2) + 8,
    dy,
  ]);
/** Rows of the Sich board (land-1 tier structure, `KHORTYTSIA_SICH` in khortytsia.layout.ts), 4 tier cells each. */
const SICH_ROWS: readonly (readonly [string, readonly (readonly SichPart[])[]])[] = [
  [
    'walls',
    [
      [...palisade(-88, -40), ['luh-gate', 0], ...palisade(40, 88)],
      [...palisade(-88, -40), ['luh-wall-tower.t2', 64, -42], ['luh-brama.t2', 0]],
      [...palisade(-88, -40), ['luh-wall-tower.t3', 64, -42], ['luh-wall-tower.t3', -64, -42], ['luh-brama.t2', 0]],
      [...palisade(-88, -40), ['luh-wall-tower.t4', 64, -42], ['luh-wall-tower.t4', -64, -42], ['luh-brama.t4', 0]],
    ],
  ],
  ['kurins', [[['luh-kurin', 0]], [['luh-kurin-b', 0]], [['luh-kurin-c', 0]], [['luh-koshovyi', 0]]]],
  [
    'church',
    [
      [['luh-church', 0]],
      [
        ['luh-belfry', 60, -9],
        ['luh-pokrova.t2', -10],
      ],
      [
        ['luh-belfry', 60, -9],
        ['luh-pokrova.t3', -10],
      ],
      [
        ['luh-belfry', 60, -9],
        ['luh-pokrova.t4', -10],
      ],
    ],
  ],
  [
    'maidan, treasury',
    [
      [
        ['luh-cannon', -40],
        ['luh-treasury.t1', 30],
      ],
      [
        ['luh-cannon', -60],
        ['luh-cannon', -24, 6],
        ['luh-treasury.t2', 40],
      ],
      [
        ['luh-flagpole', -50, -20],
        ['luh-banner', -49, -79],
        ['luh-cannon', -24, 6],
        ['luh-treasury.t3', 40],
      ],
      [
        ['luh-campfire', -50],
        ['luh-kazan', -36, 1],
        ['luh-cannon', -10, 6],
        ['luh-treasury.t4', 44],
      ],
    ],
  ],
  ['koshi', [[['koshi.t1', 0]], [['koshi.t2', 0]], [['koshi.t3', 0]], [['koshi.t4', 0]]]],
  ['nets, boat', [[['luh-net.empty', -20]], [['luh-net.set', -20]], [['luh-net.catch', -20]], [['luh-boat', 0]]]],
];
const SICH_CELL = { w: 200, h: 184, pivot: 172, sky: 24 } as const;

/**
 * The island's Sich board (M5-13): a row per Sich building (and the nets/boat), tiers I–IV left to right, on the
 * island's ground under the key's sky, graded by the key's LUT, `@emissive` over it at the key's emissive level.
 */
function sichBoard(minutes: number, frames: ReadonlyMap<string, FrameImage>, lutPalette: PaletteColors): RgbaImage {
  const { w: cw, h: ch, pivot, sky: skyRows } = SICH_CELL;
  const cycle = dayCycle(minutes);
  const key = cycle.t < 0.5 ? cycle.keyA : cycle.keyB;
  const lut = buildLut(GRADE_LOOKS[key], lutPalette);
  const glow = keyLevel(EMISSIVE_LEVELS, cycle);
  const bw = (GAP + 4 * (cw + GAP)) * SCALE;
  const bh = (GAP + SICH_ROWS.length * (ch + GAP)) * SCALE;
  const data = new Uint8Array(bw * bh * 4).fill(0x1b);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const sky = new Uint8Array(cw * skyRows * 4);
  paintSkyBase(sky, new Float32Array(cw * skyRows), cw, skyRows, cycle);
  const frameOf = (name: string, layer: string): FrameImage | undefined =>
    frames.get(`${name}${layer}/idle/00`) ?? frames.get(`${name}${layer}/row/00`);
  SICH_ROWS.forEach(([, cells], r) => {
    cells.forEach((parts, c) => {
      const cell = new Uint8Array(cw * ch * 4);
      const ground = new Uint8Array(cw * ch * 4);
      for (let col = 0; col * 64 < cw; col++) {
        for (let row = 0; skyRows + row * 32 < ch; row++) {
          const tile = frames.get(`luh-ground.${row === 0 ? 'island-edge' : 'island'}/idle/00`);
          if (tile) blitInto(ground, cw, ch, tile, col * 64, skyRows + row * 32);
        }
      }
      for (const layer of ['@shadow', '']) {
        for (const [name, dx, dy] of parts) {
          const f = frameOf(name, layer);
          if (f) blitInto(ground, cw, ch, f, cw / 2 + dx, pivot + (dy ?? 0));
        }
      }
      cell.set(sky, 0);
      for (let i = 0; i < ground.length; i += 4) {
        if ((ground[i + 3] ?? 0) === 0) continue;
        const [cr, cg, cb] = lutLookup(lut, [ground[i] ?? 0, ground[i + 1] ?? 0, ground[i + 2] ?? 0]);
        cell.set([cr, cg, cb, 255], i);
      }
      if (glow > 0) {
        const lit = new Uint8Array(cw * ch * 4);
        for (const [name, dx, dy] of parts) {
          const em = frameOf(name, '@emissive');
          if (em) blitInto(lit, cw, ch, em, cw / 2 + dx, pivot + (dy ?? 0));
        }
        for (let i = 0; i < lit.length; i += 4) {
          if ((lit[i + 3] ?? 0) === 0) continue;
          for (let k = 0; k < 3; k++)
            cell[i + k] = Math.round((cell[i + k] ?? 0) * (1 - glow) + (lit[i + k] ?? 0) * glow);
        }
      }
      const ox = (GAP + c * (cw + GAP)) * SCALE;
      const oy = (GAP + r * (ch + GAP)) * SCALE;
      for (let y = 0; y < ch * SCALE; y++) {
        for (let x = 0; x < cw * SCALE; x++) {
          const i = (Math.floor(y / SCALE) * cw + Math.floor(x / SCALE)) * 4;
          data.set(cell.subarray(i, i + 4), ((oy + y) * bw + ox + x) * 4);
        }
      }
    });
  });
  return { width: bw, height: bh, data };
}

main();
