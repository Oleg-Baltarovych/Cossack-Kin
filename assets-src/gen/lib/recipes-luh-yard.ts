// Pixel recipes, set 9: the yards of Великий Луг — land 2's buildings (plan M5-12, SPEC §3.7 «Будівлі (Q1)»,
// ART-BIBLE §5–6). A whitewashed house under a reed roof in the khata's 3/4 view (the land-1 tavern's build, shared
// by the zymivnyk, the smokehouse, the boatyard, the ferry inn and the fish store), a silt pryzba (мул instead of the
// land-1 earth band: the floodplain's clay), and the props of the floodplain trades: hay, cut reed, drying racks with
// fish, boats on trestles, a lantern. Every builder plots exact ramp steps per px (light baked top-left), so parts
// are composed with the light and AO passes off. Randomness only from position hashes (`hashAt`); no trig.
// Land ramps (palettes/velykyi-luh.json) work only in the `velykyi-luh` atlas: reed 0–2, silt 0–2.
import type { IndexBuffer } from './buffer.ts';
import { compose, type RampSize } from './passes.ts';
import { hashAt } from './recipes-luh.ts';
import { weatheredReed } from './sich-material.ts';
import { Plot } from './plot.ts';
import { eaveAO, rushnyk, sideWall, thatchRoof, whitewashWall, WINDOW, windowRecipe, type Rect } from './recipes.ts';
import { daubChimney, plankDoor, softenThatch } from './recipes-suburb.ts';

// ── house ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Side wall under the right hip (as the land-1 khata and tavern). */
export const HOUSE_SIDE = 9;
export const DOOR = { w: 7, h: 13 } as const;

export interface HouseSpec {
  readonly seed: string;
  /** Wall span: first column and exclusive end (the side wall is the last HOUSE_SIDE columns). */
  readonly x0: number;
  readonly x1: number;
  /** Ground row (the wall's last row). */
  readonly ground: number;
  readonly wallH: number;
  /** Roof height above the eave lip. */
  readonly rise: number;
  readonly windows: number;
  /** Door centre as a share of the front face (default 0.62); `null` = no door. */
  readonly door?: number | null;
  /** Chimney height through the ridge (from III). */
  readonly chimney?: number;
  /** A рушник over the first window (from III). */
  readonly rushnyk?: boolean;
  /** Plank porch (ґанок) over the door on two posts; `carved` adds crimson notches (from IV). */
  readonly porch?: boolean;
  readonly carved?: boolean;
  /** Петриківка berries under the eaves (VI). */
  readonly painted?: boolean;
  /** The silt pryzba (default true; off where the yard needs the ramp elsewhere). */
  readonly pryzba?: boolean;
}

export interface House {
  readonly body: Plot;
  readonly glow: Plot;
  readonly roof: Plot;
  readonly flue: Plot;
  readonly porch: Plot;
  readonly door: Rect | null;
  readonly windows: readonly Rect[];
  readonly wallTop: number;
  readonly lip: number;
  /** Ridge ends (first row of the roof). */
  readonly ridgeX0: number;
  readonly ridgeX1: number;
  /** The chimney's mouth (its middle column, top row), when it has one. */
  readonly vent: { readonly x: number; readonly y: number } | null;
}

/**
 * A whitewashed house under a hipped reed roof (the land-1 tavern's recipe): lit front face, shaded side wall under
 * the right hip, windows with an `@emissive` glass mask, a plank door, a silt pryzba along the front (the floodplain's
 * clay); III a рушник and the chimney, IV a porch with carved posts, VI a painted band. The whitewash keeps the
 * tavern's night-safe remap (no plaster 6 on the wall), the roof the suburb's soft thatch (≤ 4).
 */
