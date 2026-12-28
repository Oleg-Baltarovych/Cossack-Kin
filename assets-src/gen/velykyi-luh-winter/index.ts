// Великий Луг узимку (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md): the winter sheet of land 2,
// like `khortytsia-winter` (its header): `winter-<summer frame>`, loaded only while the season is winter, together with
// land 1's winter sheet, whose pieces this land uses too. The Луг's water does not freeze (the level and the flood are
// its mechanic): a tile with water in it gets a `winter-over-*` frame, the snow on its banks to lie over the summer tile
// (gen-winter.test), and so do land 1's rampart and ditch in the island Sich.
import bortSummer, { bortGrove } from '../velykyi-luh/bort/index.ts';
import boatyard from '../velykyi-luh/boatyard/index.ts';
import cattle from '../velykyi-luh/cattle/index.ts';
import ferry from '../velykyi-luh/ferry/index.ts';
import fishmarket from '../velykyi-luh/fishmarket/index.ts';
import flood from '../velykyi-luh/flood/index.ts';
import hayfield from '../velykyi-luh/hayfield/index.ts';
import koshi from '../velykyi-luh/koshi/index.ts';
import luhBank from '../velykyi-luh/luh-bank/index.ts';
import luhBelfry from '../velykyi-luh/luh-belfry/index.ts';
import luhBrama from '../velykyi-luh/luh-brama/index.ts';
import luhCannon from '../velykyi-luh/luh-cannon/index.ts';
import luhChurch from '../velykyi-luh/luh-church/index.ts';
import luhFlora from '../velykyi-luh/luh-flora/index.ts';
import luhGate from '../velykyi-luh/luh-gate/index.ts';
import luhGround from '../velykyi-luh/luh-ground/index.ts';
import luhKoshovyi from '../velykyi-luh/luh-koshovyi/index.ts';
import luhKurin from '../velykyi-luh/luh-kurin/index.ts';
import luhKurinB from '../velykyi-luh/luh-kurin-b/index.ts';
import luhKurinC from '../velykyi-luh/luh-kurin-c/index.ts';
import luhPalisade from '../velykyi-luh/luh-palisade/index.ts';
import luhPokrova from '../velykyi-luh/luh-pokrova/index.ts';
import luhTreasury from '../velykyi-luh/luh-treasury/index.ts';
import luhWallTower from '../velykyi-luh/luh-wall-tower/index.ts';
import { pollardWillow } from '../velykyi-luh/luh-willow/index.ts';
import plavni from '../velykyi-luh/plavni/index.ts';
import protoka from '../velykyi-luh/protoka/index.ts';
import protokaEnd from '../velykyi-luh/protoka-end/index.ts';
import reeds from '../velykyi-luh/reeds/index.ts';
import smokehouse from '../velykyi-luh/smokehouse/index.ts';
import { CAPS, cappedCellar, cappedPalisade, throughGate, withered } from '../khortytsia-winter/caps.ts';
import { openWater, winterGround } from '../khortytsia-winter/ground.ts';
import type { IndexBuffer } from '../lib/buffer.ts';
import { rand2, seedOf } from '../lib/noise.ts';
import {
  overWater,
  remap,
  seasonal,
  snowCap,
  type CapSpec,
  type GroundSpec,
  type SeasonFrame,
} from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'velykyi-luh-winter';

/** The island's Sich keeps land 1's geometry, so land 1's cap tables (`luh-` dropped); the yards need none. */
const capSpec = (host: string, stem: string): CapSpec | undefined => {
  const twin = (s: string): string => s.replace(/^luh-/, '');
  return CAPS[twin(stem)] ?? CAPS[twin(host)];
};

const capped = (host: SpriteGenerator, green: (buf: IndexBuffer) => void = withered): SpriteGenerator =>
  seasonal(host, ATLAS, ({ buffer, stem }) => {
    green(buffer);
    snowCap(buffer, stem, capSpec(host.id, stem));
  });

