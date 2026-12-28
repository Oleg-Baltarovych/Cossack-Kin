// Night light map (M4-15a, ADR 015): the warm light of fires, windows, guards' torches and the beacon is no longer
// a sprite over the scene (ART-16 drew it in the light layer, over the agents) but a logical-size render target the
// world grade reads (`LitGradeFilter`: out = mix(grade(c), fire(c), L), L = the map's alpha). Drawn before the world
// only while the pools are on (emissive past POOLS.from); by day the grade gets no map and the pass is skipped.
// - Ground pools keep their ART-16 textures (white here, alpha = the Bayer-dithered step) and flicker; overlaps
//   combine with `max` (one batch).
// - Agents are lit as a whole (step 5): each lit figure is a silhouette, erased then drawn at its one `lightAt` level,
//   so a figure never carries the pool's dither.
import { BufferImageSource, Container, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import type { WorldLayout } from '../content/villages/khortytsia.layout.ts';
import { POOLS, TORCH_LIGHT } from './atmosphere/config.ts';
import type { DayCycle } from './atmosphere/dayCycle.ts';
import { emissiveLevel } from './atmosphere/emissive.ts';
import {
  lightAt,
  lightLevel,
  paintPool,
  paintSpill,
  propLights,
  torchLight,
  type LitSpot,
  type NightLight,
} from './atmosphere/nightLights.ts';
import type { AgentPose } from './agents/sim.ts';
import { layerOffset } from './camera.ts';
import { propFrames, type Figure } from './layers/Ground.ts';
import { plotShown, type SceneState } from './scene.ts';

/** How far the pools are on (0 by day and at golden hour, 1 from full night): ART-16, `POOLS.from`. */
export function poolLevel(cycle: DayCycle): number {
  return Math.max(0, (emissiveLevel(cycle) - POOLS.from) / (1 - POOLS.from));
}

export interface LightMapFrame {
  readonly cycle: DayCycle;
  /** Atmosphere seconds (the flicker; pinned under `?freeze`). */
  readonly ambient: number;
  readonly camX: number;
  readonly scene: SceneState;
  readonly agents: readonly AgentPose[];
}

export interface LightMap {
  /** The map's texture source: what the grade reads while `update` returned true. */
  readonly source: RenderTexture['source'];
  resize(width: number, height: number, horizon: number): void;
  /** Lays the lights out for this frame; false = no light tonight (the grade gets no map, nothing to render). */
  update(frame: LightMapFrame): boolean;
  /** Draws the map (only after an `update` that returned true). */
  render(renderer: Renderer): void;
  /** The lights on this frame with their levels (world px), for `lightAt`. */
  spots(): readonly LitSpot[];
  /** Figures lit this frame (dev/test stats). */
  lit(): number;
  /** What `render` draws (the season's turn reaches its silhouettes, render/season.ts). */
  readonly container: Container;
  destroy(): void;
}

export interface LightMapOptions {
  readonly layout: WorldLayout;
  /** Scene atlas lookup, `null` for a missing frame (which props have a night mask, and its width). */
  readonly findFrame: (name: string) => Texture | null;
  /** The agents' figures by agent id, kept by the ground layer (step 5: lit as a whole). */
  readonly figures?: ReadonlyMap<number, Figure>;
  /** Dev/test: full light at px (0, h − 2) and (w − 2, h − 2) of the map (`?lightprobe`, the grade's mapping check). */
  readonly probe?: boolean;
}

export function createLightMap({ layout, findFrame, figures, probe = false }: LightMapOptions): LightMap {
  const rt = RenderTexture.create({
    width: 1,
    height: 1,
    resolution: 1,
    scaleMode: 'nearest',
    antialias: false,
  });
  const root = new Container({ label: 'light-map' });
  const pools = new Container({ label: 'light-pools' });
  // Lit figures: their silhouettes first clear the pools' dither (erase), then carry one level each (normal, in their
  // Y order so the front figure wins where two overlap). Two batches (the people atlas), only while someone is lit.
  const erased = new Container({ label: 'light-figures-erase' });
  const shapes = new Container({ label: 'light-figures', sortableChildren: true });
  root.addChild(pools, erased, shapes);
  const silhouettes: { erase: Sprite; shape: Sprite }[] = [];
  let litFigures = 0;
  const silhouette = (i: number, of: Sprite, offset: number, level: number, fade: number): void => {
    let pair = silhouettes[i];
    if (!pair) {
      const erase = new Sprite({ roundPixels: true });
      erase.blendMode = 'erase';
      const shape = new Sprite({ roundPixels: true });
      erased.addChild(erase);
      shapes.addChild(shape);
      pair = { erase, shape };
      silhouettes[i] = pair;
    }
    for (const s of [pair.erase, pair.shape]) {
      s.visible = true;
      s.texture = of.texture;
      s.anchor.copyFrom(of.anchor);
      s.scale.copyFrom(of.scale);
      s.position.set(of.x + offset, of.y);
    }
    // A fading figure (a squad man in the gate's passage) carries its fade into the map too.
    pair.shape.alpha = level * fade;
    pair.shape.zIndex = of.zIndex;
  };
  // One white texture per pool size, shared by its sprites (alpha = the dithered step).
  const textures = new Map<string, Texture>();
  const poolTexture = (rx: number, ry: number, spill: boolean): Texture => {
    const key = `${spill ? 's' : 'p'}:${String(rx)}:${String(ry)}`;
    let texture = textures.get(key);
    if (!texture) {
      const img = (spill ? paintSpill : paintPool)(rx, ry, 0xffffff);
      const source = new BufferImageSource({
        resource: img.pixels,
        width: img.w,
        height: img.h,
        format: 'rgba8unorm',
        alphaMode: 'premultiplied-alpha',
        scaleMode: 'nearest',
        autoGenerateMipmaps: false,
      });
      texture = new Texture({ source });
      textures.set(key, texture);
    }
    return texture;
  };
  const poolSprite = (light: NightLight): Sprite => {
    const sprite = new Sprite({ texture: poolTexture(light.rx, light.ry, light.spill), roundPixels: true });
    // A spill's top row (the wall foot) sits on its row; a round pool centres on it.
    sprite.anchor.set(0.5, light.spill ? 0 : 0.5);
    sprite.blendMode = 'max';
    pools.addChild(sprite);
    return sprite;
  };
  // Each light keeps one mutable spot (its level this frame): the frame path allocates nothing.
  type Spot = { -readonly [K in keyof LitSpot]: LitSpot[K] };
  const props = propLights(layout, (sprite) => findFrame(propFrames(sprite).emissive)?.width ?? null).map((p) => ({
    prop: p.prop,
    spot: { ...p.light, level: 0 },
    sprite: poolSprite(p.light),
  }));
  // Guards' torches (M2-19): one pool per guard holding a torch this frame, made on first need and reused.
  const torches: { sprite: Sprite; spot: Spot }[] = [];
  const torch = (i: number, pose: AgentPose): { sprite: Sprite; spot: Spot } => {
    const known = torches[i];
    if (known) {
      torchLight(pose, known.spot);
      return known;
    }
    const light = torchLight(pose);
    const made = { sprite: poolSprite(light), spot: { ...light, level: 0 } };
    torches[i] = made;
    return made;
  };
  let horizon = 0;
  /** The lights on this frame (reused). */
  const lit: LitSpot[] = [];
  // Dev/test only: compiled out of production with `__CK_DEBUG__`.
  const probes =
    __CK_DEBUG__ && probe
      ? [0, 1].map(() => {
          const s = new Sprite({ texture: Texture.WHITE, roundPixels: true });
          s.blendMode = 'max';
          root.addChild(s);
          return s;
        })
      : [];

  return {
    container: root,
    source: rt.source,
    resize(width, height, h) {
      rt.resize(width, height, 1);
      horizon = h;
      probes.forEach((s, i) => s.position.set(i === 0 ? 0 : width - 2, height - 2));
    },
    update({ cycle, ambient, camX, scene, agents }) {
      const level = poolLevel(cycle);
      lit.length = 0;
      litFigures = 0;
      if (level <= 0) return false;
      const offset = layerOffset(camX, 1);
      const place = (sprite: Sprite, spot: Spot): void => {
        spot.level = lightLevel(spot, ambient, level);
        sprite.position.set(spot.x + offset, horizon + spot.ground);
        sprite.alpha = spot.level;
        if (spot.level > 0) lit.push(spot);
      };
      for (const p of props) {
        // A window pool only in front of a building that stands (M1-19).
        p.sprite.visible = plotShown(p.prop.plot, scene.tiers, scene.variants);
        if (p.sprite.visible) place(p.sprite, p.spot);
      }
      let n = 0;
      for (const pose of agents) {
        if (pose.anim !== 'torch' || n >= TORCH_LIGHT.max) continue;
        const t = torch(n, pose);
        n += 1;
        t.sprite.visible = true;
        place(t.sprite, t.spot);
      }
      for (let i = n; i < torches.length; i++) {
        const t = torches[i];
        if (t) t.sprite.visible = false;
      }
      // Figures: one level at the feet (no dither), the корогва with its bearer.
      let k = 0;
      if (figures) {
        for (const pose of agents) {
          const figure = figures.get(pose.id);
          if (!figure?.sprite.visible || !figure.sprite.renderable) continue;
          const at = lightAt(lit, pose.x, pose.ground);
          if (at <= 0) continue;
          litFigures += 1;
          silhouette(k++, figure.sprite, offset, at, figure.sprite.alpha);
          const { cloth } = figure;
          if (cloth?.visible && cloth.renderable) silhouette(k++, cloth, offset, at, cloth.alpha);
        }
      }
      for (let i = k; i < silhouettes.length; i++) {
        const pair = silhouettes[i];
        if (pair) pair.erase.visible = pair.shape.visible = false;
      }
      return true;
    },
    render(renderer) {
      renderer.render({ container: root, target: rt, clear: true, clearColor: [0, 0, 0, 0] });
    },
    spots: () => lit,
    lit: () => litFigures,
    destroy() {
      root.destroy({ children: true });
      for (const texture of textures.values()) texture.destroy(true);
      textures.clear();
      rt.destroy(true);
    },
  };
}