export function house(spec: HouseSpec): House {
  const { seed, x0, x1, ground: g } = spec;
  const frontW = x1 - x0 - HOUSE_SIDE;
  const wallTop = g - spec.wallH + 1;
  const lip = wallTop - 3;
  const doorShare = spec.door === undefined ? 0.62 : spec.door;
  const door: Rect | null =
    doorShare === null
      ? null
      : { x: x0 + Math.round(frontW * doorShare) - Math.floor(DOOR.w / 2), y: g - DOOR.h + 1, w: DOOR.w, h: DOOR.h };
  const winY = wallTop + 4;
  const slots = Array.from(
    { length: spec.windows + 1 },
    (_, i) => x0 + Math.round(((i + 0.5) * frontW) / (spec.windows + 1)),
  );
  const windows: Rect[] = slots
    .map((sx) => sx - Math.floor(WINDOW.w / 2))
    .filter((wx) => wx >= x0 + 2 && wx + WINDOW.w <= x0 + frontW - 2)
    .filter((wx) => door === null || wx + WINDOW.w + 2 <= door.x || wx >= door.x + door.w + 2)
    .slice(0, spec.windows)
    .map((wx) => ({ x: wx, y: winY, w: WINDOW.w, h: WINDOW.h + 1 }));

  const body = new Plot();
  const glow = new Plot();
  whitewashWall(body, {
    seed,
    x: x0,
    y: wallTop,
    w: frontW,
    h: g - wallTop + 1,
    avoid: door ? [...windows, door] : windows,
    aoRows: 2,
    clay: false,
    shadeEdge: false,
  });
  eaveAO(body, x0, x0 + frontW, wallTop);
  sideWall(body, { x: x0 + frontW, y: wallTop, w: HOUSE_SIDE, h: g - wallTop + 1 });
  for (const win of windows) windowRecipe(body, glow, win.x, win.y);
  if (door) plankDoor(body, door.x, door.y, door.w, door.h);
  const first = windows[0];
  if (spec.rushnyk === true && first) rushnyk(body, first);
  if (spec.painted === true) {
    for (let x = x0 + 2; x < x0 + frontW - 2; x += 4) {
      body.set(x, wallTop + 2, 'crimson', 3);
      body.set(x + 1, wallTop + 2, 'crimson', 2);
      body.set(x + 2, wallTop + 3, 'wood', 1);
    }
  }
  // Whitewash night remap (the tavern's, art-director M2-08/M2-29): no plaster 6, no plaster 0.
  const REMAP = [1, 1, 2, 3, 4, 5, 5] as const;
  for (const [key, px] of body.px) {
    if (px.ramp === 'plaster') body.px.set(key, { ...px, shade: REMAP[px.shade] ?? px.shade });
  }
  // Silt pryzba along the front and the side: a lit top row, the clay body, the door left clear.
  for (let x = x0 - 1; x < x1 && spec.pryzba !== false; x++) {
    if (door && x >= door.x && x < door.x + door.w) continue;
    const side = x >= x0 + frontW;
    body.set(x, g - 2, 'silt', side ? 1 : 2);
    body.set(x, g - 1, 'silt', side ? 0 : 1);
    body.set(x, g, 'silt', side || hashAt(x, g, `${seed}:pryzba`) < 0.3 ? 0 : 1);
  }

  const roof = new Plot();
  const info = thatchRoof(roof, {
    seed,
    x: x0 - 3,
    w: x1 - x0 + 6,
    top: lip - spec.rise,
    lip,
    hipFoot: { left: 0.45, right: 0.9 },
  });
  softenThatch(roof);
  const flue = new Plot();
  let vent: House['vent'] = null;
  if (spec.chimney !== undefined) {
    const cx = info.ridgeX1 - 10;
    const top = lip - spec.rise - spec.chimney + 7;
    daubChimney(flue, cx, top, spec.chimney);
    vent = { x: cx + 1, y: top };
  }

  const porch = new Plot();
  if (spec.porch === true && door) {
    const p0 = door.x - 3;
    const p1 = door.x + door.w + 2;
    for (const px of [p0, p1 - 1]) {
      for (let y = door.y - 3; y <= g; y++) {
        const notch = spec.carved === true && (y - door.y) % 3 === 1;
        porch.set(px, y, notch ? 'crimson' : 'wood', notch ? 3 : px === p0 ? 4 : 2);
      }
    }
    const half = Math.ceil((p1 - p0) / 2);
    for (let k = 0; k <= half + 1; k++) {
      const y = door.y - 4 - Math.max(0, half - k);
      porch.set(p0 - 1 + k, y, 'wood', 4);
      porch.set(p1 - k, y, 'wood', 2);
      porch.set(p0 - 1 + k, y + 1, 'wood', 1);
      porch.set(p1 - k, y + 1, 'wood', 1);
    }
  }
  return {
    body,
    glow,
    roof,
    flue,
    porch,
    door,
    windows,
    wallTop,
    lip,
    ridgeX0: info.ridgeX0,
    ridgeX1: info.ridgeX1,
    vent,
  };
}

/**
 * Composes a yard around its house, back to front: `back` (fences, sheds behind), `side` (lean-tos against the house),
 * the house (body with its window glow, roof, chimney, porch), `front` (props before the wall); `glow` adds lights of
 * the yard's own props (a lantern, a firebox) to the `@emissive` mask; `bare` last. Outer outline on everything but the
 * walls and `bare`.
 */
