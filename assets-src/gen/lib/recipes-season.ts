// Pixel recipes, set 9: the seasons (plan M6-14, art brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md). A
// season frame is the summer frame drawn again by its own generator, with the same seed, and then turned: snow on what
// faces the sky (`snowCap`), snow over the ground (`snowGround`), ice on still water (`freezeWater`). The silhouette
// stays the summer one, so a cap cannot come loose while its host sways, pops or stands in scaffolding, and the tap
// boxes and layouts hold. No new colours: palette indices change, never a LUT. Snow on things is warm (plaster, like
// the whitewash in the sun), snow on the ground is cool and a step darker (stone 5 / 6), so a white wall never melts
// into the ground. Only + − × ÷, round and lattice hashes (types.ts, determinism).
import type { IndexBuffer, Pixel, RampName } from './buffer.ts';
import { rand2, seedOf, valueNoise } from './noise.ts';
import { seededRng } from './rng.ts';
import type { GeneratorParams, SpriteGenerator } from './types.ts';

/** Inclusive px box: [x0, x1, y0, y1]. */
export type Box = readonly [x0: number, x1: number, y0: number, y1: number];

export interface CapSpec {
  /**
   * Roofs the cap cannot find by their thatch: board roofs whose wood runs on into the wall, a shingled skirt in front
   * of a drum. The box is the roof's own rows, ridge to eave.
   */
  readonly roofs?: readonly Box[];
  /** Domes: snow lies on the lit upper left third of the outline only, 2 px deep; gilt ones shed it. */
  readonly domes?: readonly Box[];
  /** Kept clean: a carved gable, a hanging sign, a hot hearth. */
  readonly clean?: readonly Box[];
  /** Tops that stand under something else and still catch snow (a well's frame under its sweep). */
  readonly shelves?: readonly Box[];
  /** Small gables in front of a roof (a porch): apex and half width; a broken px of snow lies on both 45° edges. */
  readonly gables?: readonly (readonly [x: number, y: number, half: number])[];
  /** Ramps this host lets snow lie on besides the usual ones (the canvas of a stall, a cannon's barrel). */
  readonly also?: readonly RampName[];
}

/** What snow can lie on. Gilt, рушники, flags, whitewash, windows and water stay clean. */
const SNOWABLE: readonly RampName[] = ['wood', 'thatch', 'reed', 'earth', 'stone', 'silt'];
/** Roof cover the cap follows down the slope by itself. */
const THATCH: readonly RampName[] = ['thatch', 'reed', 'silt'];
/** Shortest run of thatch down a column that is a roof (or a stack), not a sheaf or a rail. */
const ROOF_RUN = 9;
/** Bare rows over the eave: at night they are the only dark line between a snowy roof and a white wall. */
const EAVE_BARE = 5;
/** A stack or a smoke hole of one of these over a thatch is a chimney: 2 px round it are melted bare. */
const CHIMNEY: readonly RampName[] = ['ink', 'plaster', 'stone'];
/** Rows a chimney stands over the roof line at most. */
const CHIMNEY_RUN = 14;
/** Rows of a dome, from its top, whose left outline holds snow. */
const DOME_SHARE = 0.6;
/** How far down the slope the snow reaches. */
const ROOF_SHARE = 0.58;

const inBox = ([x0, x1, y0, y1]: Box, x: number, y: number, margin = 0): boolean =>
  x >= x0 - margin && x <= x1 + margin && y >= y0 - margin && y <= y1 + margin;

/** Whitewash-warm snow: plaster 6 the lit rim, 5 lit, 4 the shaded side, 3 the lower edge. */
const SNOW = { rim: 6, lit: 5, shade: 4, edge: 3 } as const;

/**
 * Lays snow on `buf` where it faces the sky, always on the host's own px. Small tops get 1–3 px by their slope (flat 3,
 * 45° 2, steeper 1 and broken); a roof is covered from the ridge for a third of its slope and in strands 2–3 px apart
 * down to 58 %, the lower edge ragged, the last rows over the eave bare: the straw stays the scene's warm colour.
 */
