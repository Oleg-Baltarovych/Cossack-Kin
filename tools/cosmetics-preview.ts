// `pnpm sprites:cosmetics` (plan M8-13): the contact sheet of the shop's cosmetics — every overlay on every tier of its
// building, as the layout composes the building (its tier parts from `KHORTYTSIA_*` / `LUH_*`, frame 0 of every
// animation) with the cosmetic placed by its descriptor alone (`KHORTYTSIA_COSMETIC_ART`, `LUH_COSMETIC_ART`: overlay
// parts at `OVERLAY_Z`; banners swap the stem they replace, their `still` cloth over the gate at walls I) — the
// placement M8-14 renders. One board per land and key (13:00, 23:00), written to
// reports/sprites/cosmetics-<land>-<time>.png: a row per cosmetic, the tiers left to right, each cell on the land's
// ground under the key's sky, graded by the key's LUT, `@emissive` over it post-grade at the key's level, ×2.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PaletteColors } from '../assets-src/luts/gen.ts';
import type {
  BannerArt,
  CosmeticArt,
  OverlayArt,
  SichBanner,
  TierPart,
  TierSprite,
  ZoneScene,
} from '../src/content/villages/khortytsia.layout.ts';
import { allowJsonImports } from './lib/json-imports.ts';
import { encodePng, type RgbaImage } from './lib/png.ts';
import { renderGenerator, SpriteBuildError, type FrameImage } from './lib/sprites/atlas.ts';
import { loadGenerators, loadSpritePalettes } from './lib/sprites/load.ts';

const OUT = 'reports/sprites';
const SCALE = 2;
const GAP = 4;
const CELL = { w: 184, h: 140, sky: 16, pivot: 128 } as const;
const PER_ROW = 6;
const FERRY_FOCUS = 18;
const TIMES: readonly (readonly [string, number])[] = [
  ['1300', 13 * 60],
  ['2300', 23 * 60],
];

allowJsonImports();
const { buildLut, lutLookup, paletteColors } = await import('../assets-src/luts/gen.ts');
const { EMISSIVE_LEVELS, GRADE_LOOKS } = await import('../src/render/atmosphere/config.ts');
const { dayCycle } = await import('../src/render/atmosphere/dayCycle.ts');
const { keyLevel } = await import('../src/render/atmosphere/emissive.ts');
const { paintSkyBase } = await import('../src/render/atmosphere/skyPaint.ts');
const K = await import('../src/content/villages/khortytsia.layout.ts');
const L = await import('../src/content/villages/velykyi-luh.layout.ts');

/** One sprite of a cell: a frame stem (`<entity>[.<variant>]`), its anim, and its pivot from the cell's. */
interface Piece {
  readonly stem: string;
  readonly anim?: string;
  readonly dx: number;
  readonly dground: number;
  readonly lift: number;
  readonly shadow: boolean;
  /** Sort key from the cell's ground row (a lifted part + 0.5, an overlay `OVERLAY_Z`). */
  readonly z: number;
}
type Cell = readonly Piece[];
interface Row {
  readonly label: string;
  readonly ground: readonly string[];
  readonly cells: readonly Cell[];
}

const piece = (p: TierPart, focus: number): Piece => ({
  stem: p.sprite,
  dx: (p.dx ?? 0) - focus,
  dground: p.dground ?? 0,
  lift: p.lift ?? 0,
  shadow: p.shadow !== false,
  z: (p.dground ?? 0) + (p.lift ? 0.5 : 0),
});
/** A cosmetic's part, at the descriptor's draw order. */
const over = (p: TierPart, z: number, focus = 0, anim?: string): Piece => ({
  ...piece(p, focus),
  z: (p.dground ?? 0) + z,
  ...(anim === undefined ? {} : { anim }),
});

function building(scenes: readonly ZoneScene[], id: string): TierSprite {
  for (const s of scenes)
    for (const p of s.props) if (K.isTierSprite(p) && p.building === id && p.tiers.length > 1) return p;
  throw new Error(`cosmetics-preview: no tier sprite ${id}`);
}

/** The parts of tier `i` (a `prev` look shows the tier before it), those within the cell around `focus`. */
function tierParts(b: TierSprite, i: number, focus = 0): Piece[] {
  for (let k = i; k >= 0; k--) {
    const look = b.tiers[k];
    if (look && 'parts' in look)
      return look.parts.map((p) => piece(p, focus)).filter((p) => Math.abs(p.dx) < CELL.w / 2 - 8);
  }
  return [];
}

