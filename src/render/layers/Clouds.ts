// Layer 1 — clouds (parallax 0.1, ART-07). Volumetric cloud sprites (`cloud.<variant>` in the scene atlas) drift
// right with the wind and wrap around the layer's width; their base rows sit at a share of the sky height, so the
// layout follows the horizon on every phone. Clouds low over the horizon are squashed and see-through (far away).
// Per key (CLOUD_LOOKS): a brightness multiply before the LUT (dark masses at dusk and night) and a tinted rim frame
// along the underside and sun side (glow of a low sun). The ground's cloud shadows live in Ground.ts. A `cloudMask`
// for light shafts comes with ART-10.
// The clouds are the clear sky's own (ART-17: none in rain or fog). As the weather changes (M6-13) they dissolve on the
// sky's own grid: an `erase` strip over the group cuts the px whose sky is no longer clear — a sprite alpha would flare
// (the grade does not re-multiply half-transparent px over the sky).
import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { CLOUD_LOOKS, CLOUD_WRAP_MARGIN, CLOUDS, LOW_CLOUD, type CloudPlacement } from '../atmosphere/config.ts';
import type { DayCycle } from '../atmosphere/dayCycle.ts';
import { dissolveAt, ditherBounds } from '../atmosphere/weather.ts';
import { layerOffset } from '../camera.ts';
import { rampColor } from '../palette.ts';
import { contentWidth, createLayer, type LayerSize, type WorldLayer } from './Layer.ts';

const PARALLAX = 0.1;

/**
 * Whole-px x of a cloud's pivot after `seconds` of drift, wrapped into [−margin, span + margin): a cloud that leaves
 * on the right re-enters from the left.
 */
export function cloudX(cloud: CloudPlacement, seconds: number, span: number, margin = CLOUD_WRAP_MARGIN): number {
  const period = span + 2 * margin;
  const raw = cloud.x + margin + cloud.speed * seconds;
  return Math.round((((raw % period) + period) % period) - margin);
}

const channel = (c: number, shift: number): number => (c >> shift) & 0xff;
const mix = (a: number, b: number, t: number): number => {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    out |= Math.round(channel(a, shift) + (channel(b, shift) - channel(a, shift)) * t) << shift;
  }
  return out;
};

/** Cloud tint (grey brightness), rim tint and rim alpha for the blend of two keys. */
export function cloudLook(cycle: DayCycle): { tint: number; rimTint: number; rimAlpha: number } {
  const a = CLOUD_LOOKS[cycle.keyA];
  const b = CLOUD_LOOKS[cycle.keyB];
  const brightness = a.brightness + (b.brightness - a.brightness) * cycle.t;
  const grey = Math.round(Math.min(1, Math.max(0, brightness)) * 255);
  return {
    tint: (grey << 16) | (grey << 8) | grey,
    rimTint: mix(rampColor(...a.rim), rampColor(...b.rim), cycle.t),
    rimAlpha: a.rimAlpha + (b.rimAlpha - a.rimAlpha) * cycle.t,
  };
}

/** Rows of the cut's strip: the dissolve's pattern repeats every 4. */
const CUT_ROWS = 4;

/** The cut over the view: one strip texture stacked down to the horizon, repainted per step; made while a sky changes. */
function createCut(viewW: number, rows: number) {
  const pixels = new Uint8Array(viewW * CUT_ROWS * 4);
  const source = new BufferImageSource({
    resource: pixels,
    width: viewW,
    height: CUT_ROWS,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    autoGenerateMipmaps: false,
  });
  const texture = new Texture({ source });
  const container = new Container({ label: 'clouds-cut' });
  for (let y = -CUT_ROWS; y < rows; y += CUT_ROWS) {
    const strip = new Sprite({ texture, roundPixels: true, blendMode: 'erase' });
    strip.y = y;
    container.addChild(strip);
  }
  let shown = Number.NaN;
  return {
    container,
    /** Cuts every px whose sky is not clear at `clear`. */
    set(clear: number): void {
      if (clear === shown) return;
      shown = clear;
      for (let i = 0; i < viewW * CUT_ROWS; i++)
        pixels.fill(dissolveAt(i % viewW, Math.floor(i / viewW)) < clear ? 0 : 255, i * 4, i * 4 + 4);
      source.update();
    },
    destroy(): void {
      container.destroy({ children: true });
      texture.destroy(true);
    },
  };
}

export function createCloudsLayer(frame: (name: string) => Texture): WorldLayer {
  return createLayer('clouds', PARALLAX, (container) => {
    const group = new Container({ label: 'clouds' });
    container.addChild(group);
    let cut: ReturnType<typeof createCut> | null = null;
    let view = { w: 0, h: 0 };
    const dropCut = (): void => {
      cut?.destroy();
      cut = null;
    };
    const sprites = CLOUDS.map((cloud) => {
      const make = (anim: string): Sprite => {
        const sprite = new Sprite({ texture: frame(`cloud.${cloud.variant}/${anim}/00`), roundPixels: true });
        sprite.anchor.copyFrom(sprite.texture.defaultAnchor ?? { x: 0.5, y: 1 });
        if (cloud.y > LOW_CLOUD.below) sprite.scale.y = LOW_CLOUD.scaleY;
        group.addChild(sprite);
        return sprite;
      };
      const body = make('idle');
      const rim = make('rim');
      const low = cloud.y > LOW_CLOUD.below;
      return { cloud, body, rim, alpha: low ? LOW_CLOUD.alpha : 1 };
    });
    let span = 0;
    const resize = (size: LayerSize): void => {
      span = contentWidth(PARALLAX, size);
      view = { w: size.viewW, h: size.horizon };
      dropCut();
      const sky = size.horizon;
      for (const { cloud, body, rim } of sprites) {
        body.y = Math.round(sky * cloud.y);
        rim.y = body.y;
      }
    };
    return {
      resize,
      dispose: dropCut,
      update: ({ ambient: seconds, cycle, camX, sky, skyY }) => {
        // No discrete clouds in fog or rain (ART-17): the overcast / murky sky carries itself — fair-weather cumulus
        // on a rain sky read as pasted on, and half-alpha clouds came out brighter than the ungraded fog sky.
        const { clear } = ditherBounds(sky.mix);
        group.visible = clear > 0;
        if (clear <= 0 || clear >= 1) dropCut();
        else {
          if (!cut) {
            cut = createCut(view.w, view.h);
            container.addChild(cut.container);
          }
          cut.set(clear);
          cut.container.x = -layerOffset(camX, PARALLAX);
          // The closer level moves the sky down (`skyY`), its grid with it: the strips repeat every CUT_ROWS.
          cut.container.y = skyY % CUT_ROWS;
        }
        const look = cloudLook(cycle);
        for (const { cloud, body, rim, alpha } of sprites) {
          const x = cloudX(cloud, seconds, span);
          body.x = x;
          rim.x = x;
          body.tint = look.tint;
          body.alpha = alpha;
          rim.tint = look.rimTint;
          rim.alpha = alpha * look.rimAlpha;
          rim.visible = rim.alpha > 0.01;
        }
      },
    };
  });
}