export function snowCap(buf: IndexBuffer, key: string, spec: CapSpec = {}): void {
  const { width: w, height: h } = buf;
  const s = seedOf(`${key}:snow`);
  const ramp = (x: number, y: number): RampName | null => (buf.inBounds(x, y) ? buf.get(x, y).ramp : null);
  const snowable = (r: RampName | null): boolean =>
    r !== null && (SNOWABLE.includes(r) || (spec.also?.includes(r) ?? false));
  const isThatch = (r: RampName | null): boolean => r !== null && THATCH.includes(r);
  const chimneys: Box[] = [];
  const melted = (x: number, y: number): boolean =>
    chimneys.some((c) => inBox(c, x, y, 2)) || (spec.clean?.some((c) => inBox(c, x, y)) ?? false);
  const onDome = (x: number, y: number): boolean => spec.domes?.some((d) => inBox(d, x, y)) ?? false;
  const snow: [number, number, number][] = [];
  const lay = (x: number, y: number, shade: number): void => {
    if (snowable(ramp(x, y)) && !melted(x, y)) snow.push([x, y, shade]);
  };

  /** The first px of column `x` from row `from` down to `to` that is drawn; `h` when there is none. */
  const topOf = (x: number, from = 0, to = h - 1): number => {
    if (x < 0 || x >= w) return h;
    for (let y = from; y <= to; y++) if (ramp(x, y) !== null) return y;
    return h;
  };
  /** Rows of the column from `y` down that match. */
  const run = (x: number, y: number, match: (r: RampName | null) => boolean): number => {
    let n = 0;
    while (y + n < h && match(ramp(x, y + n))) n++;
    return n;
  };

  /** One roof: per column its first row and its eave row (h = no roof there). */
  const roof = (tops: readonly number[], eaves: readonly number[]): void => {
    for (let x = 0; x < w; x++) {
      const top = tops[x] ?? h;
      const eave = eaves[x] ?? h;
      if (top >= h) continue;
      const length = eave - top + 1;
      const before = tops[x - 1] ?? h;
      const after = tops[x + 1] ?? h;
      const falling = after > top && before <= top;
      const rising = before > top;
      const bare = length >= 12 ? EAVE_BARE : length >= 7 ? 3 : 2;
      const last = eave - bare;
      // Strands 2–3 px apart: 1–2 px of snow, then a px where the straw shows; tongues of them (9 px) reach lower and
      // bays between hang back, so the edge wanders over the roof and never lines up into a comb.
      const strand = Math.floor(x / 2.5);
      const gap = Math.floor((x + 1) / 2.5) !== strand;
      const tongue = valueNoise(x, 0, 9, 1, s + 5);
      const reach = gap
        ? 0.14 + 0.2 * tongue + 0.06 * rand2(x, 3, s)
        : 0.24 + (ROOF_SHARE - 0.24) * (0.65 * tongue + 0.35 * rand2(strand, 1, s));
      const end = Math.min(last, top + Math.round(length * reach + (rand2(x, 2, s) - 0.5) * 3));
      for (let y = top; y <= end; y++) {
        const lower = y === end && end > top + 1;
        const lit = y === top && (rising || (!falling && x < w / 2));
        lay(x, y, lower ? SNOW.edge : lit ? SNOW.rim : falling || (gap && y > top + 1) ? SNOW.shade : SNOW.lit);
      }
    }
  };

  const covered = new Set<number>();
  // Board roofs and skirts by the table.
  for (const [x0, x1, y0, y1] of spec.roofs ?? []) {
    const tops = Array.from({ length: w }, (_, x) => (x < x0 || x > x1 ? h : topOf(x, y0, y1)));
    roof(
      tops,
      tops.map(() => y1),
    );
    tops.forEach((t, x) => {
      if (t < h && t === topOf(x)) covered.add(x);
    });
  }
  // Thatch by itself: every column whose first px (under a chimney: the first below it) starts a long run of straw.
  const tops: number[] = [];
  const eaves: number[] = [];
  for (let x = 0; x < w; x++) {
    let y = topOf(x);
    const first = ramp(x, y);
    if (first !== null && CHIMNEY.includes(first)) {
      let foot = y;
      while (foot - y < CHIMNEY_RUN && !isThatch(ramp(x, foot))) foot++;
      if (run(x, foot, isThatch) >= ROOF_RUN) {
        chimneys.push([x, x, y, foot - 1]);
        y = foot;
      }
    }
    const n = covered.has(x) ? 0 : run(x, y, isThatch);
    const isRoof = n >= ROOF_RUN;
    tops.push(isRoof ? y : h);
    eaves.push(isRoof ? y + n - 1 : h);
    if (isRoof) covered.add(x);
  }
  // The roof's top line runs on behind the chimney.
  roof(tops, eaves);

  // Everything else that faces the sky.
  const small = (at: (x: number) => number, x0: number, x1: number): void => {
    for (let x = x0; x <= x1; x++) {
      const top = at(x);
      if (top >= h) continue;
      const l = at(x - 1);
      const r = at(x + 1);
      const tip = l > top + 1 && r > top + 1;
      const flat = Math.min(Math.abs(l - top), Math.abs(r - top));
      const thick = run(x, top, (q) => q !== null);
      const steep = !tip && flat > 1;
      if (steep && top % 3 === 2) continue;
      const depth = Math.max(1, Math.min(Math.floor(thick / 2), tip ? 2 : flat === 0 ? 3 : flat === 1 ? 2 : 1));
      const falling = r > top && l <= top;
      for (let k = 0; k < depth; k++) {
        if (onDome(x, top + k)) continue;
        const lit = k === 0 && !falling;
        lay(x, top + k, depth > 1 && k === depth - 1 ? SNOW.edge : lit ? SNOW.rim : falling ? SNOW.shade : SNOW.lit);
      }
    }
  };
  small((x) => (covered.has(x) ? h : topOf(x)), 0, w - 1);
  for (const [x0, x1, y0, y1] of spec.shelves ?? []) {
    small((x) => (x < x0 || x > x1 ? h : topOf(x, y0, y1)), x0, x1);
  }
  for (const [ax, ay, half] of spec.gables ?? []) {
    for (let d = -half; d <= half; d++) {
      if (d !== 0 && mod(d, 4) === 3) continue;
      lay(ax + d, ay + Math.abs(d), d <= 0 ? SNOW.rim : SNOW.shade);
      if (Math.abs(d) < half) lay(ax + d, ay + Math.abs(d) + 1, d <= 0 ? SNOW.lit : SNOW.edge);
    }
  }
  for (const [x0, x1, y0, y1] of spec.domes ?? []) {
    // The outline seen from the upper left: a px with nothing above it or to its left is the rim, the one inside it snow.
    const [right, foot] = [(x0 + x1) / 2, y0 + (y1 - y0) * DOME_SHARE];
    const open = (x: number, y: number): boolean => ramp(x, y) === null;
    for (let y = y0; y <= foot; y++) {
      for (let x = x0; x < right; x++) {
        if (open(x, y)) continue;
        const rim = open(x - 1, y) || open(x, y - 1);
        if (rim) lay(x, y, SNOW.rim);
        else if (open(x - 2, y) || open(x - 1, y - 1) || open(x, y - 2)) lay(x, y, SNOW.lit);
      }
    }
  }

  for (const [x, y, shade] of snow) buf.set(x, y, { ramp: 'plaster', shade });
}

