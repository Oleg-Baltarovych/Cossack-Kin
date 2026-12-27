// Хортиця взимку (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md): the winter sheet of land 1, a
// lazy atlas the game loads only while the season is winter. Every frame is `winter-<summer frame>`, same size and
// anchor; what has no winter frame keeps its summer look (sails, flags, gilt, the yard's bare earth). Three kinds:
// - capped hosts (`CAPS`): the summer frame with snow on what faces the sky (`snowCap`), its table for what the cap
//   cannot see by itself (board roofs, domes, chimneys);
// - the ground: tiles and edge decals under thin steppe snow, the moat and the ditch frozen (`snowGround`,
//   `freezeWater`), the ice shelf on the Dnipro (`winter-ice`);
// - what a cap is not enough for: bare oak and willow, the field in stubble, the garden dug over, the apiary without
//   its flowers, the nest without its stork, dry grass and reeds by the camera.
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { riverRowEnd } from '../../../src/render/zones.ts';
import apiaryHost, { APIARY_GROUND, APIARY_PIVOT_X, APIARY_TIERS } from '../khortytsia/apiary/index.ts';
import apiaryHut from '../khortytsia/apiary-hut/index.ts';
import bank from '../khortytsia/bank/index.ts';
import barrels from '../khortytsia/barrels/index.ts';
import belfry from '../khortytsia/belfry/index.ts';
import bench from '../khortytsia/bench/index.ts';
import brama from '../khortytsia/brama/index.ts';
import cannon from '../khortytsia/cannon/index.ts';
import cart from '../khortytsia/cart/index.ts';
import church from '../khortytsia/church/index.ts';
import cross from '../khortytsia/cross/index.ts';
import ditchEnd from '../khortytsia/ditch-end/index.ts';
import fair from '../khortytsia/fair/index.ts';
import fieldHost, { FIELD_GROUND, FIELD_PIVOT_X, FIELD_TIERS } from '../khortytsia/field/index.ts';
import gardenHost, { GARDEN_GROUND, GARDEN_PIVOT_X, GARDEN_TIERS } from '../khortytsia/garden/index.ts';
import gardenTyn from '../khortytsia/garden-tyn/index.ts';
import gate from '../khortytsia/gate/index.ts';
import gatepost from '../khortytsia/gatepost/index.ts';
import ground, { GROUND_TILE } from '../khortytsia/ground/index.ts';
import hitchingRail from '../khortytsia/hitching-rail/index.ts';
import hive from '../khortytsia/hive/index.ts';
import jugs from '../khortytsia/jugs/index.ts';
import kennel from '../khortytsia/kennel/index.ts';
import khata from '../khortytsia/khata/index.ts';
import koshovyi from '../khortytsia/koshovyi/index.ts';
import kurgan from '../khortytsia/kurgan/index.ts';
import kurin from '../khortytsia/kurin/index.ts';
import kurinB from '../khortytsia/kurin-b/index.ts';
import kurinC from '../khortytsia/kurin-c/index.ts';
import laundry from '../khortytsia/laundry/index.ts';
import logpile from '../khortytsia/logpile/index.ts';
import maidanEdge from '../khortytsia/maidan-edge/index.ts';
import mill from '../khortytsia/mill/index.ts';
import oakHost, { OAK_GROUND } from '../khortytsia/oak/index.ts';
import palisade from '../khortytsia/palisade/index.ts';
import plantHost, { PLANT_GROUND } from '../khortytsia/plant/index.ts';
import plough from '../khortytsia/plough/index.ts';
import pokrova from '../khortytsia/pokrova/index.ts';
import potter from '../khortytsia/potter/index.ts';
import roadMouth from '../khortytsia/road-mouth/index.ts';
import scarecrow from '../khortytsia/scarecrow/index.ts';
import shop from '../khortytsia/shop/index.ts';
import shore from '../khortytsia/shore/index.ts';
import smithy from '../khortytsia/smithy/index.ts';
import stall from '../khortytsia/stall/index.ts';
import storkNest from '../khortytsia/stork-nest/index.ts';
import tavern from '../khortytsia/tavern/index.ts';
import tower from '../khortytsia/tower/index.ts';
import treasury from '../khortytsia/treasury/index.ts';
import tyn from '../khortytsia/tyn/index.ts';
import tynEnd from '../khortytsia/tyn-end/index.ts';
import valEnd from '../khortytsia/val-end/index.ts';
import wallTower from '../khortytsia/wall-tower/index.ts';
import watchtower from '../khortytsia/watchtower/index.ts';
import well from '../khortytsia/well/index.ts';
import willowHost, { WILLOW_GROUND } from '../khortytsia/willow/index.ts';
import windmill from '../khortytsia/windmill/index.ts';
import woodpile from '../khortytsia/woodpile/index.ts';
import { winterChumak } from '../people/chumak/index.ts';
import { peasant } from '../people/selianyn/index.ts';
import type { IndexBuffer, RampName } from '../lib/buffer.ts';
import { castShadow, compose } from '../lib/passes.ts';
import { Plot } from '../lib/plot.ts';
import { rand2, seedOf } from '../lib/noise.ts';
import { bench as benchRecipe, composeOutlined, holubets, post, postTie, shelter } from '../lib/recipes-farm.ts';
import { footProfile, lean, SWAY_SHIFTS, swayed, tallGrass, trunk } from '../lib/recipes-plants.ts';
import {
  bareLimbs,
  freezeWater,
  icePx,
  overWater,
  remap,
  seasonal,
  snowCap,
  snowGround,
  type CapSpec,
  type GroundSpec,
  type SeasonFrame,
} from '../lib/recipes-season.ts';
import { seededRng } from '../lib/rng.ts';
import type { SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'khortytsia-winter';

// ── capped hosts ─────────────────────────────────────────────────────────────────────────────────────────────

/** Cap tables by host stem; `<id>` stands for every variant without a row of its own. */
export const CAPS: Readonly<Record<string, CapSpec>> = {
  tower: { roofs: [[1, 31, 3, 34]] },
  gate: { roofs: [[4, 72, 11, 42]], clean: [[66, 78, 0, 43]] },
  brama: { roofs: [[4, 72, 11, 42]], clean: [[65, 67, 0, 43]] },
  'wall-tower.t2': { roofs: [[5, 35, 25, 55]] },
  'wall-tower': { roofs: [[2, 38, 9, 43]] },
  'watchtower.t2': { roofs: [[3, 37, 20, 48]] },
  'watchtower.t3': { roofs: [[3, 34, 17, 46]], clean: [[35, 41, 36, 60]] },
  'watchtower.t4': { roofs: [[1, 36, 13, 43]], clean: [[37, 43, 33, 58]] },
  windmill: { roofs: [[10, 50, 19, 35]] },
  'mill.t2': { roofs: [[24, 64, 24, 42]] },
  'mill.t3': { roofs: [[22, 66, 22, 41]] },
  'mill.t4': { roofs: [[22, 66, 22, 41]] },
  mill: { roofs: [[20, 68, 20, 40]], clean: [[29, 37, 0, 26]] },
  shop: { roofs: [[5, 46, 12, 28]] },
  church: {
    roofs: [
      [32, 64, 81, 86],
      [26, 70, 113, 119],
      [7, 27, 101, 105],
      [69, 89, 101, 105],
      [2, 32, 120, 125],
      [63, 94, 120, 125],
    ],
    domes: [
      [45, 51, 33, 38],
      [37, 59, 43, 60],
      [8, 26, 86, 100],
      [70, 88, 86, 100],
    ],
  },
  pokrova: {
    roofs: [
      [40, 72, 97, 102],
      [34, 78, 129, 135],
      [15, 35, 117, 121],
      [77, 97, 117, 121],
      [10, 40, 136, 141],
      [71, 102, 136, 141],
      [4, 108, 153, 158],
    ],
    domes: [
      [53, 59, 49, 54],
      [45, 67, 59, 77],
      [16, 34, 102, 116],
      [78, 96, 102, 116],
    ],
  },
  belfry: {
    roofs: [
      [4, 28, 29, 33],
      [3, 29, 48, 52],
    ],
    domes: [[9, 23, 15, 28]],
  },
  'kurin-c': { gables: [[56, 28, 10]] },
  well: {
    shelves: [
      [25, 34, 42, 50],
      [41, 43, 42, 50],
    ],
  },
  cannon: { also: ['gold'] },
  stall: { also: ['cloth', 'crimson', 'plaster'] },
};

/** Grass on a host: turf on a mound lies under snow; greens for sale and tufts at a foot have withered. */
export function turf(buf: IndexBuffer): void {
  remap(buf, {
    grass: [
      ['plaster', 3],
      ['plaster', 3],
      ['plaster', 4],
      ['plaster', 4],
      ['plaster', 5],
      ['plaster', 5],
    ],
  });
}
/** The land seen through a gate: the snowed meadow, the path trodden in it. */
export function throughGate(buf: IndexBuffer): void {
  remap(buf, {
    grass: [
      ['stone', 4],
      ['stone', 4],
      ['stone', 5],
      ['stone', 6],
    ],
  });
}
export function withered(buf: IndexBuffer): void {
  remap(buf, {
    grass: [
      ['thatch', 1],
      ['thatch', 1],
      ['thatch', 1],
      ['thatch', 2],
      ['thatch', 2],
      ['thatch', 3],
    ],
  });
}

const capped = (host: SpriteGenerator, green: (buf: IndexBuffer) => void = withered): SpriteGenerator =>
  seasonal(host, ATLAS, ({ buffer, stem }) => {
    green(buffer);
    snowCap(buffer, stem, CAPS[stem] ?? CAPS[host.id]);
  });

// ── ground ───────────────────────────────────────────────────────────────────────────────────────────────────

const GROUND_SPECS: Readonly<Record<string, GroundSpec>> = {
  meadow: { base: 3 },
  ditch: { base: 3, earth: 'keep' },
  val: { base: 4, earth: 'streaked' },
  moat: { base: 4, earth: 'streaked' },
  rampart: { base: 4, earth: 'streaked' },
  maidan: { earth: 'trodden' },
  'maidan-b': { earth: 'trodden' },
  'maidan-c': { earth: 'trodden' },
  'maidan-end': { earth: 'trodden' },
  earth: { earth: 'trodden' },
  'earth-b': { earth: 'trodden' },
  'earth-c': { earth: 'trodden' },
  trodden: { earth: 'trodden' },
  'trodden-b': { earth: 'trodden' },
  'trodden-c': { earth: 'trodden' },
  steppe: { steppe: true },
  'steppe-b': { steppe: true },
  'steppe-c': { steppe: true },
  'steppe-edge': { steppe: true },
  'steppe-edge-b': { steppe: true },
  'steppe-edge-c': { steppe: true },
};

/** Snow on a ground frame; `frozen` = its still water is ice (land 1), else every water px stays (land 2). */
export function winterGround({ buffer, params, stem }: SeasonFrame, spec: GroundSpec, frozen: boolean): void {
  snowGround(buffer, stem, spec);
  if (frozen) freezeWater(buffer, params.variant ?? stem);
}

const groundTiles = seasonal(ground, ATLAS, (f) => {
  winterGround(f, GROUND_SPECS[f.params.variant ?? ''] ?? {}, true);
});

/** The Sich's ground bands whose water froze: land 2, where it does not, lays their snow over the summer ones. */
export const openWater = (atlas: string): SpriteGenerator[] => [
  overWater(
    ground,
    atlas,
    (f) => {
      winterGround(f, GROUND_SPECS[f.params.variant ?? ''] ?? {}, false);
    },
    ['moat', 'rampart', 'ditch'],
  ),
  overWater(
    valEnd,
    atlas,
    (f) => {
      winterGround(f, { base: 2, earth: 'streaked' }, false);
    },
    ['moat', 'rampart'],
  ),
];

const decal = (host: SpriteGenerator, spec: GroundSpec): SpriteGenerator =>
  seasonal(host, ATLAS, (f) => {
    winterGround(f, spec, true);
  });

// ── ice on the Dnipro ────────────────────────────────────────────────────────────────────────────────────────

/** Ice along the near bank: rows of the shelf, the slack of its ragged edge. */
export const ICE_SHELF = { rows: 7, ragged: 2 } as const;
/** Over the last px before the Sich's bank the shelf widens to the whole river: a frozen bay. */
export const ICE_BAY = { w: 160 } as const;
const RIVER = KHORTYTSIA_WORLD.river ?? { x0: 0, x1: 0, rows: 26, taper: 0 };
export const ICE_TILE = { w: 3 * GROUND_TILE.w, h: RIVER.rows } as const;
export const ICE_BAY_SIZE = { w: ICE_BAY.w + RIVER.taper, h: RIVER.rows } as const;

/** Paints a column of ice from row `top` to the bank: the open water's shaded row, the lip, the ice. */
function iceColumn(plot: Plot, x: number, w: number, top: number, key: string, inside: (y: number) => boolean): void {
  if (top > 0 && inside(top - 1)) plot.set(x, top - 1, 'water', 2);
  for (let y = Math.max(0, top); y < RIVER.rows; y++) {
    if (!inside(y)) continue;
    const px = y === top && top > 0 ? ({ ramp: 'plaster', shade: 4 } as const) : icePx(x, y, w, key);
    plot.set(x, y, px.ramp, px.shade);
  }
}
/** The edge's wander at x: held about 9 px, ±`ragged`; 0 at the tile's ends, where tiles and the bay meet. */
function iceEdge(x: number, w: number, key: string): number {
  if (x < 3 || x >= w - 3) return 0;
  const s = seedOf(`${key}:edge`);
  return Math.round((rand2(Math.floor((x + (x >> 5) * 3) / 9), 0, s) - 0.5) * 2 * ICE_SHELF.ragged);
}

const ice = (id: string, w: number, paint: (plot: Plot) => void): SpriteGenerator => ({
  atlas: ATLAS,
  id,
  size: { w, h: RIVER.rows },
  frames: { idle: 1 },
  anchor: { x: 0, y: 0 },
  generate(_rng, { buffer, rampSize }) {
    const plot = new Plot();
    paint(plot);
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
});
const shelfTop = RIVER.rows - ICE_SHELF.rows;
const iceShelf = ice('winter-ice', ICE_TILE.w, (plot) => {
  for (let x = 0; x < ICE_TILE.w; x++) {
    iceColumn(plot, x, ICE_TILE.w, shelfTop + iceEdge(x, ICE_TILE.w, 'ice'), 'river', () => true);
  }
});
/** The bay ends on the bank's own stepped profile (`riverRowEnd`), like the water under it. */
const iceBay = ice('winter-ice-bay', ICE_BAY_SIZE.w, (plot) => {
  const x0 = RIVER.x1 - ICE_BAY_SIZE.w;
  for (let x = 0; x < ICE_BAY_SIZE.w; x++) {
    const t = Math.min(1, x / ICE_BAY.w);
    const top = Math.round(shelfTop * (1 - t * t)) + (t >= 1 ? 0 : iceEdge(x, ICE_BAY_SIZE.w, 'bay'));
    iceColumn(plot, x, ICE_BAY_SIZE.w, Math.max(0, top), 'bay', (y) => x0 + x < riverRowEnd(RIVER, y));
  }
});

// ── the farm's plots ─────────────────────────────────────────────────────────────────────────────────────────

/** Frames whose host's drawing is thrown away: only its size, pivot and tiers stay. */
const redrawn = (
  host: SpriteGenerator,
  draw: (plot: Plot, frame: SeasonFrame) => void,
  finish: (frame: SeasonFrame, plot: Plot) => void,
  options: { readonly layers?: true; readonly variants?: readonly string[] } = {},
): SpriteGenerator => {
  const blank: SpriteGenerator = { ...host, generate: () => undefined };
  return seasonal(
    blank,
    ATLAS,
    (frame) => {
      const plot = new Plot();
      draw(plot, frame);
      finish(frame, plot);
    },
    options,
  );
};

/** Rows of a furrow in the winter field: a snowed ridge, its shaded side, the dark furrow. */
const FURROW = 3;
const field = redrawn(
  fieldHost,
  (plot, { params }) => {
    const tier = FIELD_TIERS[params.variant ?? 't1'];
    if (!tier) return;
    const key = `winter-field.${params.variant ?? ''}`;
    const s = seedOf(key);
    const x0 = FIELD_PIVOT_X - tier.w / 2;
    const back = FIELD_GROUND - tier.depth + 1;
    for (let y = back; y <= FIELD_GROUND; y++) {
      const r = (y - back) % FURROW;
      for (let x = x0; x < x0 + tier.w; x++) {
        // Ragged ends: the ploughed strip gives out under the snow, no straight cut.
        const slack = Math.floor(rand2(y, x < FIELD_PIVOT_X ? 0 : 1, s) * 4);
        if (x < x0 + slack || x >= x0 + tier.w - slack) continue;
        const blown = rand2(x >> 2, y, s + 1) < 0.25;
        if (r === 0) plot.set(x, y, 'stone', 6);
        else if (r === 1) plot.set(x, y, 'stone', 5);
        else plot.set(x, y, blown ? 'stone' : 'earth', blown ? 4 : 2);
      }
    }
    // Stubble stands out of the ridges, 1–3 px, in runs with gaps the snow has filled.
    for (let y = back; y < FIELD_GROUND; y += FURROW) {
      for (let x = x0 + 4; x < x0 + tier.w - 4; x += 2 + Math.floor(rand2(x, y, s + 2) * 2)) {
        if (rand2(x >> 3, y, s + 3) < 0.25) continue;
        const h = 1 + Math.floor(rand2(x, y, s + 4) * 3);
        for (let k = 0; k < h; k++) plot.set(x, y - k, 'thatch', k === h - 1 && h > 1 ? 2 : 1);
      }
    }
  },
  ({ params, buffer }, plot) => {
    compose(buffer, [plot.part(1, 1)], params.rampSize, { light: false, occlusion: false });
    const tier = FIELD_TIERS[params.variant ?? 't1'];
    if (params.layers.shadow && tier) {
      const x = FIELD_PIVOT_X - tier.w / 2;
      castShadow(params.layers.shadow, { x0: x + 4, x1: x + tier.w - 4, groundY: FIELD_GROUND, reach: 0, depth: 1 });
    }
  },
  { layers: true },
);

/** Garden beds dug over for winter: snow on their tops, the earth of their fronts bare; poles and the cellar stand. */
const garden = redrawn(
  gardenHost,
  (plot, { params }) => {
    const tier = GARDEN_TIERS[params.variant ?? 't1'];
    if (!tier) return;
    const s = seedOf(`winter-garden.${params.variant ?? ''}`);
    const x = GARDEN_PIVOT_X - tier.w / 2;
    const x1 = x + tier.w;
    const n = tier.beds.length;
    const backGround = GARDEN_GROUND - 2 - (n - 1) * 6 - 4;
    if (tier.cellar) snowyCellar(plot, x1 - 16, backGround, 28, 13);
    tier.beds.forEach((_crop, i) => {
      const g = GARDEN_GROUND - 2 - (n - 1 - i) * 6;
      const inset = (n - 1 - i) * 3;
      const a = x + inset;
      const b = x1 - inset;
      for (let c = a; c < b; c++) {
        const edge = c === a || c === b - 1;
        const deep = rand2(c >> 2, i, s) < 0.4;
        if (!edge) plot.set(c, g - 4, 'stone', c - a < (b - a) / 3 ? 6 : 5);
        if (!edge) plot.set(c, g - 3, deep ? 'stone' : 'earth', deep ? 5 : 3);
        plot.set(c, g - 2, 'earth', (c + i) % 5 === 0 ? 2 : 3);
        plot.set(c, g - 1, 'earth', 2);
        plot.set(c, g, 'earth', 1);
      }
      // Bean poles stand bare on the back bed.
      if (i === 0) {
        for (const off of tier.beans ?? []) {
          const cx = x1 - off - inset;
          const top = g - 4;
          for (let k = 0; k < 22; k++) {
            const spread = 2 - Math.floor((k * 2) / 22);
            plot.set(cx - spread, top - k, 'wood', 3);
            plot.set(cx + spread, top - k, 'wood', 2);
          }
          plot.set(cx, top - 22, 'wood', 3);
          for (const k of [6, 13]) for (let c = -2; c <= 2; c++) plot.set(cx + c, top - k, 'wood', 1);
        }
      }
    });
    if (tier.gate) {
      post(plot, x - 5, GARDEN_GROUND, 18);
      postTie(plot, x - 5, GARDEN_GROUND - 15);
    }
  },
  ({ params, buffer, stem }, plot) => {
    composeOutlined(buffer, [plot.part(1, 1)], params.rampSize, { drop: 1 });
    snowCap(buffer, stem);
  },
);

/** The cellar's mound under snow, its plank door dug out. */
function snowyCellar(plot: Plot, cx: number, g: number, w: number, h: number): void {
  for (let y = g - h + 1; y <= g; y++) {
    const v = (g + 1 - y) / h;
    const half = Math.round((w / 2) * Math.sqrt(Math.max(0, 1 - v * v)));
    for (let c = cx - half; c <= cx + half; c++) {
      const u = (c - cx) / Math.max(1, half);
      const shade = y === g ? 3 : u < -0.3 && v > 0.45 ? 6 : u < 0.3 ? 5 : u < 0.7 ? 4 : 3;
      plot.set(c, y, 'plaster', shade);
    }
  }
  const dx = cx - 2;
  const top = g - 6;
  for (let y = top; y <= g; y++) {
    for (let c = dx - 1; c <= dx + 5; c++) {
      const frame = c === dx - 1 || c === dx + 5 || y === top;
      plot.set(c, y, 'wood', frame ? 1 : c % 2 === 0 ? 3 : 2);
    }
  }
  plot.set(dx + 3, top + 3, 'wood', 4);
}

const apiary = redrawn(
  apiaryHost,
  (plot, { params }) => {
    const tier = APIARY_TIERS[params.variant ?? 't1'];
    if (!tier) return;
    const back = APIARY_GROUND - tier.depth + 2;
    if (tier.shelter !== undefined) shelter(plot, APIARY_PIVOT_X + tier.shelter, back + 1, 18, 15);
    if (tier.holubets !== undefined) holubets(plot, APIARY_PIVOT_X + tier.holubets, back + 2, 22);
    if (tier.bench !== undefined) benchRecipe(plot, APIARY_PIVOT_X + tier.bench - 9, back + 1, 18);
    // Dead stalks where the flowers stood: the meadow still widens with the tier.
    const s = seedOf(`winter-apiary.${params.variant ?? ''}`);
    for (let x = -tier.w / 2 + 2; x < tier.w / 2 - 2; x += 3) {
      if (rand2(x, 0, s) < 0.45) continue;
      const y = APIARY_GROUND - Math.floor(rand2(x, 1, s) * (tier.depth - 2));
      const h = 2 + Math.floor(rand2(x, 2, s) * 3);
      for (let k = 0; k < h; k++) plot.set(APIARY_PIVOT_X + x, y - k, 'thatch', k === h - 1 ? 2 : 1);
    }
  },
  ({ params, buffer, stem }, plot) => {
    composeOutlined(buffer, [plot.part(1, 1)], params.rampSize, { drop: 1 });
    snowCap(buffer, stem);
  },
);

// ── bare trees ───────────────────────────────────────────────────────────────────────────────────────────────

/** Composes a bare tree: the trunk outlined, the limbs not (an outline would close 1-px twigs into bars). */
export function composeBare(frame: SeasonFrame, wood: Plot, limbs: Plot): void {
  const { buffer, params } = frame;
  compose(buffer, [limbs.part(2, 2)], params.rampSize, { light: false, occlusion: false });
  compose(buffer, [wood.part(1, 1)], params.rampSize, {
    light: false,
    occlusion: false,
    outline: { mode: 'outer', drop: 1, parts: [1] },
    selective: { lit: 'vanish' },
  });
}

const OAK_CROWN_BOTTOM = 62;
const oak = redrawn(
  oakHost,
  () => undefined,
  (frame) => {
    const shift = SWAY_SHIFTS[frame.params.frame] ?? 0;
    const wood = new Plot();
    trunk(wood, 40, OAK_CROWN_BOTTOM - 14, OAK_GROUND, 8, seededRng('oak:trunk'));
    for (const dx of [-2, -1, 8, 9]) wood.set(40 + dx, OAK_GROUND, 'wood', dx < 0 ? 2 : 0);
    wood.set(39, OAK_GROUND - 1, 'wood', 3);
    const limbs = new Plot();
    bareLimbs(
      limbs,
      [
        { x: 45, y: 50, heading: 5, length: 14, width: 5, forks: 3 },
        { x: 41, y: 51, heading: 2, length: 13, width: 4, forks: 3 },
        { x: 46, y: 51, heading: 9, length: 13, width: 4, forks: 3 },
        { x: 41, y: 54, heading: 1, length: 11, width: 3, forks: 2 },
        { x: 47, y: 55, heading: 10, length: 11, width: 3, forks: 2 },
        { x: 43, y: 49, heading: 3, length: 12, width: 3, forks: 3 },
      ],
      'winter-oak',
    );
    const profile = (s: number, _x: number, y: number): number =>
      y >= OAK_CROWN_BOTTOM - 14 ? 0 : lean(s, y < 30 ? 1 : 0.5);
    composeBare(frame, wood, swayed(limbs, shift, profile));
    const shadow = frame.params.layers.shadow;
    if (shadow) castShadow(shadow, { x0: 42, x1: 50, groundY: OAK_GROUND, reach: 16, depth: 5 });
  },
  { layers: true },
);

const WILLOW_CROWN_BOTTOM = 48;
const willow = redrawn(
  willowHost,
  () => undefined,
  (frame) => {
    const shift = SWAY_SHIFTS[frame.params.frame] ?? 0;
    const wood = new Plot();
    trunk(wood, 36, WILLOW_CROWN_BOTTOM + 6, WILLOW_GROUND, 9, seededRng('willow:trunk'));
    for (const dx of [-1, 9]) wood.set(36 + dx, WILLOW_GROUND, 'wood', dx < 0 ? 2 : 0);
    const limbs = new Plot();
    bareLimbs(
      limbs,
      [
        { x: 38, y: 55, heading: 3, length: 14, width: 4, forks: 2 },
        { x: 42, y: 55, heading: 8, length: 14, width: 4, forks: 2 },
        { x: 40, y: 54, heading: 5, length: 16, width: 3, forks: 2 },
        { x: 37, y: 57, heading: 2, length: 12, width: 3, forks: 1 },
        { x: 43, y: 57, heading: 9, length: 12, width: 3, forks: 1 },
      ],
      'winter-willow',
    );
    // A third of the summer's strands still hang, bare osier: straw-coloured, thin, each from a limb.
    const strands = new Plot();
    const top = new Map<number, number>();
    const rng = seededRng('winter-willow:strands');
    for (let x = 10; x <= 70; x += 3 + Math.floor(rng() * 3)) {
      let y0 = -1;
      for (let y = 0; y < WILLOW_CROWN_BOTTOM; y++) if (limbs.has(x, y)) y0 = y;
      if (y0 < 0) continue;
      const side = Math.abs(x - 40) / 28;
      const len = Math.round((8 + 16 * Math.min(1, side)) * (0.7 + rng() * 0.3));
      top.set(x, y0);
      for (let k = 1; k <= len; k++) if ((k + x) % 5 !== 0) strands.set(x, y0 + k, 'thatch', k > len - 3 ? 1 : 2);
    }
    const crown = (s: number, _x: number, y: number): number =>
      y >= WILLOW_CROWN_BOTTOM + 6 ? 0 : lean(s, y < 24 ? 1 : 0.5);
    const strand = (s: number, x: number, y: number): number =>
      lean(s, 0.5 + Math.min(1.5, (y - (top.get(x) ?? y)) / 16));
    const all = swayed(strands, shift, strand);
    swayed(limbs, shift, crown, all);
    composeBare(frame, wood, all);
    const shadow = frame.params.layers.shadow;
    if (shadow) castShadow(shadow, { x0: 38, x1: 46, groundY: WILLOW_GROUND, reach: 14, depth: 5 });
  },
  { layers: true },
);

// ── by the camera ────────────────────────────────────────────────────────────────────────────────────────────

const plantGrass = redrawn(
  plantHost,
  (p) => {
    // Half the summer's height: beaten down by the frost.
    // Few blades to a clump, or it would stand in the snow as a dark slab.
    tallGrass(p, 14, PLANT_GROUND, 15, 'fg-a', 3);
    tallGrass(p, 22, PLANT_GROUND, 19, 'fg-d', 4);
    tallGrass(p, 44, PLANT_GROUND, 17, 'fg-c', 3);
    tallGrass(p, 52, PLANT_GROUND, 23, 'fg-b', 4);
  },
  ({ buffer, params }, plot) => {
    const p = swayed(plot, SWAY_SHIFTS[params.frame] ?? 0, footProfile(PLANT_GROUND, 23));
    compose(buffer, [p.part(1, 1)], params.rampSize, { light: false, occlusion: false });
    remap(buffer, {
      grass: [
        ['thatch', 1],
        ['thatch', 1],
        ['thatch', 1],
        ['thatch', 2],
        ['thatch', 3],
        ['thatch', 3],
      ],
    });
  },
  { variants: ['grass'] },
);
/** The near reeds: last summer's stand, dry to the root; a lick of snow on every cattail. */
const plantReeds = {
  ...seasonal(
    plantHost,
    ATLAS,
    ({ buffer }) => {
      remap(buffer, {
        grass: [
          ['thatch', 1],
          ['thatch', 1],
          ['thatch', 1],
          ['thatch', 2],
          ['thatch', 3],
          ['thatch', 3],
        ],
      });
      for (let x = 0; x < buffer.width; x++) {
        // Upwards, so that each px still sees what stood over it.
        for (let y = buffer.height - 1; y > 0; y--) {
          if (buffer.get(x, y).ramp !== 'earth' || buffer.get(x, y - 1).ramp === 'earth') continue;
          buffer.set(x, y, { ramp: 'plaster', shade: 5 });
        }
      }
    },
    { variants: ['reeds'] },
  ),
};
/** One generator per id (generator-ids.test): both near plants go through it, by variant. */
const plant: SpriteGenerator = {
  ...plantGrass,
  variants: ['grass', 'reeds'],
  generate(rng, params) {
    (params.variant === 'reeds' ? plantReeds : plantGrass).generate(rng, params);
  },
};

/** The nest in winter: the bird has gone, snow lies on the heap. */
const nest = seasonal(storkNest, ATLAS, ({ buffer, stem }) => {
  const heap = buffer.height - 2 - 36 - 4;
  for (let y = 0; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) {
      const { ramp } = buffer.get(x, y);
      if (ramp !== null && ramp !== 'wood') buffer.clear(x, y);
      else if (y < heap - 1) buffer.clear(x, y);
    }
  }
  snowCap(buffer, stem);
});

/** The kurgan in the steppe: snow by its light, the wind has left dry grass on it in dashes. */
const mound = seasonal(kurgan, ATLAS, ({ buffer, stem }) => {
  const s = seedOf(`${stem}:dry`);
  for (let y = 0; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) {
      const px = buffer.get(x, y);
      if (px.ramp === null) continue;
      if (rand2((x + y * 5) >> 2, y, s) < 0.06) {
        buffer.set(x, y, { ...px, ramp: 'thatch', shade: 1 });
        continue;
      }
      const lit = px.ramp === 'thatch' ? px.shade : px.ramp === 'earth' ? 0 : 2;
      buffer.set(x, y, { ...px, ramp: 'stone', shade: lit >= 4 ? 6 : lit >= 2 ? 5 : 4 });
    }
  }
});