export function composeYard(
  buffer: IndexBuffer,
  rampSize: RampSize,
  emissive: IndexBuffer | undefined,
  h: House,
  plots: {
    readonly back?: Plot;
    readonly side?: Plot;
    readonly front?: Plot;
    readonly glow?: Plot;
    /** Cloth and small accents drawn last without an outline (a pennant: its outline would add 2 dark crimsons). */
    readonly bare?: Plot;
  },
): void {
  const back = plots.back ?? new Plot();
  const front = plots.front ?? new Plot();
  const glow = plots.glow ?? new Plot();
  compose(
    buffer,
    [
      back.part(6, 6, glow),
      (plots.side ?? new Plot()).part(3, 3, glow),
      h.body.part(2, 2, mergeGlow(h.glow, glow)),
      h.roof.part(1, 1),
      h.flue.part(5, 5),
      h.porch.part(4, 4),
      front.part(7, 7, glow),
      (plots.bare ?? new Plot()).part(8, 8, glow),
    ],
    rampSize,
    {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', parts: [1, 3, 4, 6, 7] },
      selective: { lit: 'vanish' },
      ...(emissive ? { emissive } : {}),
    },
  );
}

function mergeGlow(a: Plot, b: Plot): Plot {
  const out = new Plot();
  for (const plot of [a, b]) for (const [key, px] of plot.px) out.px.set(key, px);
  return out;
}

/**
 * Re-thatches a plot's straw in weathered reed (art-director M5-12: the boatyard's and the market's roofs, so the
 * suburb's shells differ; M5-13: a step warmer, grey-tan not moss — the island's one reed material, the same as the
 * Sich's roofs, `weatheredReed`). The yard drops thatch for reed (silt it has already).
 */
export function toReed(plot: Plot): void {
  weatheredReed(plot);
}

// ── reed and hay ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A lean-to or shed roof of reed bundles from (`x0`, `yTop`) down to (`x1`, `yTop + drop`), `rows` thick (≥ 3):
 * strands of thatch 4/3 on the lit top, thatch 3/2 below, a thatch 1 hem, and a dark (ink 1) shadow row under it.
 */
export function reedLeanTo(plot: Plot, x0: number, x1: number, yTop: number, drop: number, rows = 3): void {
  for (let x = x0; x <= x1; x++) {
    const y = yTop + Math.floor(((x - x0) * drop) / Math.max(1, x1 - x0));
    for (let r = 0; r < rows; r++) {
      const strand = (x - x0 + r) % 4 === 0;
      let shade = r === 0 ? (strand ? 3 : 4) : r < rows - 2 ? (strand ? 2 : 3) : 2;
      if (r === rows - 1) shade = 1;
      plot.set(x, y + r, 'thatch', shade);
    }
    plot.set(x, y + rows, 'ink', 1);
  }
}

/** Half-width share at height share `t`: a cock bulges low and rounds over; a tall stack swells to a third, then tapers. */
function haySpan(t: number, tall: boolean): number {
  if (!tall) return t < 0.45 ? 1 : 1 - ((t - 0.45) / 0.55) * ((t - 0.45) / 0.55) * 0.85;
  if (t < 0.3) return 0.86 + t * 0.46;
  const u = (t - 0.3) / 0.7;
  return 1 - u * u * 0.9;
}

/**
 * Копиця сіна: a rounded haycock `w` wide, `h` tall — fresh hay thatch 4 lit left / 3 / 2 shaded right, a few green
 * strands (reed 2) of the meadow in it unless `green` is off, a dark foot (thatch 1), a twist on top.
 */
export function haycock(plot: Plot, cx: number, ground: number, w: number, h: number, key: string, green = true): void {
  const tall = h > w;
  for (let k = 0; k < h; k++) {
    const t = k / h;
    const half = Math.max(1, Math.round((w / 2) * haySpan(t, tall)));
    for (let dx = -half; dx <= half; dx++) {
      const u = (dx + half) / (2 * half);
      let shade = u < 0.35 ? 4 : u < 0.7 ? 3 : 2;
      if (k === 0) shade = u < 0.5 ? 2 : 1;
      const strand = hashAt(cx + dx, ground - k, key);
      if (green && k > 0 && strand < 0.08) plot.set(cx + dx, ground - k, 'reed', 2);
      else plot.set(cx + dx, ground - k, 'thatch', strand > 0.9 && shade > 2 ? shade - 1 : shade);
    }
  }
  plot.set(cx, ground - h, 'thatch', 3);
  plot.set(cx - 1, ground - h - 1, 'thatch', 4);
}

/**
 * Стіг: a tall haystack on a pole (стожар) — a haycock `w` × `h` with the pole sticking out 4 px, two weight poles
 * (wood) crossing over its top.
 */
export function haystack(
  plot: Plot,
  cx: number,
  ground: number,
  w: number,
  h: number,
  key: string,
  green = true,
): void {
  haycock(plot, cx, ground, w, h, key, green);
  for (let k = 0; k < 5; k++) plot.set(cx, ground - h - k, 'wood', k === 4 ? 4 : 3);
  for (let k = 0; k < 6; k++) {
    plot.set(cx - 1 - k, ground - h + 2 + k, 'wood', 3);
    plot.set(cx + 1 + k, ground - h + 2 + k, 'wood', 1);
  }
}