// ── ground ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The ground tile's period (`GROUND_TILE`): drift patterns repeat over it both ways. */
const TILE = { w: 64, h: 32 } as const;
const mod = (v: number, n: number): number => ((v % n) + n) % n;

/** Flat lenses scattered over a tile: `count` of its own and `across` that lie over its left and right edge. */
interface Lenses {
  readonly count: number;
  readonly across: number;
  readonly w: readonly [number, number];
  readonly h: readonly [number, number];
}
/** Drifts on the snow: 10–24 × 2–4 px, about a quarter of the ground. */
const DRIFTS: Lenses = { count: 9, across: 3, w: [10, 24], h: [2, 4] };
/** Earth the wind has laid bare on a slope or a marsh: about two fifths. */
const BARE: Lenses = { count: 7, across: 4, w: [12, 32], h: [3, 6] };
/** The same on a shore nobody treads: a few thin streaks. */
const SHORE: Lenses = { count: 6, across: 1, w: [6, 16], h: [1, 2] };

/**
 * Trodden earth between the snow (the maidan): flat blots of a value noise in two octaves, each a lattice of `cell` px
 * that repeats over the tile. The lattice points on the tile's edges are one set for every key, the rest its own: the
 * blots run on over the edges, whichever tiles meet, and no shape of its own comes back at the same place on each.
 */
const TRODDEN = {
  octaves: [
    { cell: [16, 8], weight: 0.62 },
    { cell: [8, 4], weight: 0.38 },
  ],
  /** Above it the earth lies bare; within `rim` over it snow and earth px take turns. */
  bare: 0.52,
  rim: 0.03,
} as const;
/** Px over which a drift fades beside trodden earth and the tile's sides (they differ from tile to tile). */
const DRIFT_FADE = 4;

/** Paints a flat lens, its rows ragged and leaning, into a tile's mask, over its edges too. */
function lens(
  mask: Uint8Array,
  [x0, y0, w, h]: readonly [number, number, number, number],
  i: number,
  seed: number,
): void {
  for (let r = 0; r < h; r++) {
    const t = (r + 0.5 - h / 2) / (h / 2);
    const inset = Math.round((w / 2) * (1 - Math.sqrt(1 - t * t)) + rand2(i, 4 + r, seed) * 3);
    const lean = Math.round(rand2(i, 12 + r, seed) * 2);
    for (let x = x0 + inset + lean; x < x0 + w - inset; x++) mask[mod(y0 + r, TILE.h) * TILE.w + mod(x, TILE.w)] = 1;
  }
}

const masks = new Map<string, Uint8Array>();
/**
 * The px of a 64×32 tile under its lenses, by the frame's `key`. The lenses over the side edges are one set for every
 * key and none reaches the top or the bottom, so whatever tiles stand together (Ground.ts picks a variant per tile)
 * nothing is cut there and no gap runs along the grid.
 */
function lensMask(key: string, name: string, { count, across, w, h }: Lenses): Uint8Array {
  const id = `${key}:${name}`;
  const known = masks.get(id);
  if (known) return known;
  const mask = new Uint8Array(TILE.w * TILE.h);
  const lay = (seed: number, total: number, left: (lw: number, u: number) => number): void => {
    for (let i = 0; i < total; i++) {
      const span = (at: number, [lo, hi]: readonly [number, number]): number =>
        lo + Math.round(rand2(i, at, seed) * (hi - lo));
      const [lw, lh] = [span(0, w), span(1, h)];
      const x0 = Math.round(left(lw, rand2(i, 2, seed)));
      // Row by row down the tile, so that they do not gather in one half.
      const y0 = 1 + Math.round(((i + rand2(i, 3, seed)) / total) * (TILE.h - 2 - lh));
      lens(mask, [x0, y0, lw, lh], i, seed);
    }
  };
  lay(seedOf(id), count, (lw, u) => 1 + u * (TILE.w - 4 - lw));
  lay(seedOf(`shared:${name}`), across, (lw, u) => -lw * (0.25 + u / 2));
  masks.set(id, mask);
  return mask;
}

const under = (mask: Uint8Array, x: number, y: number): boolean => mask[mod(y, TILE.h) * TILE.w + mod(x, TILE.w)] === 1;