/** The Sich walls and maidan wearing banner `art`: its stem for the land's `banner`, at walls I its `still` cloth. */
function bannerRow(scenes: readonly ZoneScene[], art: BannerArt, ground: readonly string[], banner: SichBanner): Row {
  const walls = building(scenes, 'walls');
  const maidan = building(scenes, 'maidan');
  const swap = (p: Piece): Piece => (p.stem === banner ? { ...p, stem: art.stem } : p);
  return {
    label: art.stem,
    ground,
    cells: [
      ...[0, 1, 2, 3].map((i) => [
        ...tierParts(walls, i, 30).map(swap),
        ...(i === art.still.tier - 1 ? [over(art.still.part, 0.75, 30, art.still.anim)] : []),
      ]),
      // The flagpole stands 36 rows in front of the maidan's pivot: lift the cell to it.
      ...[2, 3].map((i) => tierParts(maidan, i, 108).map((p) => ({ ...swap(p), dground: p.dground - 36 }))),
    ],
  };
}

/** An overlay on every tier of its building (the household's khata: bare, then wearing it). */
function overlayRow(scenes: readonly ZoneScene[], art: OverlayArt, ground: readonly string[], focus = 0): Row {
  if (art.on === 'household') {
    const host = art.tiers[0]?.host ?? 'khata.t1';
    const parts = art.tiers[0]?.parts ?? [];
    return {
      label: art.stem,
      ground,
      cells: [[piece({ sprite: host }, 0)], [piece({ sprite: host }, 0), ...parts.map((p) => over(p, art.z))]],
    };
  }
  const b = building(scenes, art.on);
  return {
    label: art.stem,
    ground,
    cells: art.tiers.map((t, i) => [...tierParts(b, i, focus), ...t.parts.map((p) => over(p, art.z, focus))]),
  };
}

/** A cosmetic's row; a banner swaps the land's own Sich `banner` (`KHORTYTSIA_BANNER`, `LUH_BANNER`). */
function rowOf(
  scenes: readonly ZoneScene[],
  art: CosmeticArt,
  ground: readonly string[],
  banner: SichBanner,
  focus = 0,
): Row {
  return art.kind === 'banner' ? bannerRow(scenes, art, ground, banner) : overlayRow(scenes, art, ground, focus);
}

function rowsOf(land: 'khortytsia' | 'velykyi-luh'): Row[] {
  const k = K.KHORTYTSIA_COSMETIC_ART;
  if (land === 'khortytsia') {
    const scenes = [K.KHORTYTSIA_FARM, K.KHORTYTSIA_SUBURB, K.KHORTYTSIA_SICH];
    const grass = ['ground.meadow', 'ground.grass'];
    return [
      rowOf(scenes, k['starter.rushnyk'], grass, K.KHORTYTSIA_BANNER),
      rowOf(scenes, k['khortytsia.windmill'], grass, K.KHORTYTSIA_BANNER),
      rowOf(scenes, k['khortytsia.tavern'], ['ground.grass', 'ground.trodden'], K.KHORTYTSIA_BANNER),
      rowOf(scenes, k['starter.banner'], ['ground.grass'], K.KHORTYTSIA_BANNER),
      rowOf(scenes, k['khortytsia.banner'], ['ground.grass'], K.KHORTYTSIA_BANNER),
    ];
  }
  const scenes = [L.LUH_FARM, L.LUH_SUBURB, L.LUH_SICH];
  const l = L.LUH_COSMETIC_ART;
  const b = L.LUH_BANNER;
  const meadow = ['luh-ground.meadow', 'luh-ground.luh'];
  const island = ['luh-ground.island-edge', 'luh-ground.island'];
  return [
    rowOf(scenes, k['starter.rushnyk'], meadow, b),
    rowOf(scenes, l['velykyi-luh.boatyard'], meadow, b),
    // The inn stands left of its frame's middle (pivot 66 of 168): the cell centres the whole yard.
    rowOf(scenes, l['velykyi-luh.ferry'], meadow, b, FERRY_FOCUS),
    rowOf(scenes, l['velykyi-luh.banner'], island, b),
    rowOf(scenes, k['starter.banner'], island, b),
  ];
}

function blit(out: Uint8Array, f: FrameImage, x: number, y: number): void {
  const ax = Math.round(f.anchor.x * f.image.width);
  const ay = Math.round(f.anchor.y * f.image.height);
  for (let sy = 0; sy < f.image.height; sy++) {
    for (let sx = 0; sx < f.image.width; sx++) {
      const i = (sy * f.image.width + sx) * 4;
      if ((f.image.data[i + 3] ?? 0) === 0) continue;
      const px = x - ax + sx;
      const py = y - ay + sy;
      if (px < 0 || py < 0 || px >= CELL.w || py >= CELL.h) continue;
      out.set(f.image.data.subarray(i, i + 4), (py * CELL.w + px) * 4);
    }
  }
}

