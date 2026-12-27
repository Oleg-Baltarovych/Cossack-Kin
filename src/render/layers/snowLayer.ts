// Snow in the light layer (M6-13, SPEC §6.3: winter's rain): two grids of a seamless flake tile scrolled in whole px, like
// the rain's streaks — no particles, no shader pass; ungraded, so the colour comes from SNOW_LOOKS per key. The snow
// lying on roofs and ground is the season's art (M6-14), not the weather's.
import { Container } from 'pixi.js';
import { SNOW, SNOW_LOOKS } from '../atmosphere/config.ts';
import type { DayCycle } from '../atmosphere/dayCycle.ts';
import { flakeOffset, paintFlakeTile } from '../atmosphere/snow.ts';
import { rampColor } from '../palette.ts';
import type { LayerSize } from './Layer.ts';
import { bufferTexture, tileGrid } from './rainLayer.ts';

export interface Snow {
  readonly container: Container;
  resize(size: LayerSize): void;
  /** `wind` 0…1 leans the fall; `level` 0…1: how much of the snow falls. */
  update(seconds: number, cycle: DayCycle, wind: number, level: number): void;
  /** The far flakes go with the rain's far streaks (ART-18: off on low). */
  setBudget(far: boolean): void;
  dispose(): void;
}

export function createSnow(): Snow {
  const container = new Container({ label: 'snow' });
  const layers = ([SNOW.far, SNOW.near] as const).map((spec, i) => {
    const grid = new Container({ label: i === 0 ? 'snow-far' : 'snow-near' });
    container.addChild(grid);
    const pixels = paintFlakeTile(SNOW.tile, spec.count, spec.size, 5 + i * 7);
    return { spec, grid, tile: bufferTexture(SNOW.tile, SNOW.tile, pixels) };
  });
  return {
    container,
    resize: (size) => {
      for (const { grid, tile } of layers) tileGrid(grid, tile, size);
    },
    update: (seconds, cycle, wind, level) => {
      container.visible = level > 0;
      if (level <= 0) return;
      const tint = rampColor(...SNOW_LOOKS[cycle.t < 0.5 ? cycle.keyA : cycle.keyB]);
      for (const { spec, grid } of layers) {
        const o = flakeOffset(seconds, spec, SNOW.tile, SNOW.slant * wind);
        grid.position.set(o.x, o.y);
        grid.alpha = spec.alpha * level;
        grid.tint = tint;
      }
    },
    setBudget: (far) => {
      const back = layers[0];
      if (back) back.grid.visible = far;
    },
    dispose: () => {
      container.destroy({ children: true });
      for (const { tile } of layers) tile.destroy(true);
    },
  };
}