/** How bare the trodden earth of the frame `key` is at a px, 0…1 (`TRODDEN`). */
function wornness(key: string, wear: number, x: number, y: number): number {
  let sum = 0;
  TRODDEN.octaves.forEach(({ cell: [cw, ch], weight }, o) => {
    const [cols, rows] = [TILE.w / cw, TILE.h / ch];
    const at = (cx: number, cy: number): number => {
      const [i, j] = [mod(cx, cols), mod(cy, rows)];
      if (i === 0 || j === 0) return rand2(i, j, seedOf(`shared:trodden:${String(o)}`));
      return Math.min(1, rand2(i, j, seedOf(`${key}:trodden:${String(o)}`)) + wear);
    };
    const [px, py] = [mod(x, TILE.w) / cw, mod(y, TILE.h) / ch];
    const [cx, cy] = [Math.floor(px), Math.floor(py)];
    const ease = (v: number): number => v * v * (3 - 2 * v);
    const [u, v] = [ease(px - cx), ease(py - cy)];
    const row = (r: number): number => at(cx, r) + (at(cx + 1, r) - at(cx, r)) * u;
    sum += weight * (row(cy) + (row(cy + 1) - row(cy)) * v);
  });
  return sum;
}

export interface GroundSpec {
  /** The ground shade of the grass (land 1's meadow stands one step lighter: 3; a rampart's turf lies under snow whole: 4).
   * Shades above it are tufts. */
  readonly base?: 2 | 3 | 4;
  /**
   * Bare earth: `road` snow between the ruts, which stay a dark line; `trodden` (the maidan) just over half under
   * snow in patches; `streaked` a slope the wind has combed; `shore` a few thin streaks; `keep` untouched.
   */
  readonly earth?: 'road' | 'trodden' | 'streaked' | 'shore' | 'keep';
  /** How much more (or less, −) of `trodden` earth lies bare on this variant than on average (`TRODDEN`). */
  readonly wear?: number;
  /** The dry steppe: straw is the ground there, not the tufts. */
  readonly steppe?: boolean;
  /** A sedge marsh: its mud goes under snow but for a few hollows. */
  readonly marsh?: boolean;
  /** Px rows / columns to add before the pattern is read, for decals that lie across tiles. */
  readonly at?: readonly [x: number, y: number];
}

/** Snow on the ground, cool: stone 6 a drift, 5 the cover, 4 a hollow. */
const COVER = { drift: 6, snow: 5, hollow: 4 } as const;

/**
 * Thin steppe snow over a ground tile or decal: the sward goes under stone 5 with drifts (stone 6, about 30 %) and a
 * few hollows (stone 4), three tufts in ten stand dry through it (thatch 1–2), earth by `spec.earth`. Water px, wood and
 * stones are never touched, transparent px stay so.
 */
export function snowGround(buf: IndexBuffer, key: string, spec: GroundSpec = {}): void {
  const base = spec.base ?? 2;
  const earth = spec.earth ?? 'road';
  const [ox, oy] = spec.at ?? [0, 0];
  const k = seedOf(`${key}:dry`);
  const drifts = lensMask(key, 'drift', DRIFTS);
  const bare = earth === 'shore' ? lensMask(key, 'shore', SHORE) : lensMask(key, 'bare', BARE);
  // Read before anything is turned: how far a px of trodden ground's sward is from its end.
  const faded = earth === 'trodden' ? driftEnds() : null;
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const px = buf.get(x, y);
      const next = groundPx(px, x + ox, y + oy, faded?.has(y * buf.width + x) ?? false);
      if (next) buf.set(x, y, { ...next, material: px.material, partId: px.partId });
    }
  }

  /** The px where a drift gives way: near the end of its patch of sward, more the nearer, and at its upper and lower end. */
  function driftEnds(): ReadonlySet<number> {
    const ends = new Set<number>();
    const sward = (x: number, y: number): boolean => {
      const { ramp } = buf.get(x, y);
      return ramp === 'grass' || ramp === 'foliage';
    };
    for (let y = 0; y < buf.height; y++) {
      for (let x = 0; x < buf.width; x++) {
        let near = 0;
        while (near < DRIFT_FADE && [x - near - 1, x + near + 1].every((n) => n >= 0 && n < buf.width && sward(n, y)))
          near++;
        const cut = [y - 1, y + 1].some((n) => n >= 0 && n < buf.height && !sward(x, n));
        if (cut || rand2(x, y, k + 2) * DRIFT_FADE > near) ends.add(y * buf.width + x);
      }
    }
    return ends;
  }

  function cover(x: number, y: number, hollow: boolean, fades = false): { ramp: RampName; shade: number } {
    if (!fades && under(drifts, x, y)) return { ramp: 'stone', shade: COVER.drift };
    return { ramp: 'stone', shade: hollow ? COVER.hollow : COVER.snow };
  }

  /** Trodden earth lies open here; the rim of a patch is broken, snow and earth px by turns. */
  function worn(x: number, y: number): 'open' | 'rim' | null {
    const over = wornness(key, spec.wear ?? 0, x, y) - TRODDEN.bare;
    if (over < 0) return null;
    return over < TRODDEN.rim && mod(x + y, 2) === 1 ? 'rim' : 'open';
  }

  function groundPx(px: Pixel, x: number, y: number, fades: boolean): { ramp: RampName; shade: number } | null {
    const { ramp, shade } = px;
    /** Clumps, not px: a 4×4 cell is dry or snowed under as one. */
    const dry = (share: number): boolean => rand2(x >> 2, y >> 2, k) < share;
    switch (ramp) {
      case 'grass':
      case 'foliage':
      case 'reed': {
        if (ramp === 'grass' && shade <= base) return cover(x, y, shade < base && rand2(x >> 1, y, k + 1) < 0.4, fades);
        const straw = ramp === 'reed' ? 0.55 : spec.steppe ? 0.12 : 0.3;
        return dry(straw) ? { ramp: 'thatch', shade: shade >= base + 3 ? 2 : 1 } : cover(x, y, false, fades);
      }
      case 'thatch': {
        if (!spec.steppe) return shade >= 3 || !dry(0.5) ? cover(x, y, false) : { ramp, shade };
        // The steppe: the sward itself is straw (thatch 2); its tussocks (the darker feet, the lit tips) stay.
        const stands = (shade === 1 || shade >= 3) && dry(0.3);
        return stands ? { ramp, shade: Math.min(2, shade) } : cover(x, y, shade === 1 && dry(0.8));
      }
      case 'earth': {
        if (earth === 'keep') return null;
        if (earth === 'road' && !spec.steppe) return shade >= 3 ? cover(x, y, false) : null;
        if (earth === 'trodden') {
          const here = worn(x, y);
          if (here === 'open') return shade > 3 ? { ramp, shade: 3 } : null;
          // The lip of the snow over a bare patch is in its own shade.
          return { ramp: 'stone', shade: here === 'rim' || worn(x, y + 1) ? COVER.hollow : COVER.snow };
        }
        // The steppe's tussocks are straw; the shade under them goes with the snow.
        if (spec.steppe) return { ramp: 'stone', shade: shade < 2 && dry(0.5) ? COVER.hollow : COVER.snow };
        return under(bare, x, y) ? null : { ramp: 'stone', shade: shade >= 3 ? COVER.snow : COVER.hollow };
      }
      case 'silt':
        // Cracks and wet hollows stay dark, the crust and most of the damp mud go under.
        if (spec.marsh) return under(bare, x, y) && shade < 2 ? null : cover(x, y, shade === 0);
        return shade === 0 || (shade < 2 && under(bare, x, y)) ? null : cover(x, y, false);
      case 'plaster':
        // A pebble under snow.
        return shade >= 2 ? { ramp: 'stone', shade: COVER.hollow } : null;
      default:
        return null;
    }
  }
}

