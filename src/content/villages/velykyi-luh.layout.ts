// Великий Луг as one continuous world (plan M5-14, ADR 011/019): the floodplain farm → the ferry suburb → the Sich on its
// island. A lazy chunk of render (render/world.ts `worldOf`): only a game in land 2 loads it. Positions only.
//
// The land keeps land 1's ground plan — the same zone widths, the road at row 146, the path graph's nodes, the agents
// and the raid's route (khortytsia.paths.ts) — so the people, carts, visitors and squads walk as they do on Khortytsia;
// each work spot is re-tied to land 2's building on that plot (`LUH_PLOT_OF`). What differs: the ground (the meadow,
// the channel whose look follows the water, sedge and silt toward the viewer), the eight buildings of the plavni with
// their add-ons, the nets on the channel, and the island Sich — land 1's Sich generators in reed and willow
// (`luh-` stems, same geometry) on land 1's rampart, moat and maidan bands, «Рибальські коші» as its own building.
// Agents follow the append rule: the list is land 1's, so a later land-2-only spawn goes at its end.
import type { NodeBuilding, PathNodeSpec, ZonePaths } from '../agents.ts';
import type { CosmeticId } from '../monetization.ts';
import type { LuhBuildingId } from './velykyi-luh.ts';
import { LUH_FAR_PLANES } from './velykyi-luh.far.ts';
import {
  composeWorld,
  cherry,
  cosmeticPart,
  festiveBanner,
  garland,
  GATE_BANNER,
  KHORTYTSIA_COSMETIC_ART,
  KHORTYTSIA_SICH,
  OVERLAY_Z,
  isTierSprite,
  type Animate,
  type CosmeticArt,
  type GroundRow,
  type Prop,
  type SceneProp,
  type SichBanner,
  type TierLook,
  type TierPart,
  type TierSprite,
  type WorldLayout,
  type ZoneScene,
} from './khortytsia.layout.ts';
import {
  FAIR_CROWD,
  FARM_PATHS,
  KHORTYTSIA_AGENTS,
  KHORTYTSIA_LINKS,
  KHORTYTSIA_RAID,
  SICH_PATHS,
  SUBURB_PATHS,
  type KhortytsiaNode,
} from './khortytsia.paths.ts';

/**
 * Land 1's building on a plot → land 2's on the same plot (its path nodes and work spots): the mill's yard → the
 * zymivnyk, the field → the hay meadow (the scythe), the apiary → the bort oaks (the beekeeper), the potter's yard → the
 * smokehouse, the garden → the reed beds; the tavern → the ferry inn, the fair → the fish market, the smithy → the
 * boatyard (the hammer). The watchtower's guard post stands by the island's corner tower (walls).
 */
export const LUH_PLOT_OF: Readonly<Partial<Record<NodeBuilding, NodeBuilding>>> = {
  windmill: 'cattle',
  field: 'hayfield',
  apiary: 'bort',
  potter: 'smokehouse',
  garden: 'reeds',
  tavern: 'ferry',
  fair: 'fishmarket',
  smithy: 'boatyard',
  special: 'walls',
};

/** A zone's path graph with every node's building re-tied to land 2's (`LUH_PLOT_OF`); ids and places stay. */
export function luhPaths(paths: ZonePaths<KhortytsiaNode>): ZonePaths<KhortytsiaNode> {
  const relabel = (n: PathNodeSpec<KhortytsiaNode>): PathNodeSpec<KhortytsiaNode> => {
    const to = n.building === undefined ? undefined : LUH_PLOT_OF[n.building];
    return to === undefined ? n : { ...n, building: to };
  };
  return { nodes: paths.nodes.map(relabel), edges: paths.edges };
}

/** Rows of mirrored water under the horizon: a narrow far stretch (props in the back row stay clear of the band). */
export const LUH_RIVER_ROWS = 12;

/** Baked shimmer of the gilt add-ons (8 frames, the last three a glint) and of the reed beds in the wind. */
const GILT: Animate = { kind: 'cycle', frames: 8, fps: 6 };
const gilt = (v: 'bell' | 'fish' | 'scales' | 'boat' | 'jug', dx: number, lift: number, dground = 0): TierPart => ({
  sprite: `luh-gilt.${v}`,
  dx,
  dground,
  lift,
  shadow: false,
  animate: GILT,
});

