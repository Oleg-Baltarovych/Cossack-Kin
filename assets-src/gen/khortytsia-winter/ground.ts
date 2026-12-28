// The ground of the winter sheet (index.ts): tiles and edge decals under thin steppe snow, still water frozen
// (`snowGround`, `freezeWater`), the bank, the kurgan, and the ice on the Dnipro (`winter-ice`).
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { riverRowEnd } from '../../../src/render/zones.ts';
import bank from '../khortytsia/bank/index.ts';
import ditchEnd from '../khortytsia/ditch-end/index.ts';
import ground, { GROUND_TILE } from '../khortytsia/ground/index.ts';
import kurgan from '../khortytsia/kurgan/index.ts';
import maidanEdge from '../khortytsia/maidan-edge/index.ts';
import roadMouth from '../khortytsia/road-mouth/index.ts';
import shore from '../khortytsia/shore/index.ts';
import valEnd from '../khortytsia/val-end/index.ts';
import type { RampName } from '../lib/buffer.ts';
import { compose } from '../lib/passes.ts';
import { Plot } from '../lib/plot.ts';
import { rand2, seedOf } from '../lib/noise.ts';
import {
  freezeWater,
  icePx,
  overWater,
  remap,
  seasonal,
  seasonOf,
  snowCap,
  snowGround,
  type GroundSpec,
  type SeasonFrame,
} from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { withered } from './caps.ts';

const ATLAS = 'khortytsia-winter';

const GROUND_SPECS: Readonly<Record<string, GroundSpec>> = {
  meadow: { base: 3 },
  ditch: { base: 3, earth: 'keep' },
  val: { base: 4, earth: 'streaked' },
  moat: { base: 4, earth: 'streaked' },
  rampart: { base: 4, earth: 'streaked' },
  maidan: { earth: 'trodden', wear: -0.06 },
  'maidan-b': { earth: 'trodden' },
  'maidan-c': { earth: 'trodden', wear: 0.06 },
  'maidan-end': { earth: 'trodden' },
  earth: { earth: 'trodden', wear: -0.06 },
  'earth-b': { earth: 'trodden' },
  'earth-c': { earth: 'trodden', wear: 0.06 },
  trodden: { earth: 'trodden', wear: -0.06 },
  'trodden-b': { earth: 'trodden' },
  'trodden-c': { earth: 'trodden', wear: 0.06 },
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

const ice = (piece: string, w: number, paint: (plot: Plot) => void): SpriteGenerator => ({
  atlas: ATLAS,
  id: `${seasonOf(ATLAS)}-${piece}`,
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
const iceShelf = ice('ice', ICE_TILE.w, (plot) => {
  for (let x = 0; x < ICE_TILE.w; x++) {
    iceColumn(plot, x, ICE_TILE.w, shelfTop + iceEdge(x, ICE_TILE.w, 'ice'), 'river', () => true);
  }
});
/** The bay ends on the bank's own stepped profile (`riverRowEnd`), like the water under it. */
const iceBay = ice('ice-bay', ICE_BAY_SIZE.w, (plot) => {
  const x0 = RIVER.x1 - ICE_BAY_SIZE.w;
  for (let x = 0; x < ICE_BAY_SIZE.w; x++) {
    const t = Math.min(1, x / ICE_BAY.w);
    const top = Math.round(shelfTop * (1 - t * t)) + (t >= 1 ? 0 : iceEdge(x, ICE_BAY_SIZE.w, 'bay'));
    iceColumn(plot, x, ICE_BAY_SIZE.w, Math.max(0, top), 'bay', (y) => x0 + x < riverRowEnd(RIVER, y));
  }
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

export const groundPieces: readonly SpriteGenerator[] = [
  groundTiles,
  decal(valEnd, { base: 2, earth: 'streaked' }),
  decal(ditchEnd, { base: 3, earth: 'keep' }),
  // The dirt's rim, a line of its own in summer, is the snow's lip here: the tiles under it say where the earth is bare.
  seasonal(maidanEdge, ATLAS, (f) => {
    remap(f.buffer, { earth: [['stone', 4]] });
    winterGround(f, { earth: 'keep' }, true);
  }),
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
];