/** Still water under ice: water 5 with snow blown over a third of it (stone 5), a few pale cracks (water 6). */
export function icePx(x: number, y: number, w: number, key: string): { ramp: RampName; shade: number } {
  // No patch reaches the piece's ends (`w` px wide): pieces lie side by side.
  const end = Math.max(0, 8 - Math.min(x, w - 1 - x)) / 8;
  if (valueNoise(x, y, 14, 4, seedOf(`${key}:ice`)) > 0.55 + end * 0.45) return { ramp: 'stone', shade: COVER.snow };
  // Cracks run aslant, 1 px, broken.
  const slant = mod(x + y * 3 + Math.floor(rand2(x >> 4, y >> 2, seedOf(`${key}:crack`)) * 9), 37);
  const crack = slant < 3;
  return { ramp: 'water', shade: crack ? 6 : 5 };
}

/** Every water px of the frame turned to ice (`icePx`). Land 1 only: the Луг's water never freezes. */
export function freezeWater(buf: IndexBuffer, key: string): void {
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) if (buf.get(x, y).ramp === 'water') buf.set(x, y, icePx(x, y, buf.width, key));
  }
}

/** Changes px by a table: ramp → the new px of each shade (a missing shade takes the last one given). */
/** The stork has flown: the pole, the wheel and the heap of twigs stay. */
export function emptyNest(buffer: IndexBuffer): void {
  const heap = buffer.height - 2 - 36 - 4;
  for (let y = 0; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) {
      const { ramp } = buffer.get(x, y);
      if (ramp !== null && ramp !== 'wood') buffer.clear(x, y);
      else if (y < heap - 1) buffer.clear(x, y);
    }
  }
}

export type RemapTable = Readonly<Partial<Record<RampName, readonly (readonly [RampName, number])[]>>>;

export function remap(buf: IndexBuffer, table: RemapTable): void {
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const px = buf.get(x, y);
      const row = px.ramp === null ? undefined : table[px.ramp];
      const to = row?.[Math.min(row.length - 1, Math.round(px.shade))];
      if (to) buf.set(x, y, { ...px, ramp: to[0], shade: to[1] });
    }
  }
}

// ── autumn and spring on the ground ──────────────────────────────────────────────────────────────────────────

/**
 * Grass gone dry in autumn: flat streaks `w` px long and 2 rows high, about `cover` of the tile, `gap` px and a row clear
 * of each other, so none grows into a block.
 */
const DRY = { cover: 0.18, w: [10, 20], gap: 2, tries: 2000 } as const;

/** `ground.grass-b` → its family's first variant and the ones before it (`-b`, `-c` are the siblings a row mixes). */
function siblings(key: string): readonly string[] {
  const first = key.replace(/-[bc]$/, '');
  return [first, `${first}-b`, `${first}-c`].slice(0, ['', '-b', '-c'].indexOf(key.slice(first.length)));
}

/**
 * The px of a 64×32 tile that are dry, by the frame's `key`. One streak over the side edge is the same on every tile, so
 * they join; the rest keep off the edges and off the streaks of the family's other variants: where two variants meet, or
 * one comes back, no brown shape stands at the same place in every tile.
 */