// ── ground ───────────────────────────────────────────────────────────────────────────────────────────────────

const GROUND_SPECS: Readonly<Record<string, GroundSpec>> = {
  meadow: { base: 3 },
  sedge: { marsh: true },
  'sedge-edge': { marsh: true },
  'sedge-edge-b': { marsh: true },
  'sedge-end': { marsh: true },
  'sedge-edge-end': { marsh: true },
  island: { earth: 'trodden', wear: -0.06 },
  'island-b': { earth: 'trodden', wear: 0.06 },
  'island-edge': { earth: 'trodden' },
  // Nobody treads the shore: a few thin bare streaks. A trodden patch there is a stamp where one variant comes up in a row.
  'island-shore': { earth: 'shore' },
  'island-shore-b': { earth: 'shore' },
  'island-shore-c': { earth: 'shore' },
  'island-shore-head': { earth: 'shore' },
};
const turnLand = (f: SeasonFrame): void => {
  winterGround(f, GROUND_SPECS[f.stem.replace('luh-ground.', '')] ?? {}, false);
  if (f.stem.startsWith('luh-ground.island-shore')) snowedLip(f.buffer, f.stem);
};
/** The wet foot of the island's bank stays a dark line; 2–4 px of snow break it every 10–20 px. */
function snowedLip(buf: IndexBuffer, key: string): void {
  const s = seedOf(`${key}:lip`);
  const y = buf.height - 1;
  for (let x = Math.floor(rand2(0, 0, s) * 8), i = 1; x < buf.width; i++) {
    const run = 2 + Math.floor(rand2(i, 1, s) * 3);
    for (let c = x; c < Math.min(buf.width, x + run); c++) {
      if (buf.get(c, y).ramp === 'silt') buf.set(c, y, { ramp: 'stone', shade: 5 });
    }
    x += run + 10 + Math.floor(rand2(i, 2, s) * 11);
  }
}
const land = (host: SpriteGenerator, variants: readonly string[]): SpriteGenerator =>
  seasonal(host, ATLAS, turnLand, { variants });
/** Tiles with water in them: only their banks get snow, laid over the summer tile. */
const shores = (host: SpriteGenerator, variants: readonly string[]): SpriteGenerator =>
  overWater(host, ATLAS, turnLand, variants);
/** The meadow path has puddles. */
const wetGround = (stem: string): boolean => stem.startsWith('path');

// ── reeds, trees ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Standing reed in winter: straw to the root (thatch 0–3), snow on the plumes and cattails. A quarter of the stalks are
 * duller, decided per 2-px column, so stalks stay whole.
 */
function dryReed(buf: IndexBuffer, key: string): void {
  const s = seedOf(`${key}:dry`);
  for (let x = 0; x < buf.width; x++) {
    const dull = rand2(x >> 1, 0, s) < 0.25;
    let top = true;
    for (let y = 0; y < buf.height; y++) {
      const px = buf.get(x, y);
      if (px.ramp === null) {
        top = true;
        continue;
      }
      if (px.ramp === 'reed') {
        const straw = px.shade === 0 ? 0 : px.shade >= 2 ? 3 : 2;
        buf.set(x, y, { ...px, ramp: 'thatch', shade: dull ? Math.min(1, straw) : straw });
      }
      const tuft = px.ramp === 'thatch' || px.ramp === 'earth';
      if (top && tuft && y < buf.height - 10) buf.set(x, y, { ramp: 'plaster', shade: 5 });
      top = false;
    }
  }
}