/**
 * The floodplain's ground, horizon down: the meadow under the bank strip (the flood's far edge over it at a flood), the
 * channel (`protoka`, its look by the water; its silted head at the world's left edge), the back row (the flood's lip
 * over its rear half), the road, the front row, sedge, its ragged lip into the near meadow, which fills the rest (M5-14
 * review: silt is the bank's look at low water only, never a fill).
 */
const LUH_ROWS: readonly GroundRow[] = [
  { tile: 'luh-meadow', top: 0, h: 32, flood: 'flood-edge' },
  { tile: 'protoka', top: 32, h: 32 },
  { tile: 'luh', top: 64, h: 32, flood: 'flood-lip' },
  { tile: 'luh', top: 96, h: 32 },
  { tile: 'luh-path', top: 128, h: 32 },
  { tile: 'luh', top: 160, h: 192 },
  { tile: 'sedge', top: 352, h: 32 },
  { tile: 'sedge-edge', top: 384, h: 32 },
];
const LUH_FILL = 'luh';
/**
 * Where the suburb's rows end by the Sich (M5-14 review, re-review): the channel's silted head turned round, the
 * flood's rounded shore over the dry meadow, the sedge rows giving way to the meadow.
 */
const LUH_ENDS: readonly (GroundRow['end'] | undefined)[] = [
  { tile: 'luh-meadow', flood: 'flood-edge-end' },
  { tile: 'protoka-end', flip: true, dry: 'luh', flood: 'flood-sheet-end' },
  { tile: 'luh', flood: 'flood-lip-end' },
  undefined,
  undefined,
  undefined,
  { tile: 'sedge-end' },
  { tile: 'sedge-edge-end' },
];

/** Reed beds swaying in the wind (5 baked lean frames, like land 1's trees). */
const plavni = (sprite: 'plavni.a' | 'plavni.b' | 'plavni.edge', x: number, ground: number, phase: number): Prop => ({
  sprite,
  x,
  ground,
  shadow: false,
  animate: { kind: 'sway', amp: 1, phase },
});
/**
 * The flood's near lip runs to rows 84–88 of the ground (generator `flood.lip`): what stands on the channel's near bank
 * (ground < 84) is in the water at a flood — reed beds wade (their foot under a rippled waterline), sedge goes under.
 */
const FLOOD_LIP = 84;
function inFlood(p: SceneProp): SceneProp {
  if (isTierSprite(p) || p.ground >= FLOOD_LIP) return p;
  if (p.sprite.startsWith('plavni.')) return { ...p, flood: 'wade' };
  return p.sprite.startsWith('luh-flora.') ? { ...p, flood: 'under' } : p;
}
const willow = (x: number, ground: number, phase: number): Prop => ({
  sprite: 'luh-willow',
  x,
  ground,
  animate: { kind: 'sway', amp: 0.8, phase },
});

