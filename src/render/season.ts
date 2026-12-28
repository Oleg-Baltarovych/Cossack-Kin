// The season on the scene (plan M6-14, SPEC §6.3; ADR 028). Clear summer is the land's own atlases and nothing here
// runs. Another season brings its own sheet per land, loaded only while it lasts: `winter-<frame>` is a summer frame
// redrawn (same size and anchor), `winter-over-<tile>` the snow to lie over a tile whose water stays as it is.
//
// The scene takes its textures from a wardrobe: one texture object per frame name for the world's whole life, pointed at
// the summer frame or the season's. A season that turns while the world runs re-points them all in one frame, and no
// layer has to know. What a season changes beyond the frames (light, smoke, who works) is its `SeasonLook`.
import { Sprite, Texture, type Container } from 'pixi.js';
import type { VillageId } from '../content/lands.ts';
import type { ClosedWork } from './agents/sim.ts';
import type { PlotVariants } from '../core/selectors.ts';
import { AUTUMN, FOG_SHADOWS, RAIN_SHADOWS, SPRING, WINTER, type SkyKeyId } from './atmosphere/config.ts';
import type { DayCycle } from './atmosphere/dayCycle.ts';
import { loadLut, type LutSet } from './atmosphere/grading.ts';
import { overcast, type WeatherMix } from './atmosphere/weather.ts';
import { ATLAS_DIR, seasonLoader } from './atlases.ts';
import { rampColor, type RampName } from './palette.ts';
import type { SceneState } from './scene.ts';
import type { Quality, Season } from './settings.ts';

/** How chimney smoke stands: puffs per chimney by tier, how high they climb (px) and how long they live (s). */
export interface SmokeLook {
  readonly puffs: Readonly<Record<Quality, number>>;
  readonly rise: number;
  readonly life: number;
}

export interface SeasonLook {
  readonly season: Season;
  /** Sheet suffix (`<land>-winter`) and frame prefix (`winter-khata.t1`). */
  readonly sheet: string;
  /** Props and near plants that are not there (stems with their variant). */
  readonly hidden: ReadonlySet<string>;
  /** Figures drawn with another figure's frames (same animations; the agents stay who they are). */
  readonly as: Readonly<Record<string, string>>;
  /** Work nobody does now: its spots are closed. */
  readonly closed: readonly ClosedWork[];
  /** Alpha of the cast shadows under a clear sky. */
  readonly shadows: number;
  /**
   * The ground's own dimming: snow is brighter than the LUTs were made for. Per sky key the colour laid over it and how
   * much of it (`level` 1 = whole); null = none.
   * `props`: the entities that are ground, not things on it.
   */
  readonly ground: {
    readonly light: Readonly<
      Record<SkyKeyId, { readonly color: readonly [RampName, number]; readonly level: number } | null>
    >;
    readonly props: readonly string[];
  };
  /** Files of the clear-sky LUTs it wears instead of the summer ones, by sky key. */
  readonly luts: Readonly<Partial<Record<SkyKeyId, string>>>;
  /** Its own chimney smoke; null = the summer's. */
  readonly smoke: SmokeLook | null;
  readonly fireflies: boolean;
  /** Snow on the tops of the far planes (render/atmosphere/landscapePaint.ts). */
  readonly farSnow: boolean;
  /** The Dnipro along the bank is ice (land 1): the sheet's `<sheet>-ice` and `<sheet>-ice-bay`, and no boats out. */
  readonly ice: boolean;
  /** Leaves fall from the trees (render/fx/leaves.ts): the sheet's `<sheet>-leaf` frames. */
  readonly leaves: boolean;
  /** Cosmetic add-ons that stand whatever the game's seed drew for their plot. */
  readonly variants?: Partial<PlotVariants>;
}

const look = <T extends { readonly hidden: readonly string[] }>(season: Season, own: T) => ({
  ...own,
  season,
  sheet: season,
  hidden: new Set(own.hidden),
});

/** The seasons with art of their own; summer has none. */
export const SEASON_LOOKS: Readonly<Partial<Record<Season, SeasonLook>>> = {
  autumn: look('autumn', AUTUMN),
  winter: look('winter', WINTER),
  spring: look('spring', SPRING),
};

