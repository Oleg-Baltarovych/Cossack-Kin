// The capped hosts of the winter sheet (index.ts): the summer frame with snow on what faces the sky (`snowCap`), and the
// table for what the cap cannot see by itself (board roofs, domes, chimneys). Land 2's sheet reads the same table.
import apiaryHut from '../khortytsia/apiary-hut/index.ts';
import barrels from '../khortytsia/barrels/index.ts';
import belfry from '../khortytsia/belfry/index.ts';
import bench from '../khortytsia/bench/index.ts';
import brama from '../khortytsia/brama/index.ts';
import cannon from '../khortytsia/cannon/index.ts';
import cart from '../khortytsia/cart/index.ts';
import church from '../khortytsia/church/index.ts';
import cross from '../khortytsia/cross/index.ts';
import fair from '../khortytsia/fair/index.ts';
import gardenTyn from '../khortytsia/garden-tyn/index.ts';
import gate from '../khortytsia/gate/index.ts';
import gatepost from '../khortytsia/gatepost/index.ts';
import hitchingRail from '../khortytsia/hitching-rail/index.ts';
import hive from '../khortytsia/hive/index.ts';
import jugs from '../khortytsia/jugs/index.ts';
import kennel from '../khortytsia/kennel/index.ts';
import khata from '../khortytsia/khata/index.ts';
import koshovyi from '../khortytsia/koshovyi/index.ts';
import kurin from '../khortytsia/kurin/index.ts';
import kurinB from '../khortytsia/kurin-b/index.ts';
import kurinC from '../khortytsia/kurin-c/index.ts';
import laundry from '../khortytsia/laundry/index.ts';
import logpile from '../khortytsia/logpile/index.ts';
import mill from '../khortytsia/mill/index.ts';
import palisade from '../khortytsia/palisade/index.ts';
import plough from '../khortytsia/plough/index.ts';
import pokrova from '../khortytsia/pokrova/index.ts';
import potter from '../khortytsia/potter/index.ts';
import scarecrow from '../khortytsia/scarecrow/index.ts';
import shop from '../khortytsia/shop/index.ts';
import smithy from '../khortytsia/smithy/index.ts';
import stall from '../khortytsia/stall/index.ts';
import storkNest from '../khortytsia/stork-nest/index.ts';
import tavern from '../khortytsia/tavern/index.ts';
import tower from '../khortytsia/tower/index.ts';
import treasury from '../khortytsia/treasury/index.ts';
import tyn from '../khortytsia/tyn/index.ts';
import tynEnd from '../khortytsia/tyn-end/index.ts';
import wallTower from '../khortytsia/wall-tower/index.ts';
import watchtower from '../khortytsia/watchtower/index.ts';
import well from '../khortytsia/well/index.ts';
import windmill from '../khortytsia/windmill/index.ts';
import woodpile from '../khortytsia/woodpile/index.ts';
import type { IndexBuffer } from '../lib/buffer.ts';
import { remap, seasonal, snowCap, type CapSpec } from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'khortytsia-winter';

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

export const cappedHosts: readonly SpriteGenerator[] = [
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