/**
 * A sheaf of cut reed (сніп очерету) `h` tall leaning `lean` px at the top: 3 px of stalks, reed 1 / reed 0 shaded
 * side, the cut butts at the foot (silt 2 / reed 2), a straw tie (thatch 3) at a third, plumes (thatch 2) on top.
 */
export function reedSheaf(plot: Plot, x: number, ground: number, h: number, lean: number, lit: boolean): void {
  for (let k = 0; k < h; k++) {
    const ox = Math.round((lean * k) / h);
    for (let c = 0; c < 3; c++) {
      let ramp: 'reed' | 'thatch' | 'silt' = 'reed';
      let shade = c === 0 ? (lit ? 2 : 1) : c === 1 ? 1 : 0;
      if (k === 0) [ramp, shade] = ['silt', c === 0 ? 2 : 1];
      else if (k === Math.round(h / 3)) [ramp, shade] = ['thatch', c === 2 ? 2 : 3];
      else if (k >= h - 3) [ramp, shade] = ['thatch', c === 0 ? 3 : 2];
      plot.set(x + c + ox, ground - k, ramp, shade);
    }
  }
}

/**
 * A cone (копа) of reed sheaves `h` tall around `cx` (art-director M5-12, M5-13): the body in light straw tans
 * (thatch 4 lit edge, thatch 3 with thatch 2 stalk streaks), grey-green reed only on the right shadow third and the base
 * rows; the base splays 1 px each side; a 1-px dark tie (2–3 px wide) a third down; above it the reed tops fan out —
 * 4 rows of light tan stalks leaning outward (thatch 4 lit, thatch 3) — and 2 brown panicles (silt 1) on top. The fan
 * goes into `tops` when given: a plot composed without an outline (an outline closes the 1-px stalks into a blob).
 */
export function reedCone(plot: Plot, cx: number, ground: number, h: number, tops: Plot = plot): void {
  const half = 5;
  const tie = ground - h + Math.round(h / 3);
  const apex = ground - h + 3;
  for (let y = tie + 1; y <= ground; y++) {
    const k = ground - y;
    const body = y - apex;
    const span = ground - apex;
    const w = Math.max(1, Math.round((half * (body + 2)) / (span + 2))) + (k === 0 ? 1 : 0);
    for (let x = cx - w; x <= cx + w; x++) {
      const rel = x - cx;
      let ramp: 'thatch' | 'reed' | 'silt' = 'thatch';
      let shade = (x + Math.round(y / 4)) % 3 === 0 ? 2 : 3;
      if (rel === -w) shade = 4;
      if (rel * 3 > w) [ramp, shade] = ['reed', rel === w ? 0 : 1];
      if (k <= 1) [ramp, shade] = rel * 3 > -w ? ['reed', k === 0 ? 0 : 1] : ['silt', 2];
      plot.set(x, y, ramp, shade);
    }
  }
  // The tie: 1 px, as wide as the sheaves' waist.
  for (let x = cx - 1; x <= cx + 1; x++) plot.set(x, tie, 'ink', x < cx ? 2 : 1);
  // The fan of tops: stalks [dx at the tie, outward lean per 2 rows], lit on the left, shaded on the right.
  const STALKS: readonly (readonly [number, number])[] = [
    [-1, -1],
    [0, 0],
    [1, 1],
    [-1, -2],
    [1, 2],
  ];
  const rows = Math.min(4, tie - (ground - h) + 1);
  for (const [dx, lean] of STALKS) {
    const len = Math.abs(lean) === 2 ? rows - 1 : rows;
    for (let r = 1; r <= len; r++) {
      const x = cx + dx + Math.trunc((lean * r) / 2);
      tops.set(x, tie - r, 'thatch', x <= cx ? 4 : 3);
    }
  }
  // Two brown panicles on the tallest stalks.
  tops.set(cx + Math.trunc((-1 * rows) / 2) - 1, tie - rows - 1, 'silt', 1);
  tops.set(cx + Math.trunc(rows / 2) + 1, tie - rows - 1, 'silt', 1);
}

// ── fish and racks ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * A fish hung by the head, `len` px: fresh (silver: plaster 4 lit / plaster 2 shade) or smoked (amber-brown: wood 4 /
 * wood 2); the tail fans at the bottom. No stone or earth: the yards keep to ≤ 6 ramps.
 */
export function hungFish(plot: Plot, x: number, top: number, len: number, smoked: boolean): void {
  const [lit, dark] = smoked ? (['wood', 'wood'] as const) : (['plaster', 'plaster'] as const);
  const litShade = 4;
  const darkShade = 2;
  for (let k = 0; k < len - 1; k++) {
    plot.set(x, top + k, lit, k === 0 ? litShade - 1 : litShade);
    if (k > 0 && k < len - 2) plot.set(x + 1, top + k, dark, darkShade);
  }
  plot.set(x - 1, top + len - 1, dark, darkShade);
  plot.set(x + 1, top + len - 1, dark, darkShade);
}