/** The bees at a bort oak's board (generator `bortBoards`: offset and rows above the pivot), by day only. */
const bees = (dx: number, lift: number): TierPart => ({
  sprite: 'bort-bees',
  dx,
  lift,
  dground: 1,
  shadow: false,
  animate: { kind: 'cycle', frames: 4, fps: 8 },
  daytime: true,
});
/** The boards of the bort oaks by tier (generator `bortBoards`; tests/unit/tools/luh-layout.test.ts pins them). */
export const BORT_BOARDS: readonly (readonly (readonly [number, number])[])[] = [
  [[1, 22]],
  [
    [-11, 23],
    [14, 19],
  ],
  [
    [-9, 23],
    [16, 19],
  ],
  [
    [-25, 21],
    [-2, 24],
    [26, 19],
  ],
  [
    [-33, 21],
    [-12, 25],
    [12, 20],
    [35, 23],
  ],
  [
    [-35, 21],
    [-12, 25],
    [14, 20],
    [37, 23],
  ],
];
/** The smokehouse's smoke-hole by tier (generator `smokehouseVent`): `luh-smoke` rises there. */
export const SMOKEHOUSE_VENTS: readonly (readonly [number, number])[] = [
  [-3, 31],
  [-3, 31],
  [-4, 37],
  [-4, 40],
  [-5, 42],
  [-11, 43],
];
/** The zymivnyk's gate post by tier (generator `cattleGate`): the bell hangs there at VI, the cows graze inside. */
export const CATTLE_GATES: readonly number[] = [43, 59, 71, 79, 89, 97];
/** The ferry sign's place by tier (generator `ferrySign`). */
export const FERRY_SIGNS: readonly number[] = [-28, -32, -36, -58, -60, -62];
/** The fish market's first stall front by tier (generator `fishmarketScales`): the scales hang there at VI. */
export const FISHMARKET_SCALES: readonly number[] = [-8, -16, -6, -6, -8, -8];
/** The boatyard's canopy ridge by tier (generator `boatyardVane`): the boat vane at V–VI. */
export const BOATYARD_VANES: readonly number[] = [0, 1, 5, 5, 10, 10];
/** The boatyard by tier → each ribbon knot: the stem, the stern, the mast at V–VI (generator `boatyardRibbons`). */
export const BOATYARD_RIBBONS: readonly (readonly (readonly [number, number])[])[] = [
  [
    [-15, 22],
    [16, 22],
  ],
  [
    [-15, 22],
    [16, 22],
  ],
  [
    [-13, 23],
    [22, 23],
  ],
  [
    [-13, 23],
    [22, 23],
  ],
  [
    [-15, 25],
    [34, 25],
    [49, 37],
  ],
  [
    [-15, 25],
    [34, 25],
    [49, 37],
  ],
];
/** A wreath on the ferry: its hook, on its own stake (planted at `dx`, I–II) or on the ferry's gear. */
export interface FerryWreath {
  readonly dx: number;
  readonly lift: number;
  readonly stake: boolean;
}
/**
 * The ferry by tier → each wreath (generator `ferryWreaths`): on a stake beside the mooring post (I–II), then on the
 * post or the cable posts' crossbar and the boat's stem (III–VI).
 */
export const FERRY_WREATHS: readonly (readonly FerryWreath[])[] = [
  [{ dx: 39, lift: 21, stake: true }],
  [{ dx: 67, lift: 21, stake: true }],
  [
    { dx: 77, lift: 12, stake: false },
    { dx: 47, lift: 14, stake: false },
  ],
  [
    { dx: 85, lift: 12, stake: false },
    { dx: 51, lift: 14, stake: false },
  ],
  [
    { dx: 86, lift: 29, stake: false },
    { dx: 55, lift: 14, stake: false },
  ],
  [
    { dx: 88, lift: 29, stake: false },
    { dx: 57, lift: 14, stake: false },
  ],
];
const WIND: Animate = { kind: 'cycle', frames: 4, fps: 'wind' };
const BOATYARD_HOSTS: readonly Prop['sprite'][] = [
  'boatyard.t1',
  'boatyard.t2',
  'boatyard.t3',
  'boatyard.t4',
  'boatyard.t5',
  'boatyard.t6',
];
const FERRY_HOSTS: readonly Prop['sprite'][] = ['ferry.t1', 'ferry.t2', 'ferry.t3', 'ferry.t4', 'ferry.t5', 'ferry.t6'];

/**
 * Land 2's cosmetics (plan M8-13; `CosmeticArt`, worn in M8-14): the banner swaps `luh-banner` (the island gate hangs
 * it where land 1's gate does: `GATE_BANNER`), the ribbons on the boat on the trestles, the wreaths on the ferry's gear.
 * The starter set and land 1's banner live in the `khortytsia` atlas, which land 2 loads too (`KHORTYTSIA_COSMETIC_ART`).
 */
export const LUH_COSMETIC_ART = {
  'velykyi-luh.banner': festiveBanner('luh-festive-banner', GATE_BANNER),
  'velykyi-luh.boatyard': {
    kind: 'overlay',
    stem: 'festive-ribbons',
    on: 'boatyard',
    anchor: 'knot',
    animate: WIND,
    shadow: false,
    z: OVERLAY_Z,
    tiers: BOATYARD_HOSTS.map((host, i) => ({
      host,
      parts: (BOATYARD_RIBBONS[i] ?? []).map(([dx, lift]) => cosmeticPart('festive-ribbons', dx, lift, WIND)),
    })),
  },
  'velykyi-luh.ferry': {
    kind: 'overlay',
    stem: 'luh-festive-wreath',
    on: 'ferry',
    anchor: 'hook',
    animate: WIND,
    shadow: false,
    z: OVERLAY_Z,
    tiers: FERRY_HOSTS.map((host, i) => ({
      host,
      parts: (FERRY_WREATHS[i] ?? []).flatMap((w) =>
        w.stake
          ? [
              cosmeticPart('luh-festive-stake', w.dx, 0, null, 'ground'),
              cosmeticPart('luh-festive-wreath', w.dx, w.lift, WIND, 'stake'),
            ]
          : [cosmeticPart('luh-festive-wreath', w.dx, w.lift, WIND)],
      ),
    })),
  },
} as const satisfies Partial<Record<CosmeticId, CosmeticArt>>;
/**
 * What land 2's world can wear (M8-14, rendered from `shop.equipped`): its own set and the starter set, which is worn
 * in every land (its sprites are in the `khortytsia` atlas, which land 2 loads). A banner swaps `LUH_BANNER`. Land 1's
 * set is not shown here.
 */
