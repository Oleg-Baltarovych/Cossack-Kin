// Master palette for `pnpm sprites` (assets-src/palettes/master.json, art bible). Generators address colors
// as (ramp, index); OKLab-nearest is only for external RGB sources (.aseprite / .px), plan §0. A land atlas may add
// its own ramps (`assets-src/palettes/<land>.json`, `extendPalette`).

export interface Palette {
  /** Ramp names in file order. */
  readonly rampNames: readonly string[];
  /** Ramp → colors dark → light as 0xRRGGBB. */
  readonly ramps: ReadonlyMap<string, readonly number[]>;
  /** Every palette color (0xRRGGBB) → its first (ramp, index). */
  readonly colors: ReadonlyMap<number, { readonly ramp: string; readonly index: number }>;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Validates and loads a parsed palette file (`{ ramps: { name: ["#rrggbb", …] } }`). */
export function loadPalette(json: unknown): Palette {
  const rampsJson = typeof json === 'object' && json !== null ? (json as { ramps?: unknown }).ramps : undefined;
  if (typeof rampsJson !== 'object' || rampsJson === null) throw new Error('palette: missing "ramps" object');
  const ramps = new Map<string, number[]>();
  const colors = new Map<number, { ramp: string; index: number }>();
  for (const [name, list] of Object.entries(rampsJson)) {
    if (!Array.isArray(list) || list.length === 0) throw new Error(`palette: ramp "${name}" is not a color list`);
    const values = list.map((hex: unknown, index) => {
      if (typeof hex !== 'string' || !HEX.test(hex)) {
        throw new Error(`palette: ramp "${name}"[${String(index)}] = ${JSON.stringify(hex)} is not #rrggbb`);
      }
      const rgb = Number.parseInt(hex.slice(1), 16);
      if (!colors.has(rgb)) colors.set(rgb, { ramp: name, index });
      return rgb;
    });
    ramps.set(name, values);
  }
  return { rampNames: [...ramps.keys()], ramps, colors };
}

/** A land's own palette: the master ramps plus the land's (`assets-src/palettes/<land>.json`), for one atlas. */
export interface LandPalette {
  readonly atlas: string;
  readonly palette: Palette;
}

const hexOf = (rgb: number): string => `#${rgb.toString(16).padStart(6, '0')}`;

/**
 * Appends a land palette file (`{ atlas, ramps }`) to `base` (plan M5 Q13). The land's ramps come after the master's,
 * so every master ramp keeps its index; a ramp name or a colour the master already has is an error. The land's ramps
 * exist for its atlas only: a generator of another atlas that uses one fails on the unknown ramp.
 */
export function extendPalette(base: Palette, json: unknown): LandPalette {
  // Untrusted JSON: the cast only names the fields to read; both stay `unknown` until checked.
  const file = typeof json === 'object' && json !== null ? (json as { atlas?: unknown; ramps?: unknown }) : {};
  if (typeof file.atlas !== 'string') throw new Error('land palette: missing "atlas"');
  const land = loadPalette({ ramps: file.ramps });
  for (const name of land.rampNames) {
    if (base.ramps.has(name)) throw new Error(`land palette ${file.atlas}: ramp "${name}" is already in the master`);
  }
  for (const rgb of land.colors.keys()) {
    if (base.colors.has(rgb)) throw new Error(`land palette ${file.atlas}: ${hexOf(rgb)} is already in the master`);
  }
  const ramps: Record<string, string[]> = {};
  for (const [name, colors] of [...base.ramps, ...land.ramps]) ramps[name] = colors.map(hexOf);
  return { atlas: file.atlas, palette: loadPalette({ ramps }) };
}

/** OKLab (Björn Ottosson) of a 0xRRGGBB color. */
export function toOklab(rgb: number): readonly [number, number, number] {
  const lin = (c: number): number => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const r = lin((rgb >> 16) & 0xff);
  const g = lin((rgb >> 8) & 0xff);
  const b = lin(rgb & 0xff);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Palette color (0xRRGGBB) nearest to `rgb` in OKLab; ties go to the earlier color in file order. */
export function nearestColor(palette: Palette, rgb: number): number {
  if (palette.colors.has(rgb)) return rgb;
  const [l, a, b] = toOklab(rgb);
  let best = -1;
  let bestDist = Infinity;
  for (const color of palette.colors.keys()) {
    const [l2, a2, b2] = toOklab(color);
    const dist = (l - l2) ** 2 + (a - a2) ** 2 + (b - b2) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = color;
    }
  }
  return best;
}
