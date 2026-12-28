// The falling leaves as the fx layer draws them (plan M6-14): there in autumn, gone with it, none for «менше руху», and
// the particle claim counts what is drawn. The layer itself, with textures of no pixels (no renderer).
import { Rectangle, Sprite, Texture, TextureSource, type Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { QUALITY_TIERS } from '../../../src/render/atmosphere/config.ts';
import { dayCycle } from '../../../src/render/atmosphere/dayCycle.ts';
import { mixAt, shiftTo, skyScene } from '../../../src/render/atmosphere/weather.ts';
import { particles } from '../../../src/render/fx/registry.ts';
import { createFxLayer } from '../../../src/render/layers/Fx.ts';
import { DEFAULT_SCENE } from '../../../src/render/scene.ts';
import { SEASON_LOOKS, type SeasonLook } from '../../../src/render/season.ts';

const NOON = 13 * 60;
const SKY = {
  mix: mixAt(
    shiftTo(null, skyScene({ weather: 'clear', season: 'summer', fixedWind: null }, DEFAULT_SCENE).look, 0),
    0,
  ),
  thunder: false,
  flash: 0,
  rainbow: 0,
};
const autumn = SEASON_LOOKS.autumn ?? null;
/** The same autumn with nothing in the air: what the chimneys alone claim. */
const bare = autumn && { ...autumn, leaves: false };

/** The fx layer over the whole world, no leaf out of view. */
function fx(layout = KHORTYTSIA_WORLD, missing: (name: string) => boolean = () => false) {
  const source = new TextureSource({ width: 256, height: 256 });
  const texture = (name: string): Texture =>
    new Texture({ label: name, source, frame: new Rectangle(0, 0, 2, 1), defaultAnchor: { x: 0, y: 0 } });
  let still = false;
  const layer = createFxLayer({
    layout,
    frame: texture,
    extra: (name) => (missing(name) ? null : texture(name)),
    lessMotion: () => still,
    quality: 'med',
  });
  layer.resize({ viewW: layout.width, viewH: 845, worldW: layout.width, horizon: 220 });
  const leaves = (): Container | undefined => layer.container.children.find((c) => c.label === 'leaves');
  return {
    layer,
    show: (season: SeasonLook | null, ambient = 20) => {
      layer.update({
        minutes: NOON,
        seconds: ambient,
        agents: [],
        ambient,
        cycle: dayCycle(NOON),
        sky: SKY,
        season,
        mayPaint: () => true,
        camX: 0,
        cameraMoving: false,
        nowMs: 0,
        scene: DEFAULT_SCENE,
        skyY: 0,
      });
    },
    setStill: (on: boolean) => {
      still = on;
    },
    drawn: () => (leaves()?.children ?? []).filter((c): c is Sprite => c instanceof Sprite && c.visible),
    held: () => leaves()?.children.length,
  };
}

describe('the leaves of the fx layer', () => {
  for (const [name, layout] of [
    ['khortytsia', KHORTYTSIA_WORLD],
    ['velykyi-luh', LUH_WORLD],
  ] as const)
    it(`${name}: autumn draws leaves of the season's sheet, in the world, and claims them`, () => {
      const { layer, show, drawn } = fx(layout);
      show(bare);
      const smoke = particles.active;
      show(autumn);
      expect(particles.active - smoke).toBe(QUALITY_TIERS.med.leaves);
      expect(drawn().length).toBeGreaterThan(0);
      for (const s of drawn()) {
        expect(s.texture.label).toMatch(/^leaf\.[abc]\/idle\/0[01]$/);
        expect(s.y).toBeGreaterThan(0);
      }
      layer.destroy();
    });

  it('they fall: a second later they are elsewhere', () => {
    const { layer, show, drawn } = fx();
    const at = (): number[] => drawn().map((s) => s.y);
    show(autumn, 20);
    const before = at();
    show(autumn, 21);
    expect(at()).not.toEqual(before);
    layer.destroy();
  });

  it('«менше руху» hides them and claims none', () => {
    const { layer, show, setStill, drawn } = fx();
    show(autumn);
    setStill(true);
    show(autumn);
    expect(drawn()).toEqual([]);
    expect(particles.active).toBe(0);
    layer.destroy();
  });

  it('they go with the season: no sprite is held after it', () => {
    const { layer, show, held } = fx();
    show(null);
    const smoke = particles.active;
    show(autumn);
    expect(held()).toBe(QUALITY_TIERS.med.leaves);
    for (const next of [null, SEASON_LOOKS.spring ?? null]) {
      show(autumn);
      show(next);
      expect(held()).toBe(0);
      expect(particles.active).toBe(smoke);
    }
    layer.destroy();
  });

  it('a sheet that lacks a leaf: none drawn, none claimed', () => {
    const { layer, show, drawn } = fx(KHORTYTSIA_WORLD, (name) => name.startsWith('leaf.c'));
    show(bare);
    const smoke = particles.active;
    show(autumn);
    expect(drawn()).toEqual([]);
    expect(particles.active).toBe(smoke);
    layer.destroy();
  });
});