/**
 * A drying rack (в'ялка): two forked posts `h` tall `w` apart with a pole across, fish hung every 3 px (`smoked`:
 * the smokehouse's gold, else the fresh catch's silver).
 */
export function fishRack(plot: Plot, x: number, ground: number, w: number, h: number, smoked: boolean): void {
  const top = ground - h;
  for (const px of [x, x + w - 1]) {
    for (let y = top; y <= ground; y++) plot.set(px, y, 'wood', px === x ? 4 : 2);
    plot.set(px - 1, top - 1, 'wood', 3);
    plot.set(px + 1, top - 1, 'wood', 2);
  }
  for (let c = x - 1; c <= x + w; c++) plot.set(c, top, 'wood', 3);
  for (let c = x + 2; c < x + w - 2; c += 3) {
    const len = 5 + Math.floor(hashAt(c, top, 'fish') * 3);
    hungFish(plot, c, top + 1, len, smoked);
  }
}

/** Верша: a wicker fish trap lying on its side, `w` long — a cone of wood 4/2 rings with a dark mouth. */
export function versha(plot: Plot, x: number, ground: number, w: number): void {
  for (let c = 0; c < w; c++) {
    const r = Math.max(1, Math.round(3 - (c * 2) / w));
    for (let k = -r; k <= r; k++) {
      const ring = c % 3 === 0;
      plot.set(x + c, ground - r + k, 'wood', ring ? 4 : k < 0 ? 3 : 2);
    }
  }
  plot.set(x, ground - 3, 'ink', 1);
  plot.set(x, ground - 2, 'ink', 1);
}

// ── boats ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A plank boat (байдак-дуб, the chaika's lines) seen side-on, `len` × `h` (art-director M5-12): the outside planked in
 * two-tone horizontal strakes (wood 4 / wood 3, a wood 2 seam every third row), the tarred bottom (ink 1/2), a lit
 * gunwale (wood 5); stem (left) and stern rise and curve 2–3 px past the gunwale; over the gunwale the dark interior
 * (ink 2) with the far gunwale (wood 3) behind it and the ribs (wood 4) standing up inside every 4 px.
 */
export function boatHull(plot: Plot, x: number, bottom: number, len: number, h: number): void {
  for (let c = 0; c < len; c++) {
    const end = Math.min(c, len - 1 - c);
    const sheer = end < 4 ? 4 - end : 0;
    const keelLift = end < 6 ? Math.floor((6 - end) / 2) : 0;
    const y0 = bottom - h + 1 - sheer;
    const y1 = bottom - keelLift;
    for (let y = y0; y <= y1; y++) {
      const row = y1 - y;
      let ramp: 'ink' | 'wood' = 'wood';
      let shade = (y - y0) % 3 === 2 ? 2 : (y - y0) % 2 === 0 ? 4 : 3;
      if (y === y0) shade = 5;
      if (row < 2) [ramp, shade] = ['ink', row === 0 ? 1 : 2];
      plot.set(x + c, y, ramp, shade);
    }
    if (end >= 3) {
      // The interior over the near gunwale: dark, the far gunwale behind, ribs standing up.
      plot.set(x + c, y0 - 1, 'ink', 2);
      plot.set(x + c, y0 - 2, 'wood', 3);
      if (c % 4 === 1) {
        plot.set(x + c, y0 - 1, 'wood', 4);
        plot.set(x + c, y0 - 2, 'wood', 4);
      }
    }
  }
  // Stem and stern posts: 3 px past the gunwale, curving in.
  for (const [cx, dir] of [
    [x, 1],
    [x + len - 1, -1],
  ] as const) {
    const y0 = bottom - h + 1 - 4;
    plot.set(cx, y0 - 1, 'wood', dir > 0 ? 4 : 2);
    plot.set(cx, y0 - 2, 'wood', dir > 0 ? 4 : 2);
    plot.set(cx + dir, y0 - 3, 'wood', dir > 0 ? 5 : 3);
  }
}

/**
 * A boat upside down on two chocks (art-director M5-12, M5-13 re-review: the sheer inverted): the keel along the top
 * almost straight, a 1-px wood-light ridge from the top left; the gunwale (the bottom edge) arcs down toward both ends,
 * so the pointed stem and stern sit low, near the ground, and the hull is highest in the middle, over a dark gap
 * (ink 0) where the chocks hold it. Tar-black planking (ink 1) with 1-px seams a step lighter (ink 2) every other row
 * and a top-left highlight (ink 3). `len` × `h`, `x` its left end, `ground` the chocks' foot row.
 */
