// The ground layer over the wardrobe (M6-14 review): laying the tiles anew leaves nothing of the old ones behind, and
// winter's night goes with the winter. The layer itself, with textures of no pixels (no renderer).
import { Rectangle, Sprite, Texture, TextureSource, type Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import type { WorldLayout } from '../../../src/content/villages/khortytsia.layout.ts';
import type { AgentPose } from '../../../src/render/agents/sim.ts';
import { dayCycle } from '../../../src/render/atmosphere/dayCycle.ts';
import { skyScene, mixAt, shiftTo } from '../../../src/render/atmosphere/weather.ts';
import { createGroundLayer } from '../../../src/render/layers/Ground.ts';
import type { LayerFrame } from '../../../src/render/layers/Layer.ts';
import { DEFAULT_SCENE, type SceneState } from '../../../src/render/scene.ts';
import { createWardrobe, SEASON_LOOKS, type SeasonLook, type Wardrobe } from '../../../src/render/season.ts';

// The moon's rim is a shader: it wants a canvas.
vi.mock('../../../src/render/fx/moonRim.ts', () => ({
  createMoonRim: () => ({ filter: {}, set: () => undefined, destroy: () => undefined }),
}));

const SIZE = { viewW: 391, viewH: 845, worldW: 1200, horizon: 220 };

/** Every frame a layout can ask for, made on demand. */
class AnyFrames extends Map<string, Texture> {
  readonly source = new TextureSource({ width: 256, height: 256 });
  override get(name: string): Texture {
    const known = super.get(name);
    if (known) return known;
    const made = new Texture({ label: name, source: this.source, frame: new Rectangle(0, 0, 64, 32) });
    this.set(name, made);
    return made;
  }
}

function world(layout: WorldLayout) {
  const handed = new Map<string, Texture>();
  const wardrobe: Wardrobe = createWardrobe(new AnyFrames());
  const layer = createGroundLayer({
    layout,
    frame: (name) => {
      const t = wardrobe.find(name);
      if (!t) throw new Error(name);
      handed.set(name, t);
      return t;
    },
    lessMotion: () => true,
    quality: 'med',
  });
  const show = (
    minutes: number,
    season: SeasonLook | null,
    scene: Partial<SceneState> = {},
    agents: AgentPose[] = [],
  ) => {
    const frame: LayerFrame = {
      minutes,
      seconds: 0,
      agents,
      ambient: 0,
      cycle: dayCycle(minutes),
      sky: {
        mix: mixAt(
          shiftTo(null, skyScene({ weather: 'clear', season: 'summer', fixedWind: null }, DEFAULT_SCENE).look, 0),
          0,
        ),
        thunder: false,
        flash: 0,
        rainbow: 0,
      },
      season,
      mayPaint: () => true,
      camX: 0,
      cameraMoving: false,
      nowMs: 0,
      scene: { ...DEFAULT_SCENE, ...scene },
      skyY: 0,
    };
    layer.update(frame);
  };
  /** Sprites that hear of a change in the textures handed out. */
  const listeners = (): number => [...handed.values()].reduce((n, t) => n + t.listenerCount('update'), 0);
  return { layer, show, listeners };
}
const sprites = (root: Container): Sprite[] =>
  root.children.flatMap((c) => [...(c instanceof Sprite ? [c] : []), ...sprites(c)]);

describe('tiles laid anew', () => {
  for (const [name, layout] of [
    ['khortytsia', KHORTYTSIA_WORLD],
    ['velykyi-luh', LUH_WORLD],
  ] as const)
    it(`${name}: resizes and a new water level leave no old sprite held by a texture`, () => {
      const { layer, show, listeners } = world(layout);
      layer.resize(SIZE);
      show(780, null, { water: 'mid' });
      const before = listeners();
      for (let i = 0; i < 3; i++) layer.resize(SIZE);
      show(780, null, { water: 'high' });
      show(780, null, { water: 'mid' });
      expect(listeners()).toBe(before);
    });

  it('a figure that leaves the scene is let go', () => {
    const { layer, show, listeners } = world(KHORTYTSIA_WORLD);
    layer.resize(SIZE);
    show(780, null);
    const before = listeners();
    show(780, null, {}, [{ id: 1, sprite: 'selianyn.a', x: 40, ground: 60, facing: 1, anim: 'idle', frame: 0 }]);
    show(780, null);
    expect(listeners()).toBe(before);
  });
});

describe('the season’s night on the ground', () => {
  const winter = SEASON_LOOKS.winter;
  if (!winter) throw new Error('winter has a look');

  it('leaving winter at night leaves nothing dimmed: tiles, decals and the plots that are ground', () => {
    const { layer, show } = world(KHORTYTSIA_WORLD);
    layer.resize(SIZE);
    const dimmed = (): number => sprites(layer.container).filter((s) => s.tint !== 0xffffff).length;
    show(23 * 60, null);
    const summer = dimmed();
    show(23 * 60, winter);
    expect(dimmed()).toBeGreaterThan(summer + 100);
    show(23 * 60, null);
    expect(dimmed()).toBe(summer);
  });
});