/** The sheets of `season` for `land`'s world: land 2 draws land 1's pieces too (`LAND_ATLASES`). */
export function seasonSheets(season: Season, land: VillageId): readonly string[] {
  const look = SEASON_LOOKS[season];
  if (!look) return [];
  return (land === 'khortytsia' ? [land] : ['khortytsia', land]).map((atlas) => `${atlas}-${look.sheet}`);
}

export interface SeasonSheets {
  readonly look: SeasonLook;
  readonly frames: ReadonlyMap<string, Texture>;
  /** Its own LUTs that came (`SeasonLook.luts`); a key without one keeps the summer's. */
  readonly luts: Partial<LutSet>;
  /** Lets the sheets go; call once nothing draws from them. */
  readonly release: () => void;
}

/** How the sheets are fetched and let go (render/atlases.ts; a fake in unit tests). */
export interface SeasonLoader {
  readonly load: (url: string) => Promise<{ readonly textures: Readonly<Record<string, Texture>> }>;
  readonly release: (urls: readonly string[]) => unknown;
  readonly lut: (file: string) => Promise<Uint8Array>;
}

/**
 * The sheets of `season` for `land`, or null for a season that needs none. Null too when one fails to load: the world
 * then looks like summer, it never fails to start for a season (never rejects). A LUT that does not come costs only
 * itself.
 */
export async function loadSeason(
  season: Season,
  land: VillageId,
  loader: SeasonLoader = { ...seasonLoader, lut: loadLut },
): Promise<SeasonSheets | null> {
  const look = SEASON_LOOKS[season];
  if (!look) return null;
  const urls = seasonSheets(season, land).map((name) => `${ATLAS_DIR}${name}.json`);
  const luts: Partial<Record<SkyKeyId, Uint8Array>> = {};
  const [loads] = await Promise.all([
    Promise.allSettled(urls.map((url) => loader.load(url))),
    // The look's own keys: SKY_KEY_IDS would move into the start chunk with this reader.
    ...(Object.entries(look.luts) as [SkyKeyId, string][]).map(async ([key, file]) => {
      try {
        luts[key] = await loader.lut(file);
      } catch {
        // The summer's LUT stays.
      }
    }),
  ]);
  const frames = new Map<string, Texture>();
  const held: string[] = [];
  loads.forEach((r, i) => {
    const url = urls[i];
    if (r.status === 'rejected' || url === undefined) return;
    held.push(url);
    for (const [name, texture] of Object.entries(r.value.textures)) frames.set(name, texture);
  });
  const release = (): void => {
    loader.release(held);
  };
  if (held.length === urls.length) return { look, frames, luts, release };
  if (held.length > 0) release();
  return null;
}

/** `khata.t1@shadow/idle/00` → stem `khata.t1`, layer `@shadow`, rest `/idle/00`. */
function parts(name: string): { stem: string; tail: string } {
  const cut = name.search(/[@/]/);
  return cut < 0 ? { stem: name, tail: '' } : { stem: name.slice(0, cut), tail: name.slice(cut) };
}

export interface Wardrobe {
  /** The world's own texture for a frame name, whatever the season makes of it; null for an unknown frame. */
  readonly find: (name: string) => Texture | null;
  /** The season's snow over the tile `name` (any of its water frames), or null. Ask again after `dress`. */
  readonly over: (name: string) => Texture | null;
  /** A piece only the season has, without the sheet's prefix (`ice/idle/00`), or null. */
  readonly extra: (name: string) => Texture | null;
  /**
   * Shows the season of `sheets` (null: summer) on every texture handed out, and on the sprites under `shown`: every
   * root that draws them, or a sprite there keeps the last season's size and place in its batch.
   */
  readonly dress: (sheets: SeasonSheets | null, shown: readonly Container[]) => void;
  readonly destroy: () => void;
}

/**
 * Has every sprite under `root` read its texture again. Once a season costs less than sprites that listen for it
 * (`dynamic` textures): Pixi's `Sprite.destroy` never stops listening, so each tile laid anew would stay for good.
 */
function readAgain(root: Container): void {
  for (const child of root.children) readAgain(child);
  if (!(root instanceof Sprite)) return;
  const { texture } = root;
  root.texture = Texture.EMPTY;
  root.texture = texture;
}