export const LUH_WORN = {
  'starter.rushnyk': KHORTYTSIA_COSMETIC_ART['starter.rushnyk'],
  'starter.banner': KHORTYTSIA_COSMETIC_ART['starter.banner'],
  ...LUH_COSMETIC_ART,
} as const satisfies Partial<Record<CosmeticId, CosmeticArt>>;
/** Land 2's Sich banner (the island gate II–IV, the flagpole III–IV): the one a worn banner cosmetic swaps. */
export const LUH_BANNER: SichBanner = 'luh-banner';
const VANE_LIFT = 30;
const CATTLE_GATE_LIFT = 16;

/** A tier's index in a six-tier table (tier I = 0). */
type TierIx = 0 | 1 | 2 | 3 | 4 | 5;
/** A farm/suburb building's six tier looks, each its own parts. */
const tiers6 = (look: (i: TierIx) => readonly TierPart[]): TierSprite['tiers'] => [
  { parts: look(0) },
  { parts: look(1) },
  { parts: look(2) },
  { parts: look(3) },
  { parts: look(4) },
  { parts: look(5) },
];
const TIER_STEM = ['t1', 't2', 't3', 't4', 't5', 't6'] as const;
const base = (id: LuhBuildingId, i: TierIx): TierPart => ({ sprite: `${id}.${TIER_STEM[i]}` });

/** Сінокіс on the field's plot (the scythes at its front edge). */
const HAYFIELD: TierSprite = { building: 'hayfield', x: 450, ground: 98, tiers: tiers6((i) => [base('hayfield', i)]) };
/** Зимівник з худобою on the mill's yard: grey cattle in the pen (a second from III), the gilt bell on the gate at VI. */
const CATTLE: TierSprite = {
  building: 'cattle',
  x: 270,
  ground: 124,
  tiers: tiers6((i) => {
    const gate = CATTLE_GATES[i] ?? 43;
    const cow = (v: 'a' | 'b', dx: number, dground: number, fps: number): TierPart => ({
      sprite: `luh-cow.${v}`,
      dx,
      dground,
      animate: { kind: 'cycle', frames: 4, fps },
    });
    return [
      base('cattle', i),
      cow('a', gate - 14, 6, 1.5),
      ...(i >= 2 ? [cow('b', gate - 34, 10, 1.1)] : []),
      ...(i === 5 ? [gilt('bell', gate, CATTLE_GATE_LIFT)] : []),
    ];
  }),
};
/** Борті on the apiary's plot: the bees at every board, by day. */
const BORT: TierSprite = {
  building: 'bort',
  x: 660,
  ground: 120,
  tiers: tiers6((i) => [base('bort', i), ...(BORT_BOARDS[i] ?? []).map(([dx, lift]) => bees(dx, lift))]),
};
/** Коптильня on the potter's yard: the smoke from its hole (a baked column), the gilt fish on the ridge at VI. */
const SMOKEHOUSE: TierSprite = {
  building: 'smokehouse',
  x: 292,
  ground: 240,
  tiers: tiers6((i) => {
    const [dx, lift] = SMOKEHOUSE_VENTS[i] ?? [0, 31];
    return [
      base('smokehouse', i),
      { sprite: 'luh-smoke', dx, lift, dground: 1, shadow: false, animate: { kind: 'cycle', frames: 12, fps: 6 } },
      ...(i === 5 ? [gilt('fish', dx + 14, lift - 4)] : []),
    ];
  }),
};
/** Очеретянка on the garden's plot. */
const REEDS: TierSprite = { building: 'reeds', x: 500, ground: 262, tiers: tiers6((i) => [base('reeds', i)]) };

