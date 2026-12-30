// Building pictures of the lists (ADR 029): one still sheet per land, `atlases/<land>-thumbs.png` — a grid of 64-px
// cells, each with a 56×56 window on the building as it stands in the world. The one table the generator
// (assets-src/gen/lib/thumbs.ts) draws and the rows read, so the start loads no JSON for it. Pure.
import type { BuildingId, VillageId } from '../content/lands.ts';
import type { SichBuildingId } from '../content/sich.ts';

export type ThumbId = BuildingId | SichBuildingId;

const SICH = ['kurins', 'maidan', 'walls', 'treasury', 'church', 'cannonry', 'special'] as const;

/** The cells of each land's sheet, in order (a land without a sheet draws empty tiles). */
export const THUMBS = {
  khortytsia: ['field', 'garden', 'apiary', 'windmill', 'potter', 'smithy', 'tavern', 'fair', ...SICH],
  'velykyi-luh': ['hayfield', 'cattle', 'bort', 'smokehouse', 'reeds', 'boatyard', 'ferry', 'fishmarket', ...SICH],
} as const satisfies Partial<Record<VillageId, readonly ThumbId[]>>;
export type ThumbLand = keyof typeof THUMBS;

/** The picture's side and its cell's, px of the sheet; the margin keeps a scaled edge off the neighbour's px. */
export const THUMB = { px: 56, cell: 64, cols: 8, rows: 2 } as const;
export const THUMB_MARGIN = (THUMB.cell - THUMB.px) / 2;

/** The top-left px of picture `i` in the sheet. */
export const thumbAt = (i: number): { readonly x: number; readonly y: number } => ({
  x: (i % THUMB.cols) * THUMB.cell + THUMB_MARGIN,
  y: Math.floor(i / THUMB.cols) * THUMB.cell + THUMB_MARGIN,
});