export function upturnedBoat(plot: Plot, x: number, ground: number, len: number, h: number): void {
  const keel = ground - h + 1;
  const gap = Math.max(1, Math.round(h / 4));
  const ends = Math.min(5, Math.floor(len / 4));
  const bottomAt = (c: number): number => {
    const u = (2 * (c + 0.5)) / len - 1;
    return ground - 1 - Math.round(gap * (1 - u * u));
  };
  for (let c = 0; c < len; c++) {
    const end = Math.min(c, len - 1 - c);
    const bottom = bottomAt(c);
    // Near the ends the keel bends down to the stem's point, low by the ground.
    const t = end < ends ? ((ends - end) / ends) ** 1.4 : 0;
    const top = keel + Math.round(t * (bottom - keel));
    for (let y = top; y <= bottom; y++) {
      const row = y - top;
      const lit = c < len * 0.4 && row === 1;
      const seam = row >= 2 && row % 2 === 0 && y < bottom;
      plot.set(x + c, y, 'ink', lit ? 3 : seam ? 2 : 1);
    }
    // The keel ridge: lit from the top left, a step darker on the right, the stems darker still.
    plot.set(x + c, top, 'wood', end < 2 ? 2 : c < len * 0.55 ? 4 : 3);
    // The dark gap under the raised middle of the gunwale.
    for (let y = bottom + 1; y <= ground; y++) plot.set(x + c, y, 'ink', 0);
  }
  // Two chocks a quarter in from each end, under the gunwale: blocks 3 px wide, lit left.
  for (const cx of [x + Math.round(len * 0.25), x + Math.round(len * 0.75) - 1])
    for (let dx = -1; dx <= 1; dx++)
      for (let y = bottomAt(cx + dx - x) + 1; y <= ground; y++) plot.set(cx + dx, y, 'wood', 3 - (dx + 1));
}

/**
 * A net's mesh (art-director M5-13): a diagonal lattice of 1-px lines on a 3-px pitch with the background showing
 * through the holes — one diagonal linen-grey (plaster 2 #a6a2b0), the crossing one grey-tan (silt 2), never
 * near-white — hung from a darker top cord (wood 1) at `top(x)` with 1-px cork floats (wood 4) every `floatEvery`
 * px, down to `bottom(x)`. `float(x)` can sink a float (a heavy catch pulls them under). Put it on a plot that is
 * not outlined, or the outline fills the holes.
 */
export function netMesh(
  plot: Plot,
  x0: number,
  x1: number,
  top: (x: number) => number,
  bottom: (x: number) => number,
  float: (x: number) => boolean = () => true,
  floatEvery = 5,
): void {
  for (let x = x0; x <= x1; x++) {
    const y0 = top(x);
    plot.set(x, y0, 'wood', 1);
    if ((x - x0) % floatEvery === 2 && float(x)) plot.set(x, y0 - 1, 'wood', 4);
    for (let y = y0 + 1; y <= bottom(x); y++) {
      if ((x + y) % 3 === 0) plot.set(x, y, 'plaster', 2);
      else if ((x - y + 3000) % 3 === 0) plot.set(x, y, 'silt', 2);
    }
  }
}

/** Козли: a trestle `h` tall — X-crossed legs (wood 3 / wood 2) under a short beam (wood 4). */
export function trestle(plot: Plot, cx: number, ground: number, h: number): void {
  for (let k = 0; k < h; k++) {
    const s = Math.round(((h - 1 - k) * 3) / Math.max(1, h - 1)) - 1;
    plot.set(cx - s, ground - k, 'wood', 3);
    plot.set(cx + s, ground - k, 'wood', 2);
  }
  for (let c = -2; c <= 2; c++) plot.set(cx + c, ground - h + 1, 'wood', 4);
}

// ── light ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A lantern (ліхтар) hung from a post's arm: a 4×6 box, wood 2 frame and cap, two columns of horn panes (ink 1 by day,
 * gold 4 with a gold 5 top row on the `glow` plot — its `@emissive` mask): the night focal point of a yard without a
 * window.
 */
export function lantern(plot: Plot, glow: Plot, x: number, top: number): void {
  plot.set(x + 1, top, 'wood', 1);
  plot.set(x + 2, top, 'wood', 1);
  for (let c = 0; c < 4; c++) plot.set(x + c, top + 1, 'wood', 2);
  for (let r = 2; r < 5; r++) {
    plot.set(x, r + top, 'wood', 2);
    plot.set(x + 3, r + top, 'wood', 1);
    for (const c of [1, 2]) {
      plot.set(x + c, r + top, 'ink', 1);
      glow.set(x + c, r + top, 'gold', r === 2 ? 5 : 4);
    }
  }
  for (let c = 0; c < 4; c++) plot.set(x + c, top + 5, 'wood', 1);
}