/** Шинок на перевозі on the tavern's plot: its sign on the bank (a lantern at night), the gilt jug at VI. */
const FERRY: TierSprite = {
  building: 'ferry',
  x: 96,
  ground: 112,
  tiers: tiers6((i) => {
    const sign = FERRY_SIGNS[i] ?? -28;
    return [
      base('ferry', i),
      { sprite: 'ferry-sign', dx: sign, dground: 1, animate: { kind: 'cycle', frames: 4, fps: 'wind' } },
      ...(i === 5 ? [gilt('jug', sign + 14, 0, 2)] : []),
    ];
  }),
};
/** Рибний торг on the fair's plot: the gilt scales on the first stall at VI. */
const FISHMARKET: TierSprite = {
  building: 'fishmarket',
  x: 150,
  ground: 236,
  tiers: tiers6((i) => [base('fishmarket', i), ...(i === 5 ? [gilt('scales', FISHMARKET_SCALES[i] ?? -8, 12)] : [])]),
};
/** The fair day's garlands over the fish market by tier (M8-14): low, over the stall row, clear of the fish store. */
const GARLAND_DGROUND = -8;
const FISHMARKET_GARLANDS: TierSprite = {
  building: 'fishmarket',
  x: FISHMARKET.x,
  ground: FISHMARKET.ground,
  tiers: [
    { parts: [garland('fair-garland.low-short', 0, GARLAND_DGROUND)] },
    { parts: [garland('fair-garland.low-short', 2, GARLAND_DGROUND)] },
    { parts: [garland('fair-garland.low-short', 15, GARLAND_DGROUND)] },
    { parts: [garland('fair-garland.low-short', 15, GARLAND_DGROUND)] },
    { parts: [garland('fair-garland.low-long', 22, GARLAND_DGROUND)] },
    { parts: [garland('fair-garland.low-long', 22, GARLAND_DGROUND)] },
  ],
};
/** Човнярня on the smithy's plot: the boat vane on its canopy at V–VI. */
const BOATYARD: TierSprite = {
  building: 'boatyard',
  x: 300,
  ground: 214,
  tiers: tiers6((i) => [base('boatyard', i), ...(i >= 4 ? [gilt('boat', BOATYARD_VANES[i] ?? 0, VANE_LIFT)] : [])]),
};

/**
 * Near-camera clumps: tall grass, and land 1's tall reed clump (≈ 100 px) only where water lies in front — the Sich's
 * front channel (M5-21 Б3: on the dry near meadow it stood taller than a khata).
 */
const LUH_FOREGROUND = (xs: readonly number[], byWater = false): ZoneScene['foreground'] =>
  xs.map((x, i) => ({
    sprite: byWater && i % 4 === 2 ? 'plant.reeds' : 'plant.grass',
    x,
    ground: 377 + ((i * 5) % 5),
    amp: 1,
    phase: ((i * 37) % 10) / 10,
  }));

export const LUH_FARM: ZoneScene = {
  width: 768,
  rows: LUH_ROWS.map((r, i) => (i === 1 ? { ...r, head: { tile: 'protoka-end' as const } } : r)),
  fill: LUH_FILL,
  decals: [{ sprite: 'yard', x: 116, ground: 104 }],
  props: (
    [
      // The household's khata (land 1's, on the meadow), the willow at its yard's end.
      { sprite: 'khata.t1', x: 112, ground: 100 },
      willow(196, 106, 0.15),
      // Reed beds on the channel's near bank (low enough that their tops clear the water band).
      plavni('plavni.edge', 24, 74, 0.1),
      plavni('plavni.a', 384, 72, 0.5),
      // Clear of the net slots (LUH_NETS, 528–628): a bed at 560 hid the first net (M5-21 Б3).
      plavni('plavni.b', 460, 74, 0.8),
      plavni('plavni.a', 742, 73, 0.3),
      HAYFIELD,
      CATTLE,
      BORT,
      SMOKEHOUSE,
      REEDS,
      willow(44, 282, 0.6),
      willow(600, 300, 0.4),
      plavni('plavni.b', 700, 340, 0.2),
      // A fisherman's boat by the nets.
      { sprite: 'luh-boat', x: 640, ground: 60, shadow: false },
      // Floodplain life (M5-14 review C8): sedge on the channel's bank, irises in the front meadow, a fish rack.
      { sprite: 'luh-flora.sedge', x: 300, ground: 67 },
      { sprite: 'luh-flora.sedge', x: 504, ground: 68 },
      { sprite: 'luh-flora.iris', x: 236, ground: 318 },
      { sprite: 'luh-flora.iris', x: 520, ground: 326 },
      { sprite: 'luh-flora.rack', x: 704, ground: 210 },
    ] satisfies SceneProp[]
  ).map(inFlood),
  foreground: LUH_FOREGROUND([30, 70, 190, 330, 372, 470, 560, 660, 750]),
  // By the khata, on the channel's side.
  trees: [cherry(68, 98, 0.3)],
  paths: luhPaths(FARM_PATHS),
  puddles: [
    { x: 70, ground: 146, w: 14 },
    { x: 198, ground: 142, w: 12 },
    { x: 344, ground: 150, w: 9 },
    { x: 476, ground: 138, w: 8 },
    { x: 612, ground: 142, w: 13 },
    { x: 122, ground: 110, w: 8 },
  ],
  fireflies: { x0: 0, x1: 720, top: 40, bottom: 300 },
  groundHaze: true,
};

