// What a cap is not enough for in the winter sheet (index.ts): the farm's plots (stubble, the garden dug over, the
// apiary without its flowers), the bare oak and willow, the dry plants by the camera.
import apiaryHost, { APIARY_GROUND, APIARY_PIVOT_X, APIARY_TIERS } from '../khortytsia/apiary/index.ts';
import fieldHost, { FIELD_GROUND, FIELD_PIVOT_X, FIELD_TIERS } from '../khortytsia/field/index.ts';
import gardenHost, { GARDEN_GROUND, GARDEN_PIVOT_X, GARDEN_TIERS } from '../khortytsia/garden/index.ts';
import oakHost, { OAK_GROUND } from '../khortytsia/oak/index.ts';
import plantHost, { PLANT_GROUND } from '../khortytsia/plant/index.ts';
import willowHost, { WILLOW_GROUND } from '../khortytsia/willow/index.ts';
import { castShadow, compose } from '../lib/passes.ts';
import { Plot } from '../lib/plot.ts';
import { rand2, seedOf } from '../lib/noise.ts';
import { bench as benchRecipe, composeOutlined, holubets, post, postTie, shelter } from '../lib/recipes-farm.ts';
import cherryHost, { CHERRY_GROUND, cherrySway, cherryTrunk } from '../orchard/cherry/index.ts';
import { footProfile, lean, SWAY_SHIFTS, swayed, tallGrass, trunk } from '../lib/recipes-plants.ts';
import { bareLimbs, remap, seasonal, snowCap, type RemapTable, type SeasonFrame } from '../lib/recipes-season.ts';
import { seededRng } from '../lib/rng.ts';
import type { SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'khortytsia-winter';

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

/** The cherry bare: short whippy limbs to the summer crown's width, snow on the lower ones. */
const cherry = redrawn(
  cherryHost,
  () => undefined,
  (frame) => {
    const shift = SWAY_SHIFTS[frame.params.frame] ?? 0;
    const wood = new Plot();
    cherryTrunk(wood);
    const limbs = new Plot();
    bareLimbs(
      limbs,
      [
        { x: 19, y: 32, heading: 2, length: 9, width: 3, forks: 2 },
        { x: 20, y: 31, heading: 4, length: 9, width: 2, forks: 2 },
        { x: 21, y: 31, heading: 6, length: 9, width: 2, forks: 2 },
        { x: 22, y: 32, heading: 9, length: 9, width: 3, forks: 2 },
      ],
      'winter-cherry',
    );
    composeBare(frame, wood, swayed(limbs, shift, cherrySway));
    const shadow = frame.params.layers.shadow;
    if (shadow) castShadow(shadow, { x0: 19, x1: 24, groundY: CHERRY_GROUND, reach: 6, depth: 3 });
  },
  { layers: true },
);

// ── by the camera ────────────────────────────────────────────────────────────────────────────────────────────

/** The summer's grass, frozen and dry to the root. */
const DRY_GRASS: RemapTable = {
  grass: [
    ['thatch', 1],
    ['thatch', 1],
    ['thatch', 1],
    ['thatch', 2],
    ['thatch', 3],
    ['thatch', 3],
  ],
};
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
    remap(buffer, DRY_GRASS);
  },
  { variants: ['grass'] },
);
/** The near reeds: last summer's stand, dry to the root; a lick of snow on every cattail. */
const plantReeds = seasonal(
  plantHost,
  ATLAS,
  ({ buffer }) => {
    remap(buffer, DRY_GRASS);
    for (let x = 0; x < buffer.width; x++) {
      // Upwards, so that each px still sees what stood over it.
      for (let y = buffer.height - 1; y > 0; y--) {
        if (buffer.get(x, y).ramp !== 'earth' || buffer.get(x, y - 1).ramp === 'earth') continue;
        buffer.set(x, y, { ramp: 'plaster', shade: 5 });
      }
    }
  },
  { variants: ['reeds'] },
);
/** One generator per id (generator-ids.test): both near plants go through it, by variant. */
const plant: SpriteGenerator = {
  ...plantGrass,
  variants: ['grass', 'reeds'],
  generate(rng, params) {
    (params.variant === 'reeds' ? plantReeds : plantGrass).generate(rng, params);
  },
};

export const plotsAndPlants: readonly SpriteGenerator[] = [field, garden, apiary, oak, willow, cherry, plant];