const plavniWinter = seasonal(plavni, ATLAS, ({ buffer, stem }) => {
  withered(buffer);
  dryReed(buffer, stem);
});
/** Osier shoots without a leaf: reddish bark (wood 2–3) in the light, thatch 1 in the shade; snow on the head. */
const willow = seasonal(pollardWillow(true), ATLAS, ({ buffer, params }) => {
  remap(buffer, {
    reed: [
      ['wood', 1],
      ['wood', 2],
      ['thatch', 2],
    ],
  });
  for (let x = 0; x < buffer.width; x++) {
    let y = 34;
    while (y < buffer.height && !(buffer.get(x, y).ramp === 'wood' && buffer.get(x, y).partId === 1)) y++;
    if (y > 46) continue;
    buffer.set(x, y, { ramp: 'plaster', shade: x < buffer.width / 2 ? 5 : 4 });
    if (x % 3 !== 0 && params.anim === 'idle' && buffer.get(x, y + 1).ramp === 'wood') {
      buffer.set(x, y + 1, { ramp: 'plaster', shade: 3 });
    }
  }
});

const bort = {
  ...seasonal(
    bortGrove(null),
    ATLAS,
    ({ buffer, stem }) => {
      withered(buffer);
      snowCap(buffer, stem);
    },
    { layers: true },
  ),
  variants: bortSummer.variants ?? [],
};

/** The hay meadow: its strip (part 1) lies under snow with the stubble standing through, the stacks are capped. */
const hay = seasonal(hayfield, ATLAS, ({ buffer, stem }) => {
  const s = seedOf(`${stem}:stubble`);
  withered(buffer);
  for (let y = 0; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) {
      const px = buffer.get(x, y);
      if (px.ramp === null || px.partId !== 1) continue;
      const above = y > 0 && buffer.get(x, y - 1).ramp !== null;
      if (!above && rand2(x >> 1, 0, s) < 0.5) continue;
      if (px.ramp === 'reed') buffer.set(x, y, { ...px, ramp: 'thatch', shade: 2 });
      if (rand2(x >> 1, y, s + 1) < 0.72) {
        buffer.set(x, y, { ramp: 'stone', shade: rand2(x >> 3, y >> 1, s + 2) < 0.35 ? 6 : 5, partId: 1 });
      }
    }
  }
  // The stacks' green flecks are straw by now.
  remap(buffer, { reed: [['thatch', 1]] });
  snowCap(buffer, stem);
});

const generators: SpriteGenerator[] = [
  hay,
  land(
    luhGround,
    (luhGround.variants ?? []).filter((v) => !wetGround(v)),
  ),
  shores(luhGround, (luhGround.variants ?? []).filter(wetGround)),
  shores(luhBank, luhBank.variants ?? []),
  shores(protoka, ['low', 'mid', 'high']),
  shores(protokaEnd, ['low', 'mid', 'high']),
  shores(flood, ['lip', 'edge-end', 'sheet-end', 'lip-end', 'cap']),
  ...openWater(ATLAS),
  plavniWinter,
  willow,
  bort,
  seasonal(
    luhFlora,
    ATLAS,
    ({ buffer, stem }) => {
      withered(buffer);
      dryReed(buffer, stem);
      snowCap(buffer, stem);
    },
    { variants: ['sedge', 'rack'] },
  ),
  cappedPalisade(luhPalisade, ATLAS),
  capped(luhGate, throughGate),
  capped(luhBrama, throughGate),
  cappedCellar(luhTreasury, ATLAS),
  // Cut reed, walls and sheaves: dry through; elsewhere the grey-green of a reed roof stays.
  capped(reeds, (buffer) => {
    withered(buffer);
    remap(buffer, {
      reed: [
        ['thatch', 0],
        ['thatch', 2],
        ['thatch', 3],
      ],
    });
  }),
  ...[
    boatyard,
    cattle,
    ferry,
    fishmarket,
    koshi,
    luhBelfry,
    luhCannon,
    luhChurch,
    luhKoshovyi,
    luhKurin,
    luhKurinB,
    luhKurinC,
    luhPokrova,
    luhWallTower,
    smokehouse,
  ].map((host) => capped(host)),
];

export default generators;