export const LUH_SUBURB: ZoneScene = {
  width: 384,
  rows: LUH_ROWS.map((r, i) => {
    const end = LUH_ENDS[i];
    return end ? { ...r, end } : r;
  }),
  fill: LUH_FILL,
  decals: [],
  props: (
    [
      { sprite: 'well', x: 214, ground: 108 },
      plavni('plavni.a', 250, 73, 0.6),
      FERRY,
      FISHMARKET,
      BOATYARD,
      willow(360, 106, 0.7),
      // A reed bed over the joint where the channel and the flood end by the Sich (M5-14 review).
      plavni('plavni.b', 366, 75, 0.45),
      { sprite: 'luh-flora.sedge', x: 118, ground: 67 },
      // A sedge tuft over the seam to the Sich's front (re-review): the rows end on caps, the tuft breaks the joint.
      { sprite: 'luh-flora.sedge', x: 382, ground: 372 },
      { sprite: 'luh-flora.iris', x: 64, ground: 306 },
      { sprite: 'luh-flora.iris', x: 296, ground: 330 },
    ] satisfies SceneProp[]
  ).map(inFlood),
  foreground: LUH_FOREGROUND([40, 190, 320]),
  paths: luhPaths(SUBURB_PATHS),
  fair: { garlands: FISHMARKET_GARLANDS, crowd: FAIR_CROWD },
  puddles: [
    { x: 40, ground: 144, w: 10 },
    { x: 205, ground: 150, w: 12 },
    { x: 118, ground: 232, w: 12 },
  ],
  fireflies: { x0: 0, x1: 384, top: 40, bottom: 300 },
  groundHaze: true,
};

/** Land 1's Sich stems drawn by the island's generators (`luh-` + stem: same geometry, reed and willow). */
const SICH_STEMS: ReadonlySet<string> = new Set([
  'gate',
  'church',
  'belfry',
  'kurin',
  'kurin-b',
  'kurin-c',
  'koshovyi',
  'cannon',
  'flagpole',
  'banner',
  'kazan',
  'campfire',
]);
function islandSprite(sprite: Prop['sprite']): Prop['sprite'] {
  const s: string = sprite;
  const luh = /^(palisade\.h[0-3]|wall-tower\.t[2-4]|brama\.t[24]|pokrova\.t[2-4]|treasury\.t[1-4])$/.test(s);
  if (!luh && !SICH_STEMS.has(s)) return sprite;
  // Every stem above has its `luh-` twin in the land's atlas (the Sich generators, `LUH_SICH`): the frame test holds it.
  return `luh-${s}` as Prop['sprite'];
}
const islandPart = <T extends { readonly sprite: Prop['sprite'] }>(p: T): T => ({
  ...p,
  sprite: islandSprite(p.sprite),
});
const islandLook = (look: TierLook): TierLook => ('parts' in look ? { parts: look.parts.map(islandPart) } : look);
function islandProp(p: SceneProp): SceneProp {
  if (!isTierSprite(p)) return islandPart(p);
  const [first, ...rest] = p.tiers;
  return { ...p, tiers: [{ parts: first.parts.map(islandPart) }, ...rest.map(islandLook)] };
}

