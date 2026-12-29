// The building cards' pictures (ADR 029): one sheet per land whose cells are exactly the land's buildings, each cell
// holding a drawn picture inside its 56×56 window (the margin round it clear, so a scaled edge never shows a neighbour).
import { describe, expect, it } from 'vitest';
import khortytsia from '../../../assets-src/gen/khortytsia-thumbs/index.ts';
import velykyiLuh from '../../../assets-src/gen/velykyi-luh-thumbs/index.ts';
import { landOf } from '../../../src/content/lands.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { THUMB, thumbAt, THUMBS, type ThumbLand } from '../../../src/ui/thumbs.ts';
import { buildAtlases } from '../../../tools/lib/sprites/atlas.ts';
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';
import { decodePng } from '../../../tools/lib/png.ts';

const GENERATORS = { khortytsia, 'velykyi-luh': velykyiLuh } as const satisfies Record<ThumbLand, unknown>;
/** The least share of a cell's window its picture covers: less reads as an empty tile. */
const MIN_COVER = 0.15;

describe.each(Object.keys(GENERATORS) as ThumbLand[])('thumbs of %s', (land) => {
  it('a cell for every farm and Sich building, no more', () => {
    const want = [...landOf(land).buildingIds, ...SICH_BUILDINGS.map((b) => b.id)];
    expect([...THUMBS[land]].sort()).toEqual([...want].sort());
    expect(THUMBS[land].length).toBeLessThanOrEqual(THUMB.cols * THUMB.rows);
  });

  it('every picture is drawn, inside its window', () => {
    const [atlas] = buildAtlases([GENERATORS[land]], loadSpritePalettes().forAtlas(`${land}-thumbs`));
    const img = decodePng(atlas?.png ?? Buffer.alloc(0));
    expect([img.width, img.height]).toEqual([THUMB.cols * THUMB.cell, THUMB.rows * THUMB.cell]);
    const covered = new Set<number>();
    THUMBS[land].forEach((id, i) => {
      const at = thumbAt(i);
      let n = 0;
      for (let y = at.y; y < at.y + THUMB.px; y++)
        for (let x = at.x; x < at.x + THUMB.px; x++) {
          covered.add(y * img.width + x);
          if ((img.data[(y * img.width + x) * 4 + 3] ?? 0) > 0) n += 1;
        }
      expect(n / THUMB.px ** 2, id).toBeGreaterThan(MIN_COVER);
    });
    for (let p = 0; p < img.width * img.height; p++)
      if (!covered.has(p) && (img.data[p * 4 + 3] ?? 0) > 0)
        throw new Error(`px ${String(p % img.width)},${String(Math.floor(p / img.width))} outside every window`);
  });
});

it('the sheets ship under the names the rows read', () => {
  expect(Object.values(GENERATORS).map((g) => g.atlas)).toEqual(Object.keys(THUMBS).map((l) => `${l}-thumbs`));
});