/**
 * A tar fire under a cauldron (смолярня; art-director M5-12): a ring of silt clods; the flames — 2 px of orange under
 * the pot in the day frame too (crimson 4, crimson 5 tips) and three tongues of uneven height licking up its sides
 * and front — on `glow` an orange base (gold 2), a bright core (gold 5) and gold 4 tongues; the squat pot (ink 2/3)
 * with a 1-px light rim (plaster 3) and tar on top with one glint.
 */
export function tarFire(plot: Plot, glow: Plot, cx: number, ground: number): void {
  for (let c = -5; c <= 5; c++) plot.set(cx + c, ground, 'silt', c < 0 ? 2 : 1);
  // Base flames: two rows under the pot.
  for (let r = 1; r <= 2; r++) {
    for (let c = -3; c <= 3; c++) {
      const core = r === 1 && Math.abs(c) <= 1;
      plot.set(cx + c, ground - r, 'crimson', r === 1 ? 4 : 5);
      glow.set(cx + c, ground - r, 'gold', core ? 5 : r === 1 ? 2 : 4);
    }
  }
  // Tongues: left 4 tall, right 3, a short one at the front-left; uneven, not a crown.
  for (const [dx, tall] of [
    [-4, 5],
    [4, 4],
    [-2, 3],
  ] as const) {
    for (let k = 1; k <= tall; k++) {
      const x = cx + dx + (k === tall ? (dx < 0 ? -1 : 1) : 0);
      plot.set(x, ground - k, 'crimson', k < 2 ? 4 : 5);
      glow.set(x, ground - k, 'gold', k < 2 ? 2 : k === 2 ? 5 : 4);
    }
  }
  for (let r = 3; r <= 6; r++) {
    const half = r === 3 ? 2 : 3;
    for (let c = -half; c <= half; c++) plot.set(cx + c, ground - r, 'ink', c < -1 ? 3 : 2);
  }
  for (let c = -3; c <= 3; c++) plot.set(cx + c, ground - 7, 'plaster', c < 0 ? 3 : 2);
  for (let c = -2; c <= 2; c++) plot.set(cx + c, ground - 7, 'ink', 1);
  plot.set(cx - 1, ground - 7, 'wood', 4);
  // Tongues licking over the rim (M5-14 review: at night only the side flames lit, a yellow «U»): 2 px left of the
  // middle, 1 px right of it — gold on the glow, crimson by day.
  for (const [dx, tall] of [
    [-1, 2],
    [2, 1],
  ] as const) {
    for (let k = 1; k <= tall; k++) {
      plot.set(cx + dx, ground - 7 - k, 'crimson', 5);
      glow.set(cx + dx, ground - 7 - k, 'gold', k === 1 ? 5 : 4);
    }
  }
}

/**
 * A firebox mouth (паланиця) low in a smokehouse wall: a 7×5 arch rimmed in silt, the dark inside (ink 1) and the
 * embers on `glow` (gold 4, a gold 5 heart) — a lit focal point from tier I, like a window.
 */
export function firebox(plot: Plot, glow: Plot, x: number, ground: number): void {
  const rows = [3, 5, 5, 5];
  rows.forEach((w, r) => {
    const y = ground - 4 + r;
    const half = (w - 1) / 2;
    for (let c = -half - 1; c <= half + 1; c++) {
      const rim = Math.abs(c) === half + 1;
      plot.set(x + c, y, rim ? 'silt' : 'ink', rim ? (c < 0 ? 2 : 1) : 1);
      if (!rim) glow.set(x + c, y, 'gold', r >= 2 && Math.abs(c) <= 1 ? 5 : 4);
    }
  });
  for (let c = -2; c <= 2; c++) plot.set(x + c, ground - 5, 'silt', c < 0 ? 2 : 1);
}

/** Поліняка: a stack of split logs `w` wide, 3 rows — round ends (wood 4 rims, wood 2 cores) with dark gaps. */
export function logStack(plot: Plot, x: number, ground: number, w: number): void {
  for (let r = 0; r < 3; r++) {
    const off = r % 2 === 0 ? 0 : 1;
    for (let c = off; c < w - (r === 2 ? 2 : 0); c += 3) {
      plot.set(x + c, ground - r * 2, 'wood', 4);
      plot.set(x + c + 1, ground - r * 2, 'wood', 3);
      plot.set(x + c, ground - r * 2 - 1, 'wood', 5);
      plot.set(x + c + 1, ground - r * 2 - 1, 'wood', 4);
      plot.set(x + c + 2, ground - r * 2, 'wood', 1);
      plot.set(x + c + 2, ground - r * 2 - 1, 'wood', 1);
    }
  }
}

