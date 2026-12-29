// The lists' building pictures (ADR 029; the cells: src/ui/thumbs.ts): each is a 56×56 window on the world's own sprites,
// drawn by their generators, so a redrawn building brings its picture along. One standalone sheet per land.
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';
import { THUMB, THUMBS, thumbAt, type ThumbLand } from '../../../src/ui/thumbs.ts';
import { createIndexBuffer, type IndexBuffer } from './buffer.ts';
import { seededRng } from './rng.ts';
import type { SpriteGenerator } from './types.ts';

/** A sprite in a picture: its frame's top-left px in the 56×56 window (parts later in the list lie in front). */
export interface ThumbPart {
  readonly gen: SpriteGenerator;
  readonly variant?: string;
  readonly x: number;
  readonly y: number;
}

/** The sheet of `land`: `parts` of each of its buildings. */
export function thumbSheet<L extends ThumbLand>(
  land: L,
  pictures: Readonly<Record<(typeof THUMBS)[L][number], readonly ThumbPart[]>>,
): SpriteGenerator {
  const atlas = `${land}-thumbs`;
  const palette = loadSpritePalettes().forAtlas(atlas);

  const draw = (
    part: ThumbPart,
    rampSize: (ramp: Parameters<IndexBuffer['set']>[2]['ramp']) => number,
  ): IndexBuffer => {
    const { gen, variant = null } = part;
    const make = (): IndexBuffer => createIndexBuffer(gen.size.w, gen.size.h, palette);
    const buffer = make();
    const anim = Object.keys(gen.frames)[0] ?? 'idle';
    const entity = variant === null ? gen.id : `${gen.id}.${variant}`;
    const layers = Object.fromEntries((gen.layers ?? []).map((l) => [l, make()]));
    // The world's own seed (tools/lib/sprites/atlas.ts): the picture is the building the player sees.
    gen.generate(seededRng(`${gen.atlas}:${entity}/${anim}/00`), { variant, anim, frame: 0, buffer, layers, rampSize });
    return buffer;
  };

  return {
    atlas,
    id: atlas,
    size: { w: THUMB.cols * THUMB.cell, h: THUMB.rows * THUMB.cell },
    frames: { idle: 1 },
    standalone: true,
    anchor: { x: 0, y: 0 },
    generate(_rng, { buffer, rampSize }) {
      const ids: readonly (keyof typeof pictures)[] = THUMBS[land];
      ids.forEach((id, i) => {
        const cell = thumbAt(i);
        for (const part of pictures[id]) {
          const src = draw(part, rampSize);
          for (let y = 0; y < THUMB.px; y++) {
            for (let x = 0; x < THUMB.px; x++) {
              if (!src.inBounds(x - part.x, y - part.y)) continue;
              const px = src.get(x - part.x, y - part.y);
              if (px.ramp !== null) buffer.set(cell.x + x, cell.y + y, { ramp: px.ramp, shade: px.shade });
            }
          }
        }
      });
    },
  };
}