function dryMask(key: string): Uint8Array {
  const id = `${key}:straw`;
  const known = masks.get(id);
  if (known) return known;
  const taken = siblings(key).map(dryMask);
  const mask = new Uint8Array(TILE.w * TILE.h);
  const streak = (x0: number, y0: number, w: number, i: number, seed: number): [number, number][] =>
    [0, 1].flatMap((r) => {
      const from = x0 + Math.floor(rand2(i, 6 + r, seed) * 4);
      const to = x0 + w - Math.floor(rand2(i, 8 + r, seed) * 4);
      return Array.from({ length: to - from }, (_, n): [number, number] => [from + n, y0 + r]);
    });
  const lay = (px: readonly (readonly [number, number])[]): void => {
    for (const [x, y] of px) mask[y * TILE.w + mod(x, TILE.w)] = 1;
  };
  const shared = seedOf('shared:straw');
  lay(streak(-5, 1 + Math.floor(rand2(0, 0, shared) * (TILE.h - 3)), 10, 0, shared));
  const s = seedOf(id);
  const [lo, hi] = DRY.w;
  const wanted = DRY.cover * TILE.w * TILE.h;
  let laid = 0;
  for (let i = 0; i < DRY.tries && laid < wanted; i++) {
    const w = lo + Math.round(rand2(i, 0, s) * (hi - lo));
    const x0 = 1 + Math.floor(rand2(i, 1, s) * (TILE.w - 1 - w));
    const px = streak(x0, 1 + Math.floor(rand2(i, 2, s) * (TILE.h - 3)), w, i, s);
    const crowded = px.some(([x, y]) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -DRY.gap; dx <= DRY.gap; dx++) if (under(mask, x + dx, y + dy)) return true;
      return false;
    });
    if (crowded || taken.some((m) => px.some(([x, y]) => under(m, x, y)))) continue;
    lay(px);
    laid += px.length;
  }
  masks.set(id, mask);
  return mask;
}

/** Every other px at the ends of a streak stays green, so that dry grass has no hard edge. */
const frayed = (mask: Uint8Array, x: number, y: number): boolean =>
  (x + y) % 2 === 0 && !([-2, -1, 1, 2] as const).every((d) => under(mask, x + d, y));

/**
 * Autumn sward on a ground tile or decal: the ground's green stays, part of it has gone dry in flat streaks (thatch 1),
 * the tufts are straw (thatch 2 / 3, never the thatch 4 of a roof). `base` as in `GroundSpec`. Earth, water and the
 * steppe's own straw are not touched.
 */
export function drySward(buf: IndexBuffer, key: string, base = 2): void {
  const dry = dryMask(key);
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const px = buf.get(x, y);
      if (px.ramp !== 'grass') continue;
      if (px.shade > base) buf.set(x, y, { ...px, ramp: 'thatch', shade: px.shade >= base + 3 ? 3 : 2 });
      else if (px.shade > 0 && under(dry, x, y) && !frayed(dry, x, y)) {
        buf.set(x, y, { ...px, ramp: 'thatch', shade: 1 });
      }
    }
  }
}

/** Turf on a mound in autumn: a step darker, with dry streaks; it never outshines the sward it stands on. */
export function dryTurf(buf: IndexBuffer, key: string): void {
  remap(buf, { grass: [0, 1, 1, 2, 3, 4].map((shade) => ['grass', shade] as const) });
  drySward(buf, key, TURF_TOP);
}
/** The lightest turf of a mound: nothing on it is a tuft. */
const TURF_TOP = 5;

type Fleck = readonly [RampName, number];
/** First flowers on a tile: white and pale yellow single px; one of the white ones dimmer, or the night is full of them. */
const BLOOMS: readonly Fleck[] = [
  ['plaster', 5],
  ['sky', 7],
  ['plaster', 4],
];
/** Wild tulips on the steppe. */
const TULIPS: readonly Fleck[] = [
  ['crimson', 4],
  ['gold', 3],
];

/** Strews one to `flecks.length` single px over the places `at`, spread over the tile. */
function strew(
  buf: IndexBuffer,
  at: readonly (readonly [number, number])[],
  flecks: readonly Fleck[],
  s: number,
): void {
  const count = 1 + Math.floor(rand2(0, 1, s) * flecks.length);
  flecks.slice(0, count).forEach(([ramp, shade], i) => {
    const px = at[Math.floor(((i + rand2(i, 0, s)) / flecks.length) * at.length)];
    if (px) buf.set(...px, { ...buf.get(...px), ramp, shade });
  });
}
const inner = (buf: IndexBuffer, x: number, y: number): boolean =>
  x > 1 && y > 1 && x < buf.width - 2 && y < buf.height - 2;

/**
 * Spring sward: the tufts a step lighter (grass 6 at most), one to three flowers a tile (as many on each would be a
 * grid); the summer's dry flecks are gone.
 */
export function freshSward(buf: IndexBuffer, key: string, base = 2): void {
  const sward: [number, number][] = [];
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const px = buf.get(x, y);
      if (px.ramp !== 'grass') continue;
      if (px.shade > base) buf.set(x, y, { ...px, ramp: 'grass', shade: Math.min(6, px.shade + 1) });
      else if (inner(buf, x, y)) sward.push([x, y]);
    }
  }
  if (sward.length >= (buf.width * buf.height) / 2) strew(buf, sward, BLOOMS, seedOf(`${key}:bloom`));
}

