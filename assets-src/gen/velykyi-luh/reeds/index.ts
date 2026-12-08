// Очеретянка, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): the reed-cutters' yard — the
// floodplain's reed cut in winter, tied in sheaves and stood in cones (копи) to dry, then stacked and sold for roofs
// and walls. I two cones; II three and a drying rail with sheaves leaning on it; III the cutters' shed (повітка) —
// walls of upright reed bundles tied with willow, a reed roof, a dark doorway; IV a long stack (скирта) of bundles
// laid butt-out; V the shed longer and a second rail; VI a gilt-tied sheaf (сніп) over the shed's door (the gold
// accent). No window: no `@emissive`. Ramps: reed, thatch, wood, ink, silt (+ gold at VI). 148×68, pivot at the
// yard's centre.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { composeOutlined } from '../../lib/recipes-farm.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import { reedCone, reedSheaf } from '../../lib/recipes-luh-yard.ts';
import { softenThatch } from '../../lib/recipes-suburb.ts';
import { thatchRoof } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 148;
const H = 68;
export const REEDS_GROUND = 64;
export const REEDS_PIVOT_X = 74;

interface Tier {
  /** Cones: offset, height. */
  readonly cones: readonly (readonly [number, number])[];
  /** Drying rails: left offset, width. */
  readonly rails?: readonly (readonly [number, number])[];
  /** The shed: wall span (offsets). */
  readonly shed?: readonly [number, number];
  /** The stack: left offset, length. */
  readonly stack?: readonly [number, number];
  readonly gilt?: boolean;
}

export const REEDS_TIERS: Readonly<Record<string, Tier>> = {
  t1: {
    cones: [
      [-8, 22],
      [8, 19],
    ],
  },
  t2: {
    cones: [
      [-26, 22],
      [-10, 19],
      [24, 21],
    ],
    rails: [[0, 18]],
  },
  t3: {
    cones: [
      [10, 22],
      [26, 19],
      [52, 21],
    ],
    rails: [[34, 14]],
    shed: [-46, -6],
  },
  t4: {
    cones: [
      [8, 22],
      [56, 21],
    ],
    rails: [[38, 14]],
    shed: [-48, -6],
    stack: [16, 22],
  },
  t5: {
    cones: [
      [10, 22],
      [62, 21],
    ],
    rails: [
      [42, 14],
      [-68, 14],
    ],
    shed: [-52, -2],
    stack: [18, 24],
  },
  t6: {
    cones: [
      [10, 22],
      [64, 21],
    ],
    rails: [
      [44, 14],
      [-70, 14],
    ],
    shed: [-54, -2],
    stack: [18, 26],
    gilt: true,
  },
};

const fallback: Tier = { cones: [] };

/** A drying rail: two forked posts and a pole 10 px up, sheaves leaning on it from the front. */
function rail(p: Plot, x: number, ground: number, w: number): void {
  for (const px of [x, x + w - 1]) {
    for (let y = ground - 11; y <= ground; y++) p.set(px, y, 'wood', px === x ? 4 : 2);
  }
  for (let c = x - 1; c <= x + w; c++) p.set(c, ground - 11, 'wood', 3);
  for (let c = x + 1; c < x + w - 2; c += 3) reedSheaf(p, c, ground, 16, -2, c % 2 === 0);
}

/** Walls of upright reed bundles (3-px columns: reed 2 lit, reed 1, reed 0), tied by two willow rows (wood 3). */
function reedWall(p: Plot, x: number, top: number, w: number, ground: number, key: string): void {
  const h = ground - top + 1;
  for (let c = 0; c < w; c++) {
    const col = c % 3;
    for (let r = 0; r < h; r++) {
      const y = top + r;
      const tie = r === Math.round(h / 3) || r === Math.round((2 * h) / 3);
      if (tie) {
        p.set(x + c, y, 'wood', col === 0 ? 4 : 3);
        continue;
      }
      const shadeRight = c > w - 4;
      const jitter = hashAt(c, r >> 2, key) < 0.15 ? -1 : 0;
      const shade = Math.max(0, (col === 0 ? 2 : col === 1 ? 1 : 0) + jitter - (shadeRight ? 1 : 0));
      p.set(x + c, y, 'reed', r < 2 ? 0 : shade);
    }
  }
}

/**
 * Скирта: a long stack of bundles laid butt-out (art-director M5-12). Each bundle is 5 px of cut stem ends — a
 * checker of light ends (thatch 3, thatch 4 on the top row) with dark centres (thatch 1) — split by a 1-px tie line
 * (wood 1) across its middle; reed 0 gaps between bundles; a thatch cap.
 */