/** A yard without a house (a market's first tiers): empty plots, so `composeYard` takes the props alone. */
export function noHouse(): House {
  return {
    body: new Plot(),
    glow: new Plot(),
    roof: new Plot(),
    flue: new Plot(),
    porch: new Plot(),
    door: null,
    windows: [],
    wallTop: 0,
    lip: 0,
    ridgeX0: 0,
    ridgeX1: 0,
    vent: null,
  };
}

/**
 * A fresh fish laid on a table, head at (`x`, `y`) and sloping down-right (art-director M5-12): a 4-px silver body
 * two rows deep — plaster 3 back, plaster 2 belly (never the top tone, which glares at night) — an ink eye behind the
 * head and a forked ink tail. `rim` gets a gold 3 px on the back (the nearest lantern's light) on the glow plot.
 */
export function layFish(plot: Plot, x: number, y: number, rim: Plot | null = null): void {
  const back: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 0],
    [2, 1],
    [3, 1],
  ];
  for (const [dx, dy] of back) {
    plot.set(x + dx, y + dy, 'plaster', 3);
    plot.set(x + dx, y + dy + 1, 'plaster', 2);
  }
  plot.set(x + 1, y, 'ink', 1);
  plot.set(x + 4, y + 2, 'ink', 1);
  plot.set(x + 5, y + 1, 'ink', 1);
  plot.set(x + 5, y + 3, 'ink', 1);
  rim?.set(x, y, 'gold', 3);
  rim?.set(x + 2, y + 1, 'gold', 3);
}

/**
 * A stall lantern (ліхтар) hung under an awning: a 5×6 box — wood 1 cap and foot, wood 2 sides — round a 3×4 horn
 * pane, plaster 3 by day so the lantern reads in the day frame too; on `glow` the pane (gold 4, gold 5 top row) and a
 * 1-px warm halo (gold 2, checker-dithered) over whatever of the sprite is round it (`halo` px must be the sprite's).
 */
export function stallLantern(
  plot: Plot,
  glow: Plot,
  x: number,
  top: number,
  halo: (x: number, y: number) => boolean,
): void {
  plot.set(x + 2, top - 1, 'wood', 1);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 5; c++) {
      const pane = r >= 1 && r <= 4 && c >= 1 && c <= 3;
      if (pane) {
        plot.set(x + c, top + r, 'plaster', 3);
        glow.set(x + c, top + r, 'gold', r === 1 ? 5 : 4);
      } else plot.set(x + c, top + r, 'wood', r === 0 || r === 5 ? 1 : c === 0 ? 2 : 1);
    }
  }
  for (let r = -2; r <= 7; r++) {
    for (let c = -2; c <= 6; c++) {
      const ring = r === -2 || r === 7 || c === -2 || c === 6;
      if (!ring || (x + c + top + r) % 2 !== 0 || !halo(x + c, top + r)) continue;
      glow.set(x + c, top + r, 'gold', 2);
    }
  }
}

/**
 * A fish stall (ятка): a plank table `w` wide on trestle legs (wood 4 top, wood 2 edge; `shaded` under a deep roof:
 * the back of the top one step down), fresh fish laid on it sloping (`layFish`), a wicker basket (wood 3/2) under the
 * table, and — unless the stall stands under a market row — a reed awning on two posts with 2–3 dried fish (amber)
 * hung from its beam. Returns the fish heads (for a lantern's rim light).
 */
export function fishStall(
  plot: Plot,
  x: number,
  ground: number,
  w: number,
  options: { readonly awning?: boolean; readonly shaded?: boolean; readonly rim?: Plot | null } = {},
): void {
  const top = ground - 7;
  for (let c = 0; c < w; c++) {
    plot.set(x + c, top, 'wood', options.shaded === true && c > w / 3 ? 3 : 4);
    plot.set(x + c, top + 1, 'wood', 2);
  }
  for (const lx of [x + 1, x + w - 2]) for (let y = top + 2; y <= ground; y++) plot.set(lx, y, 'wood', 1);
  for (let c = 2; c + 6 < w; c += 6)
    layFish(plot, x + c, top - 4 + ((c / 6) % 2), c === 2 ? (options.rim ?? null) : null);
  // Basket under the table.
  for (let r = 0; r < 4; r++) {
    for (let c = 3; c < 9; c++) plot.set(x + c, ground - r, 'wood', r === 3 ? 4 : (c + r) % 2 === 0 ? 3 : 2);
  }
  if (options.awning === false) return;
  const roof = ground - 20;
  for (const px of [x - 1, x + w - 1]) {
    for (let y = roof + 3; y <= ground; y++) plot.set(px, y, 'wood', px < x ? 4 : 2);
  }
  reedLeanTo(plot, x - 3, x + w + 1, roof, 2, 4);
  for (let c = x + 4; c < x + w - 3; c += Math.max(4, Math.floor(w / 3))) hungFish(plot, c, roof + 6, 6, true);
}