/** How many of the steppe's tussocks are green in spring. */
const GREENED = 0.34;
/**
 * The steppe in spring: a third of the tussocks (whole ones: a root of earth 1 and the blades over it) have come up
 * green (grass 3, the lit blades 4), a tulip or two a tile. The dry sward between them stays.
 */
export function freshSteppe(buf: IndexBuffer, key: string): void {
  const s = seedOf(`${key}:tulip`);
  const dry: [number, number][] = [];
  const root = (x: number, y: number): boolean => {
    const { ramp, shade } = buf.get(x, y);
    return ramp === 'earth' && shade === 1;
  };
  const green = new Map<string, readonly [number, number, number]>();
  for (let y = 0; y < buf.height; y++) {
    for (let x0 = 0, i = 0; x0 < buf.width; i++) {
      let x1 = x0;
      while (x1 < buf.width && root(x1, y)) x1++;
      if (x1 === x0) {
        x0++;
        continue;
      }
      // Blades lean right: up to 2 px past the root, 5 rows over it.
      if (rand2(i, y, s) < GREENED) {
        for (let r = Math.max(0, y - 5); r < y; r++) {
          for (let x = x0; x < Math.min(buf.width, x1 + 2); x++) {
            const { ramp, shade } = buf.get(x, r);
            if (ramp === 'thatch' && (shade >= 3 || (r >= y - 2 && shade >= 1))) {
              green.set(`${String(x)},${String(r)}`, [x, r, shade >= 3 ? 4 : 3]);
            }
          }
        }
      }
      x0 = x1;
    }
  }
  for (const [x, y, shade] of green.values()) buf.set(x, y, { ...buf.get(x, y), ramp: 'grass', shade });
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const px = buf.get(x, y);
      if (px.ramp === 'thatch' && px.shade === 2 && inner(buf, x, y)) dry.push([x, y]);
    }
  }
  strew(buf, dry, TULIPS, s);
}

/** Fallen leaves round a trunk: a flat ellipse of loose px, thinning outwards, behind whatever stands there. */
export function litter(
  buf: IndexBuffer,
  { cx, ground, rx, ry }: Readonly<Record<'cx' | 'ground' | 'rx' | 'ry', number>>,
  tones: readonly (readonly [RampName, number])[],
  key: string,
): void {
  const s = seedOf(`${key}:litter`);
  for (let y = ground - ry; y <= ground + ry; y++) {
    for (let x = cx - rx; x <= cx + rx; x++) {
      if (!buf.inBounds(x, y) || buf.get(x, y).ramp !== null) continue;
      const d = ((x - cx) / rx) ** 2 + ((y - ground) / ry) ** 2;
      if (d > 1 || rand2(x >> 1, y, s) > 0.6 * (1 - d)) continue;
      const tone = tones[Math.floor(rand2(x >> 1, y, s + 1) * tones.length)];
      if (tone) buf.set(x, y, { ramp: tone[0], shade: tone[1], material: 1, partId: 1 });
    }
  }
}

// ── bare trees ───────────────────────────────────────────────────────────────────────────────────────────────

/** Limb headings, left to right over the top: [dx, dy] px per step along the longer axis. */
const HEADINGS: readonly (readonly [number, number])[] = [
  [-1, 0.15],
  [-1, -0.3],
  [-1, -0.65],
  [-0.9, -1],
  [-0.5, -1],
  [-0.15, -1],
  [0.2, -1],
  [0.55, -1],
  [0.95, -1],
  [1, -0.6],
  [1, -0.25],
  [1, 0.15],
];

export interface Limb {
  readonly x: number;
  readonly y: number;
  /** Index into HEADINGS (0 left … 11 right). */
  readonly heading: number;
  readonly length: number;
  /** Px thick at its root; thins to 1 px. */
  readonly width: number;
  /** Times it forks. */
  readonly forks: number;
}

interface PxSink {
  set(x: number, y: number, ramp: RampName, shade: number): void;
}

/**
 * Bare limbs of a tree in winter: each runs on its heading with a wobble, thins, and forks into a stronger and a weaker
 * arm. Wood 2 on the lit upper left, wood 1 under it; snow (plaster 5) lies in broken runs on limbs at least 2 px thick
 * that are not too steep to hold it.
 */
export function bareLimbs(plot: PxSink, limbs: readonly Limb[], key: string): void {
  const rng = seededRng(`${key}:limbs`);
  const grow = (l: Limb): void => {
    const [dx, dy] = HEADINGS[Math.max(0, Math.min(HEADINGS.length - 1, l.heading))] ?? [0, -1];
    let { x, y } = l;
    let bend = 0;
    for (let i = 0; i < l.length; i++) {
      if (i % 5 === 4) bend = (rng() - 0.5) * 0.7;
      x += dx + (Math.abs(dy) >= 1 ? bend : 0);
      y += dy + (Math.abs(dy) < 1 ? bend * 0.5 : 0);
      const thick = Math.max(1, Math.round(l.width - (i / l.length) * (l.width - 1)));
      const steep = Math.abs(dy) >= 1 && Math.abs(dx) < 0.4;
      const holds = thick >= 2 && !steep && mod(i + Math.floor(l.x), 7) < 5;
      for (let t = 0; t < thick; t++) {
        const px = Math.round(x) + (steep || Math.abs(dy) >= 1 ? t : 0);
        const py = Math.round(y) + (steep || Math.abs(dy) >= 1 ? 0 : t);
        const upper = t === 0;
        if (upper && holds) plot.set(px, py, 'plaster', 5);
        else plot.set(px, py, 'wood', upper && l.heading < 7 ? 2 : 1);
      }
    }
    if (l.forks <= 0) return;
    const side = rng() < 0.5 ? -1 : 1;
    const arm = (turn: number, share: number): Limb => ({
      x,
      y,
      heading: l.heading + turn,
      length: Math.max(3, Math.round(l.length * share)),
      width: Math.max(1, l.width - 1),
      forks: l.forks - 1,
    });
    grow(arm(side, 0.8));
    grow(arm(-side * (l.forks > 1 ? 2 : 1), 0.62));
  };
  for (const l of limbs) grow(l);
}