/**
 * «Рибальські коші» (the land's own Sich building, `special`): the fishing camps on the maidan's east side, clear of
 * the drill block, the church, the treasury and the far kurins.
 */
const KOSHI: TierSprite = {
  building: 'special',
  x: 480,
  ground: 120,
  tiers: [
    { parts: [{ sprite: 'koshi.t1' }] },
    { parts: [{ sprite: 'koshi.t2' }] },
    { parts: [{ sprite: 'koshi.t3' }] },
    { parts: [{ sprite: 'koshi.t4' }] },
  ],
};

/** An empty Sich plot's ground on the island: its sand for land 1's grass, the floodplain's meadow for the meadow. */
const ISLAND_ALT: Readonly<Partial<Record<GroundRow['tile'], GroundRow['tile']>>> = {
  grass: 'island',
  meadow: 'luh-meadow',
};

/**
 * The island Sich: land 1's Sich plan (its walls, church, kurins, maidan, treasury — the same tiers and places, so the
 * path graph, the drill, the guards and the raid route fit) in the island's material, on land 1's rampart, moat and
 * maidan bands, the floodplain's ground in front. The watchtower is land 1's own building: here a wall tower stands on
 * the corner with the walls, and the koshi are the special building. No steppe plants (the island's edge is sedge).
 */
export const LUH_SICH: ZoneScene = {
  ...KHORTYTSIA_SICH,
  rows: [
    ...KHORTYTSIA_SICH.rows
      .filter((r) => r.top < 320)
      .map((r): GroundRow => (r.alt === undefined ? r : { ...r, alt: ISLAND_ALT[r.alt] ?? r.alt })),
    // The isle's shore and a channel in front (M5-14 review): water lies between the viewer and the Sich.
    { tile: 'island-shore', top: 320, h: 32, head: { tile: 'island-shore-head' } },
    {
      tile: 'protoka',
      top: 352,
      h: 32,
      // Its silted head by the suburb (mirrored at the world's right end); drowned, a half-round end in the flood.
      head: { tile: 'protoka-end', dry: 'luh', flood: 'flood-cap', floodFlip: true },
      end: { tile: 'protoka-end', flip: true, dry: 'luh', flood: 'flood-cap' },
    },
  ],
  fill: LUH_FILL,
  props: [
    ...KHORTYTSIA_SICH.props
      .filter((p) => isTierSprite(p) || !/^(kovyla|sorrel)\./.test(p.sprite))
      .flatMap((p) => (isTierSprite(p) && p.building === 'special' ? [] : [islandProp(p)])),
    { sprite: 'luh-wall-tower.t2', x: 62, ground: 37, plot: { building: 'walls', from: 1 } },
    KOSHI,
    // Reeds at the front channel's far corner only (M5-14 review); its near end by the suburb is the silted head's own
    // reed clump (a reed bed there stood on the zone seam as a dark post, re-review).
    plavni('plavni.a', 752, 375, 0.65),
  ],
  paths: luhPaths(SICH_PATHS),
  foreground: LUH_FOREGROUND([24, 250, 520, 700], true),
};

/** Where the channel's net slots stand (world px): on the farm's second screen, by the hay meadow and the bort oaks. */
export const LUH_NETS = [
  { x: 528, ground: 60 },
  { x: 588, ground: 58 },
] as const;

/**
 * Великий Луг (plan M5-14): farm (0–768) → suburb (768–1152) → the island Sich (1152–1920). The far water runs behind
 * the farm and the suburb and tapers out at the Sich's edge; the nets stand on the channel.
 */
export const LUH_WORLD: WorldLayout = composeWorld(
  {
    river: {
      x0: 0,
      x1: LUH_FARM.width + LUH_SUBURB.width,
      rows: LUH_RIVER_ROWS,
      taper: 2 * LUH_RIVER_ROWS,
      shore: 'luh-bank',
    },
    links: KHORTYTSIA_LINKS,
    agents: KHORTYTSIA_AGENTS,
    raid: KHORTYTSIA_RAID,
    farPlanes: LUH_FAR_PLANES,
    nets: LUH_NETS,
  },
  [
    { id: 'farm', scene: LUH_FARM },
    { id: 'suburb', scene: LUH_SUBURB },
    { id: 'sich', scene: LUH_SICH },
  ],
);