/** The palisade: snow on every stake's tip, and a broken px of it along the lashing. */
export const cappedPalisade = (host: SpriteGenerator, atlas: string): SpriteGenerator =>
  seasonal(host, atlas, ({ buffer, stem }) => {
    const dark = (y: number): boolean => {
      let n = 0;
      for (let x = 0; x < buffer.width; x++) {
        const px = buffer.get(x, y);
        if (px.ramp === 'ink' || (px.ramp === 'wood' && px.shade <= 1)) n++;
      }
      return n >= buffer.width * 0.8;
    };
    const lashings: number[] = [];
    for (let y = 1; y < buffer.height; y++) if (dark(y) && !dark(y - 1)) lashings.push(y);
    snowCap(buffer, stem);
    for (const y of lashings) {
      for (let x = 0; x < buffer.width; x++) {
        if (x % 5 < 3 && buffer.get(x, y).ramp !== null) buffer.set(x, y, { ramp: 'plaster', shade: 4 });
      }
    }
  });

const generators: SpriteGenerator[] = [
  // Men in straw hats wear sheepskin ones; everyone else is dressed for it already.
  ...[peasant(true), winterChumak].map((host) => seasonal(host, ATLAS, () => undefined)),
  groundTiles,
  decal(valEnd, { base: 2, earth: 'streaked' }),
  decal(ditchEnd, { base: 3, earth: 'keep' }),
  decal(maidanEdge, { earth: 'trodden' }),
  decal(roadMouth, { earth: 'trodden' }),
  // The reed clump at the water's end has dried; the rest of the bank is snowed over like the road.
  seasonal(bank, ATLAS, (f) => {
    withered(f.buffer);
    const sand: (readonly [RampName, number])[] = [0, 1, 2, 3, 4].map((shade) => ['earth', shade]);
    remap(f.buffer, { earth: [...sand, ['stone', 6]] });
    snowCap(f.buffer, f.stem);
  }),
  decal(shore, { earth: 'road' }),
  mound,
  iceShelf,
  iceBay,
  field,
  garden,
  apiary,
  oak,
  willow,
  plant,
  nest,
  cappedPalisade(palisade, ATLAS),
  capped(gate, throughGate),
  capped(brama, throughGate),
  capped(treasury, turf),
  ...[
    apiaryHut,
    barrels,
    belfry,
    bench,
    cannon,
    cart,
    church,
    cross,
    fair,
    gardenTyn,
    gatepost,
    hitchingRail,
    hive,
    jugs,
    kennel,
    khata,
    koshovyi,
    kurin,
    kurinB,
    kurinC,
    laundry,
    logpile,
    mill,
    plough,
    pokrova,
    potter,
    scarecrow,
    shop,
    smithy,
    stall,
    tavern,
    tower,
    tyn,
    tynEnd,
    wallTower,
    watchtower,
    well,
    windmill,
    woodpile,
  ].map((host) => capped(host)),
];

export default generators;