// ── derived frames ───────────────────────────────────────────────────────────────────────────────────────────

export interface SeasonFrame {
  /** The host's frame, drawn; turn it in place. */
  readonly buffer: IndexBuffer;
  readonly params: GeneratorParams;
  /** Host stem with its variant (`khata.t1`). */
  readonly stem: string;
}

/**
 * The season a sheet dresses, by the sheet's name (`khortytsia-winter` → `winter`), and the prefix of its frame names:
 * `winter-<host frame>` is drawn instead of the host's frame, `winter-over-…` over it (`overWater`).
 */
export const seasonOf = (atlas: string): string => atlas.slice(atlas.lastIndexOf('-') + 1);

/**
 * A season's twin of `host`: the same size, anchor, frames and variants (or some of them), drawn by the host's own
 * generator with the host's own seed (another seed is another silhouette), then handed to `turn`. Companion layers fall
 * back to the summer ones in the game unless `layers` asks for their own.
 */
export function seasonal(
  host: SpriteGenerator,
  atlas: string,
  turn: (frame: SeasonFrame) => void,
  options: { readonly over?: true; readonly variants?: readonly string[]; readonly layers?: true } = {},
): SpriteGenerator {
  const variants = options.variants ?? host.variants;
  return {
    atlas,
    id: `${seasonOf(atlas)}-${options.over ? 'over-' : ''}${host.id}`,
    size: host.size,
    frames: host.frames,
    ...(variants ? { variants } : {}),
    ...(options.layers && host.layers ? { layers: host.layers } : {}),
    ...(host.anchor ? { anchor: host.anchor } : {}),
    generate(_rng, params) {
      const stem = params.variant === null ? host.id : `${host.id}.${params.variant}`;
      const name = `${stem}/${params.anim}/${String(params.frame).padStart(2, '0')}`;
      host.generate(seededRng(`${host.atlas}:${name}`), params);
      turn({ buffer: params.buffer, params, stem });
    },
  };
}

/**
 * The season's ground of a tile with open water, to lie over the summer tile: one frame without a water px (the water
 * of `host` keeps its shimmer and its own light underneath, and cannot change).
 */
export function overWater(
  host: SpriteGenerator,
  atlas: string,
  turn: (frame: SeasonFrame) => void,
  variants?: readonly string[],
): SpriteGenerator {
  const twin = seasonal(
    host,
    atlas,
    (f) => {
      const { buffer } = f;
      const bare: [number, number][] = [];
      for (let y = 0; y < buffer.height; y++) {
        for (let x = 0; x < buffer.width; x++) {
          const near = (dx: number, dy: number): boolean => {
            const [nx, ny] = [x + dx, y + dy];
            if (nx < 0 || ny < 0 || nx >= buffer.width || ny >= buffer.height) return false;
            return buffer.get(nx, ny).ramp === 'water';
          };
          // Foam and glints too: a px of another ramp with water on both sides, unless a stalk stands there.
          const { ramp } = buffer.get(x, y);
          const plant = ramp === 'grass' || ramp === 'foliage' || ramp === 'reed' || ramp === 'thatch';
          const glint = !plant && ((near(-1, 0) && near(1, 0)) || (near(0, -1) && near(0, 1)));
          const wet = near(0, 0) || glint;
          if (wet) bare.push([x, y]);
        }
      }
      turn(f);
      for (const [x, y] of bare) buffer.clear(x, y);
    },
    { over: true, ...(variants ? { variants } : {}) },
  );
  return { ...twin, frames: { idle: 1 } };
}

// ── the land's own sward ─────────────────────────────────────────────────────────────────────────────────────

/** The ground shade of the grass where it is not 2 (`GroundSpec.base`). */
export const SWARD_BASE: Readonly<Record<string, number>> = { meadow: 3, ditch: 3, val: 3, moat: 3, rampart: 3 };
/** Of land 1's ground tiles those with a sward: packed earth looks the same all year, the dry steppe has its own turn. */
export const swardTiles = (variants: readonly string[]): readonly string[] =>
  variants.filter((v) => !/^(steppe|maidan|earth)(-[bc])?$/.test(v));
export const STEPPE_TILES = ['steppe', 'steppe-b', 'steppe-c'] as const;

/** Land 2: the marsh's floor is dark and wet (1), so its grass above 2 is tufts; only the meadow stands at 3. */
export const LUH_SWARD_BASE: Readonly<Record<string, number>> = { meadow: 3 };
/** Tiles with a sward and no water: the isle's loam and the silt look the same all year. */
export const LUH_SWARD_TILES = [
  'meadow',
  'luh',
  'luh-b',
  'luh-c',
  'sedge-edge',
  'sedge-edge-b',
  'sedge-end',
  'sedge-edge-end',
] as const;