function board(rows: readonly Row[], minutes: number, frames: ReadonlyMap<string, FrameImage>, lp: PaletteColors) {
  const cycle = dayCycle(minutes);
  const key = cycle.t < 0.5 ? cycle.keyA : cycle.keyB;
  const lut = buildLut(GRADE_LOOKS[key], lp);
  const glow = keyLevel(EMISSIVE_LEVELS, cycle);
  const lines = rows.flatMap((r) =>
    Array.from({ length: Math.ceil(r.cells.length / PER_ROW) }, (_, k) => ({
      ...r,
      cells: r.cells.slice(k * PER_ROW, (k + 1) * PER_ROW),
    })),
  );
  const bw = (GAP + PER_ROW * (CELL.w + GAP)) * SCALE;
  const bh = (GAP + lines.length * (CELL.h + GAP)) * SCALE;
  const data = new Uint8Array(bw * bh * 4).fill(0x1b);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const sky = new Uint8Array(CELL.w * CELL.sky * 4);
  paintSkyBase(sky, new Float32Array(CELL.w * CELL.sky), CELL.w, CELL.sky, cycle);
  const frameOf = (stem: string, layer: string, anim = 'idle'): FrameImage | undefined => {
    const exact = frames.get(`${stem}${layer}/${anim}/00`);
    if (exact) return exact;
    const prefix = `${stem}${layer}/`;
    for (const [n, f] of frames) if (n.startsWith(prefix) && n.endsWith('/00')) return f;
    return undefined;
  };
  lines.forEach((line, r) => {
    line.cells.forEach((cell, c) => {
      const ground = new Uint8Array(CELL.w * CELL.h * 4);
      for (let col = 0; col * 64 < CELL.w; col++) {
        for (let row = 0; CELL.sky + row * 32 < CELL.h; row++) {
          const name = line.ground[Math.min(row, line.ground.length - 1)];
          const tile = name === undefined ? undefined : frames.get(`${name}/idle/00`);
          if (tile) blit(ground, tile, col * 64, CELL.sky + row * 32);
        }
      }
      // Back to front as the scene sorts: by ground row, a lifted part just in front of its row.
      const order = [...cell].sort((a, b) => a.z - b.z);
      const at = (p: Piece): [number, number] => [CELL.w / 2 + p.dx, CELL.pivot + p.dground - p.lift];
      for (const p of order) {
        if (!p.shadow) continue;
        const s = frameOf(p.stem, '@shadow', p.anim);
        if (s) blit(ground, s, ...at(p));
      }
      for (const p of order) {
        const f = frameOf(p.stem, '', p.anim);
        if (!f) throw new Error(`cosmetics-preview: no frame ${p.stem}`);
        blit(ground, f, ...at(p));
      }
      const out = new Uint8Array(CELL.w * CELL.h * 4);
      out.set(sky, 0);
      for (let i = 0; i < ground.length; i += 4) {
        if ((ground[i + 3] ?? 0) === 0) continue;
        const [cr, cg, cb] = lutLookup(lut, [ground[i] ?? 0, ground[i + 1] ?? 0, ground[i + 2] ?? 0]);
        out.set([cr, cg, cb, 255], i);
      }
      if (glow > 0) {
        const lit = new Uint8Array(CELL.w * CELL.h * 4);
        for (const p of order) {
          const em = frameOf(p.stem, '@emissive', p.anim);
          if (em) blit(lit, em, ...at(p));
        }
        for (let i = 0; i < lit.length; i += 4) {
          if ((lit[i + 3] ?? 0) === 0) continue;
          for (let k = 0; k < 3; k++)
            out[i + k] = Math.round((out[i + k] ?? 0) * (1 - glow) + (lit[i + k] ?? 0) * glow);
        }
      }
      const ox = (GAP + c * (CELL.w + GAP)) * SCALE;
      const oy = (GAP + r * (CELL.h + GAP)) * SCALE;
      for (let y = 0; y < CELL.h * SCALE; y++) {
        for (let x = 0; x < CELL.w * SCALE; x++) {
          const i = (Math.floor(y / SCALE) * CELL.w + Math.floor(x / SCALE)) * 4;
          data.set(out.subarray(i, i + 4), ((oy + y) * bw + ox + x) * 4);
        }
      }
    });
  });
  return { image: { width: bw, height: bh, data } satisfies RgbaImage, lines: lines.map((l) => l.label) };
}

async function main(): Promise<void> {
  const palettes = loadSpritePalettes();
  const all = await loadGenerators();
  const problems: string[] = [];
  const frames = new Map<string, FrameImage>();
  for (const gen of all.filter((g) => g.atlas === 'khortytsia' || g.atlas === 'velykyi-luh')) {
    for (const f of renderGenerator(gen, palettes.forAtlas(gen.atlas), problems)) frames.set(f.name, f);
  }
  if (problems.length > 0) throw new SpriteBuildError(problems);
  const master = JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')) as {
    ramps: Record<string, string[]>;
  };
  const lp = paletteColors(master);
  mkdirSync(OUT, { recursive: true });
  for (const land of ['khortytsia', 'velykyi-luh'] as const) {
    for (const [label, minutes] of TIMES) {
      const { image, lines } = board(rowsOf(land), minutes, frames, lp);
      const file = join(OUT, `cosmetics-${land}-${label}.png`);
      writeFileSync(file, encodePng(image));
      console.log(`${file}  (rows: ${lines.join(', ')})`);
    }
  }
}

await main();