function stack(p: Plot, x: number, ground: number, len: number): void {
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    const y = ground - r * 3;
    const inset = r === rows - 1 ? 2 : 0;
    for (let c = inset; c < len - inset; c++) {
      const cell = (c + (r % 2) * 3) % 6;
      for (let k = 0; k < 3; k++) {
        if (cell === 0) p.set(x + c, y - k, 'reed', 0);
        else if (cell === 3) p.set(x + c, y - k, 'wood', 1);
        else if ((c + k) % 2 === 0) p.set(x + c, y - k, 'thatch', k === 2 ? 4 : 3);
        else p.set(x + c, y - k, 'thatch', 1);
      }
    }
  }
  const top = ground - rows * 3;
  for (let c = 1; c < len - 1; c++) {
    p.set(x + c, top, 'thatch', c < len / 2 ? 4 : 3);
    p.set(x + c, top + 1, 'thatch', 2);
  }
  for (let c = 3; c < len - 3; c++) p.set(x + c, top - 1, 'thatch', c < len / 2 ? 3 : 2);
}

const reeds: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'reeds',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(REEDS_TIERS),
  layers: ['shadow'],
  anchor: { x: REEDS_PIVOT_X / W, y: (REEDS_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = REEDS_TIERS[v] ?? fallback;
    const key = `reeds.${v}`;
    const cx = REEDS_PIVOT_X;
    const g = REEDS_GROUND;
    const back = new Plot();
    for (const [dx, w] of t.rails ?? []) rail(back, cx + dx, g - 2, w);
    if (t.stack) stack(back, cx + t.stack[0], g - 3, t.stack[1]);
    const shed = new Plot();
    const roof = new Plot();
    if (t.shed) {
      const [s0, s1] = t.shed;
      const wallTop = g - 17;
      reedWall(shed, cx + s0, wallTop, s1 - s0, g, `${key}:wall`);
      // The doorway: dark, 7 × 12, two-thirds along.
      const dx = cx + s0 + Math.round((s1 - s0) * 0.62) - 3;
      for (let y = g - 11; y <= g; y++) for (let c = 0; c < 7; c++) shed.set(dx + c, y, 'ink', c === 0 ? 2 : 1);
      thatchRoof(roof, {
        seed: key,
        x: cx + s0 - 3,
        w: s1 - s0 + 6,
        top: wallTop - 3 - 18,
        lip: wallTop - 3,
        hipFoot: { left: 0.45, right: 0.9 },
      });
      softenThatch(roof);
      if (t.gilt === true) {
        // A sheaf tied with gilt cord over the doorway: reed stalks fanning up, a gold band, a gold 5 glint.
        for (let k = 0; k < 7; k++) {
          for (let c = -1; c <= 1; c++) shed.set(dx + 3 + c + (k > 4 ? c : 0), g - 13 - k, 'reed', c < 0 ? 2 : 1);
        }
        for (let c = -2; c <= 2; c++) shed.set(dx + 3 + c, g - 15, 'gold', c < 0 ? 4 : 3);
        shed.set(dx + 2, g - 15, 'gold', 5);
      }
    }
    const front = new Plot();
    // The cones' fanned tops without an outline (M5-13 review of M5-12).
    const tops = new Plot();
    for (const [dx, h] of t.cones) reedCone(front, cx + dx, g, h, tops);
    // Stubble of cut reed along the yard's front (its span): short butts (silt 2 / reed 0) every 2–3 px.
    const xs = [
      ...t.cones.flatMap(([dx]) => [dx - 8, dx + 8]),
      ...(t.rails ?? []).flatMap(([dx, w]) => [dx, dx + w]),
      ...(t.shed ?? []),
      ...(t.stack ? [t.stack[0], t.stack[0] + t.stack[1]] : []),
    ];
    for (
      let x = cx + Math.min(...xs) - 4;
      x < cx + Math.max(...xs) + 4;
      x += 2 + Math.floor(hashAt(x, 0, `${key}:stubble`) * 2)
    ) {
      if (hashAt(x, 1, `${key}:stubble`) < 0.5) continue;
      front.set(x, g, 'reed', 0);
      front.set(x, g - 1, 'silt', 2);
    }
    composeOutlined(
      buffer,
      [back.part(1, 1), shed.part(2, 2), roof.part(3, 3), front.part(4, 4), tops.part(5, 5)],
      rampSize,
      {
        drop: 1,
        outlineParts: [1, 3, 4],
      },
    );
    if (!layers.shadow) return;
    for (const [dx, h] of t.cones) {
      castShadow(layers.shadow, { x0: cx + dx, x1: cx + dx + 7, groundY: g, reach: Math.round(h / 2), depth: 4 });
    }
    if (t.shed) castShadow(layers.shadow, { x0: cx + t.shed[0] + 20, x1: cx + t.shed[1] + 1, groundY: g });
  },
};

export default reeds;