/** The wardrobe over the loaded summer frames `base` (which it never changes: worlds share atlases). */
export function createWardrobe(base: ReadonlyMap<string, Texture>): Wardrobe {
  const own = new Map<string, Texture>();
  let sheets: SeasonSheets | null = null;

  const overName = (name: string): string => `${sheets?.look.sheet ?? ''}-over-${name.replace(/\/\d+$/, '/00')}`;
  const over = (name: string): Texture | null => sheets?.frames.get(overName(name)) ?? null;

  /** What `name` looks like now; null = nothing (a flower in winter). */
  const lookOf = (name: string, summer: Texture): Texture | null => {
    if (!sheets) return summer;
    const { stem, tail } = parts(name);
    if (sheets.look.hidden.has(stem)) return null;
    const other = sheets.look.as[stem];
    const twin = other === undefined ? undefined : base.get(other + tail);
    if (twin) return twin;
    return (over(name) ? undefined : sheets.frames.get(`${sheets.look.sheet}-${name}`)) ?? summer;
  };
  const wear = (texture: Texture, name: string, summer: Texture): void => {
    const now = lookOf(name, summer);
    const from = now ?? Texture.EMPTY;
    // A hidden frame keeps its size, so nothing measured on it moves.
    const size = now ?? summer;
    texture.frame.copyFrom(from.frame);
    texture.orig.copyFrom(size.orig);
    texture.source = from.source;
    texture.update();
  };

  return {
    find: (name) => {
      const known = own.get(name);
      if (known) return known;
      const summer = base.get(name);
      if (!summer) return null;
      const texture = new Texture({
        source: summer.source,
        label: name,
        frame: summer.frame.clone(),
        orig: summer.orig.clone(),
        ...(summer.defaultAnchor ? { defaultAnchor: summer.defaultAnchor } : {}),
      });
      own.set(name, texture);
      if (sheets) wear(texture, name, summer);
      return texture;
    },
    over,
    extra: (name) => sheets?.frames.get(`${sheets.look.sheet}-${name}`) ?? null,
    dress: (next, shown) => {
      sheets = next;
      for (const [name, texture] of own) {
        const summer = base.get(name);
        if (summer) wear(texture, name, summer);
      }
      for (const root of shown) readAgain(root);
    },
    destroy: () => {
      for (const texture of own.values()) texture.destroy(false);
      own.clear();
    },
  };
}

const scenes = new WeakMap<SceneState, { readonly look: SeasonLook; readonly scene: SceneState }>();
/**
 * The scene with the add-ons `look` stands up whatever the seed drew. One object per `scene`: what is kept by the
 * scene's identity (the tap order, render/plotHit.ts) stays good from frame to frame.
 */
export function seasonScene(look: SeasonLook | null, scene: SceneState): SceneState {
  if (!look?.variants || !scene.variants) return scene;
  const known = scenes.get(scene);
  if (known?.look === look) return known.scene;
  const own: SceneState = { ...scene, variants: { ...scene.variants, ...look.variants } };
  scenes.set(scene, { look, scene: own });
  return own;
}

/** The tint of the ground (and the ice) at `cycle`: white by day, the season's colour whole at night. */
export function groundLight(look: SeasonLook, cycle: DayCycle): number {
  const channel = (shift: number): number => {
    const at = (key: SkyKeyId): number => {
      const light = look.ground.light[key];
      return light ? 255 - (255 - ((rampColor(...light.color) >> shift) & 0xff)) * light.level : 255;
    };
    const a = at(cycle.keyA);
    return Math.round(a + (at(cycle.keyB) - a) * cycle.t) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/**
 * Alpha of the cast shadows: no direct sun under a closed sky or in fog (M2-29 A4), by their share of the weather; a
 * season's clear sky may cast softer ones.
 */
export function shadowLevel(mix: WeatherMix, look: SeasonLook | null): number {
  const soft = (1 - RAIN_SHADOWS.alpha) * overcast(mix) + (1 - FOG_SHADOWS.alpha) * mix.fog;
  return (look?.shadows ?? 1) * (1 - soft);
}
