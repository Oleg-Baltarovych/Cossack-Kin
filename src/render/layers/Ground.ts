// Layer 4 — ground (parallax 1.0, ART-05). Tiled ground rows from the scene layout (content/villages/
// khortytsia.layout.ts, `ground.<tile>` 64×32 frames of the `khortytsia` atlas; grass picks one of its seeded
// variants per tile), then flat decals (yards), then the props' `@shadow` frames, then the props themselves Y-sorted by
// their pivot (SPEC §6.2), then the cloud shadows over everything (ART-07: one tiled overlay scrolling with the wind,
// opacity by time of day), with the agents on the path graph (render/agents/, M2-16) sorted among them and re-posed
// every frame. All sprites come from one atlas texture, so the whole layer is one batch. Night window masks are not here: they live in the post-grade emissive container.
import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import {
  GROUND_TILE,
  type BandPlot,
  type GroundTile,
  type Prop,
  type WorldLayout,
} from '../../content/villages/khortytsia.layout.ts';
import { cullByX } from '../cull.ts';
import { CLOUD_SHADOW, DAYTIME_PROPS, MOON_RIM, MOON_RIM_LEVELS, QUALITY_TIERS, SWAY } from '../atmosphere/config.ts';
import { outlineSets, type OutlineItem, type Outlines } from '../fx/outline.ts';
import { createMoonRim } from '../fx/moonRim.ts';
import { rampColor } from '../palette.ts';
import type { PlotBuilding } from '../../content/villages/khortytsia.layout.ts';
import { popSize } from '../fx/construction.ts';
import { plotShown } from '../scene.ts';
import { bannerSwapped, LIFTED_Z, pieceShown, propSwappedOut, type ScenePiece, type WorldPieces } from '../pieces.ts';
import type { VisualTiers } from '../../core/selectors.ts';
import type { WaterLevel } from '../../content/villages/velykyi-luh.ts';
import { cloudShadowLevel, emissiveLevel, keyLevel } from '../atmosphere/emissive.ts';
import { groundLight, shadowLevel, type SeasonLook } from '../season.ts';
import type { Quality } from '../settings.ts';
import { cycleFrame, swayFrame } from '../sway.ts';
import { riverRowEnd } from '../zones.ts';
import { personAnim } from '../agents/sim.ts';
import {
  BEARER_BANNER,
  CHEST_SPRITE,
  isBearerSprite,
  type AgentSprite,
  type PersonAnim,
} from '../../content/agents.ts';
import { contentWidth, createLayer, type LayerSize, type LessMotion, type WorldLayer } from './Layer.ts';

const PARALLAX = 1;
const { w: TILE_W, h: TILE_H } = GROUND_TILE;
/** Culling margin (logical px) around the view: wide enough for any sprite's anchor/mirror slack. */
const CULL_MARGIN = 16;

/** Frame lookup in the scene atlas (`<name>` → texture; throws on a missing frame). */
export type FrameLookup = (name: string) => Texture;

export interface GroundLayerOptions {
  readonly layout: WorldLayout;
  readonly frame: FrameLookup;
  /** «Менше руху»: swaying props stand upright. */
  readonly lessMotion: LessMotion;
  /** Cloud shadows by tier (ART-18); `null` = auto, starts at med. */
  readonly quality: Quality | null;
  /** Where the scene's `marks` (selected / flashing buildings) are outlined, after the grade (M2-29). */
  readonly outlines?: Outlines | undefined;
  /** Where each agent's figure is drawn, by agent id (M4-15a: the light map lights each figure as a whole). */
  readonly figures?: Map<number, Figure> | undefined;
  /** The world's conditional pieces (M8-14: cosmetics worn, the fair's garlands), drawn after the layout's props. */
  readonly pieces?: WorldPieces | undefined;
  /** The season's snow over a tile or decal with water in it (M6-14, render/season.ts); null = none lies there. */
  readonly over?: ((name: string) => Texture | null) | undefined;
}

/** An agent's sprites in the props: the body and a bearer's корогва (the light map copies their silhouettes). */
export interface Figure {
  readonly sprite: Sprite;
  readonly cloth: Sprite | null;
}

/** `khata.t1` → base, shadow and emissive frame names (`<entity>[.<variant>][@layer]/idle/00`). */
export function propFrames(sprite: string): { base: string; shadow: string; emissive: string } {
  const [entity = sprite, variant] = sprite.split('.');
  const stem = (layer: string): string => `${entity}${variant ? `.${variant}` : ''}@${layer}/idle/00`;
  return { base: `${sprite}/idle/00`, shadow: stem('shadow'), emissive: stem('emissive') };
}

/**
 * Seeded variants per tile kind (the ground generator's `variants`, frame stems); one is picked per tile position.
 * `{water}` in a stem is the water level (land 2's channel, M5-14).
 */
const TILE_VARIANTS: Readonly<Record<GroundTile, readonly string[]>> = {
  meadow: ['ground.meadow'],
  grass: ['ground.grass', 'ground.grass-b', 'ground.grass-c'],
  path: ['ground.path'],
  earth: ['ground.earth', 'ground.earth-b', 'ground.earth-c'],
  val: ['ground.val'],
  maidan: ['ground.maidan', 'ground.maidan-b', 'ground.maidan-c'],
  'maidan-end': ['ground.maidan-end'],
  road: ['ground.road'],
  trodden: ['ground.trodden', 'ground.trodden-b', 'ground.trodden-c'],
  moat: ['ground.moat'],
  rampart: ['ground.rampart'],
  ditch: ['ground.ditch'],
  steppe: ['ground.steppe', 'ground.steppe-b', 'ground.steppe-c'],
  'steppe-edge': ['ground.steppe-edge', 'ground.steppe-edge-b', 'ground.steppe-edge-c'],
  'luh-meadow': ['luh-ground.meadow'],
  luh: ['luh-ground.luh', 'luh-ground.luh-b', 'luh-ground.luh-c'],
  'luh-path': ['luh-ground.path', 'luh-ground.path-b', 'luh-ground.path-c'],
  sedge: ['luh-ground.sedge'],
  silt: ['luh-ground.silt', 'luh-ground.silt-b'],
  island: ['luh-ground.island', 'luh-ground.island-b'],
  'island-edge': ['luh-ground.island-edge'],
  protoka: ['protoka.{water}'],
  'protoka-end': ['protoka-end.{water}'],
  'flood-edge': ['flood.edge'],
  'flood-lip': ['flood.lip'],
  'flood-sheet': ['flood.sheet'],
  'flood-edge-end': ['flood.edge-end'],
  'flood-sheet-end': ['flood.sheet-end'],
  'flood-lip-end': ['flood.lip-end'],
  'sedge-edge': ['luh-ground.sedge-edge', 'luh-ground.sedge-edge-b'],
  'island-shore': ['luh-ground.island-shore', 'luh-ground.island-shore-b', 'luh-ground.island-shore-c'],
  'island-shore-head': ['luh-ground.island-shore-head'],
  'flood-cap': ['flood.cap'],
  'sedge-end': ['luh-ground.sedge-end'],
  'sedge-edge-end': ['luh-ground.sedge-edge-end'],
};

/** A tile of a plot band: its texture and the season's snow over it when it has water (M6-14). */
interface TileLook {
  readonly texture: Texture;
  readonly snow: Texture | null;
}

/** A tile laid, and the season's snow over it. */
interface PlacedTile {
  readonly tile: Sprite;
  readonly snow: Sprite | null;
}

/** Water-level placeholder of a tile stem (`protoka.{water}`). */
const WATER_SLOT = '{water}';

/**
 * Deterministic variant pick for the tile at column `col`, world row `row` (no RNG: same scene, same tiles); `water`
 * fills a channel tile's level (land 2).
 */
export function tileFrame(tile: GroundTile, col: number, row: number, water: WaterLevel = 'mid'): string {
  const variants = TILE_VARIANTS[tile];
  let n = Math.imul(col + 1, 374761393) ^ Math.imul(row + 1, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  const pick = variants[((n ^ (n >>> 16)) >>> 0) % variants.length] ?? tile;
  return `${pick.replace(WATER_SLOT, water)}/idle/00`;
}

/**
 * Land 2's bank strip end (M5-21 Б3, art-director M5-14 re-review: a rounded cap read as a blunt pill on the flood): it
 * tapers in SHORE_STEPS steps of SHORE_STEP px, a spit sinking into the water.
 */
const SHORE_STEP = 8;
const SHORE_STEPS = 3;
/**
 * How far row `r` of a strip stops short of its end, the strip's body being rows `top`…`h - 1` split into `steps` bands
 * top to bottom: the bottom band runs to the end, each band above stops `step` px sooner; the rows over the water above
 * the body take the top band's inset. No body rows (`h` ≤ `top`): no taper.
 */
export function shoreInset(r: number, top: number, h: number, step: number, steps: number): number {
  const body = h - top;
  if (body <= 0) return 0;
  const band = Math.min(steps - 1, Math.floor(((Math.max(r, top) - top) * steps) / body));
  return (steps - 1 - band) * step;
}

/** Shimmer frames of land 2's water tiles (channel, bank, flood: 4 frames, only water px move) and their rate. */
const WATER_TILE = { frames: 4, fps: 2 } as const;
/** Land 2's shimmering water tiles: the channel and its head, the flood (the bank strip is one still frame). */
const TILE_SHIMMERS = /^(protoka(-end)?|flood)\./;
/** A net slot's look on the water (render: `luh-net.<look>`). */
const NET_LOOK = { idle: 'empty', set: 'set', ready: 'catch' } as const;

/**
 * A plot band's tile for the game's tiers: `off` while its plot is empty, else the last upgrade the building's tier
 * reached (`tiers` null = render alone: every plot stands, at its top look), else `on`.
 */
export function plotTileTexture<T>(
  t: {
    readonly plot: BandPlot;
    readonly on: T;
    readonly off: T;
    readonly upgrades: readonly { from: number; texture: T }[];
  },
  tiers: VisualTiers | null,
): T {
  if (!plotShown(t.plot, tiers, null)) return t.off;
  const tier = tiers ? tiers[t.plot.building] : Number.POSITIVE_INFINITY;
  return t.upgrades.reduce((tex, u) => (tier >= u.from ? u.texture : tex), t.on);
}

export function createGroundLayer({
  layout,
  frame,
  lessMotion,
  quality,
  outlines,
  figures,
  pieces,
  over = () => null,
}: GroundLayerOptions): WorldLayer {
  return createLayer('ground', PARALLAX, (container) => {
    const tiles = new Container({ label: 'ground-tiles' });
    const decals = new Container({ label: 'decals' });
    const shadows = new Container({ label: 'shadows' });
    const props = new Container({ label: 'props', sortableChildren: true });
    // Cloud shadows: a far strip under the horizon (smaller, slower) and the near tiles below it.
    const cloudShadows = new Container({ label: 'cloud-shadows' });
    const farShadows = new Container({ label: 'cloud-shadows-far' });
    const nearShadows = new Container({ label: 'cloud-shadows-near' });
    cloudShadows.addChild(farShadows, nearShadows);
    container.addChild(tiles, decals, shadows, props, cloudShadows);
    // Moonlight on the props' upper edges (M2-29, MOON_RIM): a 1-px rim toward the moon, before the grade, weaker
    // down thin vertical lines (A4); on only at night under a clear sky (no filter pass by day).
    const rimColor = rampColor(...MOON_RIM.color);
    const moonRim = createMoonRim(
      [((rimColor >> 16) & 0xff) / 255, ((rimColor >> 8) & 0xff) / 255, (rimColor & 0xff) / 255],
      MOON_RIM.thin,
    );
    let moonOn = false;
    const nearTexture = frame('cloud-shadow/idle/00');
    const farTexture = frame('cloud-shadow-far/idle/00');

    const placedDecals = layout.decals.map((d) => {
      const sprite = new Sprite({ texture: frame(`${d.sprite}/idle/00`), roundPixels: true });
      sprite.anchor.copyFrom(sprite.texture.defaultAnchor ?? { x: 0.5, y: 0.5 });
      decals.addChild(sprite);
      return { decal: d, sprite, snow: null as Sprite | null };
    });

    const frameList = (stem: string, anim: string, count: number): Texture[] =>
      Array.from({ length: count }, (_, i) => frame(`${stem}/${anim}/${String(i).padStart(2, '0')}`));
    // The layout's props, then the conditional pieces (M8-14) after them: nothing older moves in the draw order.
    const make = (p: Prop, piece: ScenePiece | null) => {
      const names = propFrames(p.sprite);
      // Animated props cycle (windmill sails) or sway (trees) over `<sprite>/idle/NN` frames; others show frame 00.
      const count = p.animate
        ? p.animate.kind === 'cycle'
          ? p.animate.frames * (p.animate.gale ? 2 : 1)
          : SWAY.frames
        : 0;
      const anim = frameList(p.sprite, 'idle', count);
      const base = piece && piece.anim !== 'idle' ? `${p.sprite}/${piece.anim}/00` : names.base;
      const sprite = new Sprite({ texture: frame(base), roundPixels: true });
      // Atlas anchors put the pivot at the bottom-centre of the ground row (or the hub, for lifted props).
      sprite.anchor.copyFrom(sprite.texture.defaultAnchor ?? { x: 0.5, y: 1 });
      let shadow: Sprite | null = null;
      if (p.shadow !== false) {
        shadow = new Sprite({ texture: frame(names.shadow), roundPixels: true });
        shadow.anchor.copyFrom(shadow.texture.defaultAnchor ?? { x: 0.5, y: 1 });
        shadows.addChild(shadow);
      }
      props.addChild(sprite);
      // A prop that wades in the flood (land 2, M5-21 Б3): the same frames with the foot under the water (`wet`), the
      // same count and frame size as `idle` (gen-luh.test) — so the pop's `popSize` from the texture on show holds.
      const wet = p.flood === 'wade' ? frameList(p.sprite, 'wet', Math.max(1, count)) : null;
      return { prop: p, piece, sprite, shadow, anim, wet, still: sprite.texture };
    };
    const placed = [
      ...layout.props.map((p) => make(p, null)),
      ...(pieces?.pieces ?? []).map((piece) => make(piece.prop, piece)),
    ];
    /** A building's own sprites (not its variant add-ons or day-only life): what an outline wraps. */
    const ownerOf = new Map<Sprite, PlotBuilding>();
    for (const { prop, sprite } of placed)
      if (prop.plot && prop.plot.variant === undefined && prop.daytime !== true)
        ownerOf.set(sprite, prop.plot.building);
    const box = (s: Sprite) => (): { x0: number; y0: number; x1: number; y1: number } => {
      const b = s.getBounds();
      return { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY };
    };

    /** Agent sprites by agent id (M2-16): made on an agent's first pose, destroyed when it leaves the pool. */
    interface Person {
      stem: AgentSprite;
      /** Frames by animation, looked up on first use (walk/idle for everyone, the villager set, M2-17). */
      readonly anims: Map<PersonAnim, { readonly body: Texture[]; readonly shadow: Texture[] }>;
      readonly sprite: Sprite;
      readonly shadow: Sprite;
      /** The корогва on a bearer's pole (M3-13): its own sprite, at the wind's rate, never mirrored. */
      cloth: Sprite | null;
      seen: number;
    }
    const clothFrames = (): Texture[] => frameList(BEARER_BANNER.sprite, 'idle', BEARER_BANNER.animate.frames);
    let clothTextures: Texture[] | null = null;
    const clothFor = (stem: AgentSprite): Sprite | null => {
      if (!isBearerSprite(stem)) return null;
      clothTextures ??= clothFrames();
      const cloth = new Sprite({ texture: frame(`${BEARER_BANNER.sprite}/idle/00`), roundPixels: true });
      cloth.anchor.copyFrom(cloth.texture.defaultAnchor ?? { x: 0, y: 0 });
      props.addChild(cloth);
      return cloth;
    };
    const persons = new Map<number, Person>();
    let poseFrame = 0;
    const person = (id: number, stem: AgentSprite): Person => {
      const known = persons.get(id);
      if (known?.stem === stem) return known;
      if (known) {
        // Same agent, another look (a cart unloaded: `viz.full` → `viz.empty`; a Cossack taking up the корогва, M3-14):
        // keep the sprites, swap the frames.
        known.stem = stem;
        known.anims.clear();
        known.sprite.texture = frame(`${stem}/idle/00`);
        known.shadow.texture = frame(`${stem}@shadow/idle/00`);
        known.cloth?.destroy();
        known.cloth = clothFor(stem);
        return known;
      }
      const sprite = new Sprite({ texture: frame(`${stem}/idle/00`), roundPixels: true });
      const shadow = new Sprite({ texture: frame(`${stem}@shadow/idle/00`), roundPixels: true });
      sprite.anchor.copyFrom(sprite.texture.defaultAnchor ?? { x: 0.5, y: 1 });
      shadow.anchor.copyFrom(shadow.texture.defaultAnchor ?? { x: 0.5, y: 1 });
      shadows.addChild(shadow);
      props.addChild(sprite);
      const made: Person = { stem, anims: new Map(), sprite, shadow, cloth: clothFor(stem), seen: poseFrame };
      persons.set(id, made);
      figures?.set(id, made);
      return made;
    };
    /** A person's frames of `anim`: walk and idle share the standing contact shadow; a work pose has its own (props). */
    const personFrames = (p: Person, anim: PersonAnim): { body: Texture[]; shadow: Texture[] } => {
      const known = p.anims.get(anim);
      if (known) return known;
      // The chest set down on the maidan (M3-14) is one still frame.
      const { frames } = p.stem === CHEST_SPRITE ? { frames: 1 } : personAnim(anim);
      const own = anim !== 'walk' && anim !== 'idle';
      const made = {
        body: frameList(p.stem, anim, frames),
        shadow: own ? frameList(`${p.stem}@shadow`, anim, frames) : [frame(`${p.stem}@shadow/idle/00`)],
      };
      p.anims.set(anim, made);
      return made;
    };
    function drop(id: number, p: Person): void {
      persons.delete(id);
      figures?.delete(id);
      p.sprite.destroy();
      p.shadow.destroy();
      p.cloth?.destroy();
    }
    /** Tiles of plot bands (the maidan, the rampart): `on` while the plot stands, `off` while it is empty. */
    const plotTiles: {
      sprite: Sprite;
      /** The season's snow over it, when one of its looks has water (`TileLook.snow`). */
      over: Sprite | null;
      plot: BandPlot;
      on: TileLook;
      off: TileLook;
      upgrades: { from: number; texture: TileLook }[];
    }[] = [];
    /** The last, cut shore tile where the river's nearest row ends (owned: destroyed on resize and dispose). */
    let shoreEnd: Texture | null = null;
    /** Land 2's rounded end of the bank strip: one cut texture per row (owned, like `shoreEnd`). */
    const shoreCap: Texture[] = [];
    /**
     * Land 2's water tiles (M5-14): each one's frame stem without the frame number; they shimmer (`WATER_TILE`) and are
     * re-laid when the water level changes (`water`).
     */
    const waterTiles: { sprite: Sprite; stem: string }[] = [];
    let water: WaterLevel = 'mid';
    /** The season on the tiles (M6-14): another one lays them anew. */
    let season: SeasonLook | null = null;
    /** What the season's night dims: every tile and decal of land. Water keeps its own light, so a tile with water in it
     *  is left out and the snow over it is in. */
    const snowy: Sprite[] = [];
    /** The tint `snowy` has now. */
    let snowLight = 0xffffff;
    let lastSize: LayerSize | null = null;
    /** The net slots' stakes on the water (land 2): one sprite each, its look from the scene's slot. */
    const nets = (layout.nets ?? []).map((spot) => {
      const sprite = new Sprite({ texture: frame('luh-net.empty/idle/00'), roundPixels: true });
      sprite.anchor.copyFrom(sprite.texture.defaultAnchor ?? { x: 0, y: 1 });
      sprite.visible = false;
      props.addChild(sprite);
      return { spot, sprite };
    });
    let viewW = 0;
    let horizon = 0;
    let shadowsOn: boolean = QUALITY_TIERS[quality ?? 'med'].cloudShadows;

    /** Places a tile at (x, y), mirrored about its own middle with `flip` (cull.ts reads the mirrored span). */
    const mirror = (tile: Sprite, x: number, y: number, flip: boolean): void => {
      tile.position.set(x + (flip ? TILE_W : 0), y);
      if (flip) tile.scale.x = -1;
    };

    const resize = (size: LayerSize): void => {
      lastSize = size;
      for (const child of tiles.removeChildren()) child.destroy();
      shoreEnd?.destroy(false);
      shoreEnd = null;
      for (const t of shoreCap.splice(0)) t.destroy(false);
      waterTiles.length = 0;
      snowy.length = 0;
      snowLight = 0xffffff;
      const flooded = water === 'flood';
      /** Puts tile `name` in, and the season's snow over it when it has water; `flip` mirrors both. */
      const put = (name: string, x: number, y: number, flip: boolean, white = over(name)): PlacedTile => {
        const tile = tileSprite(name);
        mirror(tile, x, y, flip);
        tiles.addChild(tile);
        if (!white) return { tile, snow: null };
        const snow = new Sprite({ texture: white, roundPixels: true });
        mirror(snow, x, y, flip);
        tiles.addChild(snow);
        return { tile, snow };
      };
      /** A tile sprite; a water tile (its stem has the level) also joins `waterTiles`. */
      const tileSprite = (name: string): Sprite => {
        const tile = new Sprite({ texture: frame(name), roundPixels: true });
        if (TILE_SHIMMERS.test(name)) waterTiles.push({ sprite: tile, stem: name.replace(/\/\d+$/, '') });
        return tile;
      };
      const width = contentWidth(PARALLAX, size);
      horizon = size.horizon;
      viewW = size.viewW;
      plotTiles.length = 0;
      // Each zone's ground from its left edge (M2-01): tile columns and their seeded variants count from the zone's
      // edge, so every zone keeps the tiles of its M-ART scene; the last zone's tiles may run past the world's end.
      for (const segment of layout.segments) {
        const bands = [...segment.rows];
        const last = bands[bands.length - 1];
        const fillTop = last ? last.top + last.h : 0;
        bands.push({ tile: segment.fill, top: fillTop, h: Math.max(0, size.viewH - horizon - fillTop) });
        for (const band of bands) {
          for (let y = 0; y < band.h; y += TILE_H) {
            for (let x = 0; x < segment.x1 - segment.x0 && segment.x0 + x < width; x += TILE_W) {
              const col = x / TILE_W;
              const row = (band.top + y) / TILE_H;
              // A band's cap in its first / last column (land 2: the channel, the flood and the shore end on one).
              const cap =
                x === 0 && band.head
                  ? band.head
                  : band.end && x + TILE_W >= segment.x1 - segment.x0
                    ? band.end
                    : undefined;
              const dry = flooded && cap?.dry !== undefined;
              const kind = cap ? (dry ? (cap.dry ?? cap.tile) : cap.tile) : band.tile;
              const at0 = segment.x0 + x;
              const y0 = horizon + band.top + y;
              const name = tileFrame(kind, col, row, water);
              const flip = cap?.flip === true && !dry;
              // A plot band swaps its tiles while the plot is empty (M1-19 art review).
              if (band.plot) {
                const look = (tile: GroundTile): TileLook => {
                  const its = tileFrame(tile, col, row, water);
                  return { texture: frame(its), snow: over(its) };
                };
                const upgrades = (band.upgrades ?? []).map((u) => ({ from: u.from, texture: look(u.tile) }));
                const looks = { on: look(kind), off: look(band.alt ?? segment.fill), upgrades };
                const some = [looks.on, looks.off, ...upgrades.map((u) => u.texture)].find((l) => l.snow)?.snow;
                const { tile, snow } = put(name, at0, y0, flip, some ?? null);
                plotTiles.push({ sprite: tile, over: snow, plot: band.plot, ...looks });
              } else {
                const { tile, snow } = put(name, at0, y0, flip);
                snowy.push(snow ?? tile);
              }
              // The flood lies over the band's own ground (its dry px show that ground, never the clear colour).
              const flood = flooded ? (cap ? cap.flood : band.flood) : undefined;
              if (flood) {
                const { snow } = put(tileFrame(flood, col, row, water), at0, y0, cap?.floodFlip === true);
                if (snow) snowy.push(snow);
              }
            }
          }
        }
      }
      // The near bank's edge under the river (ART-09): shore tiles right under the last water row, as far as that
      // row runs (the taper beyond it has no straight bank line).
      const river = layout.river;
      if (river && river.rows > 0) {
        const shoreName = river.shore === 'luh-bank' ? `luh-bank.${water}/idle/00` : 'shore/idle/00';
        const shore = frame(shoreName);
        const shoreSnow = over(shoreName);
        const x1 = Math.min(width, riverRowEnd(river, river.rows - 1));
        for (let x = river.x0; x < x1; x += shore.width) {
          const w = Math.min(shore.width, x1 - x);
          if (river.shore === 'luh-bank' && x + shore.width > x1 - (SHORE_STEPS - 1) * SHORE_STEP - 1) {
            // Land 2 (M5-14 re-review, M5-21 Б3): the strip's end tapers row by row (it may start in the tile before
            // the last), not a cut rectangle on the water. The cut textures have no anchor: the slices sit as the
            // anchored full tiles do (body from the waterline row).
            const f = shore.frame;
            const top = Math.round((shore.defaultAnchor?.y ?? 0) * f.height);
            for (let r = 0; r < f.height; r++) {
              const cw = Math.min(w, x1 - x - shoreInset(r, top, f.height, SHORE_STEP, SHORE_STEPS));
              if (cw <= 0) continue;
              for (const from of shoreSnow ? [shore, shoreSnow] : [shore]) {
                const { x: fx, y: fy } = from.frame;
                const cut = new Texture({ source: from.source, frame: new Rectangle(fx, fy + r, cw, 1) });
                shoreCap.push(cut);
                const slice = new Sprite({ texture: cut, roundPixels: true });
                slice.position.set(x, horizon + river.rows - top + r);
                tiles.addChild(slice);
                if (from === (shoreSnow ?? shore)) snowy.push(slice);
              }
            }
            continue;
          }
          let texture = shore;
          if (w < shore.width) {
            const f = shore.frame;
            shoreEnd = new Texture({ source: shore.source, frame: new Rectangle(f.x, f.y, w, f.height) });
            texture = shoreEnd;
          }
          const tile = new Sprite({ texture, roundPixels: true });
          tile.position.set(x, horizon + river.rows);
          tiles.addChild(tile);
          // Only land 2's bank, whose end is cut above, has water in it.
          if (shoreSnow) {
            const snow = new Sprite({ texture: shoreSnow, anchor: tile.anchor, roundPixels: true });
            snow.position.copyFrom(tile.position);
            tiles.addChild(snow);
            snowy.push(snow);
          } else snowy.push(tile);
        }
      }
      for (const { decal, sprite, snow } of placedDecals) {
        sprite.position.set(decal.x, horizon + decal.ground);
        // `snowLight` starts over with the tiles.
        sprite.tint = 0xffffff;
        snow?.position.copyFrom(sprite.position);
      }
      for (const { prop, piece, sprite, shadow } of placed) {
        const y = horizon + prop.ground;
        // A lifted prop (sails on a hub) hangs `lift` px above its ground row but sorts just in front of it; a piece
        // sorts by its own `z` (a cosmetic overlay over its whole building).
        sprite.position.set(prop.x, y - (prop.lift ?? 0));
        shadow?.position.set(prop.x, y);
        sprite.zIndex = y + (piece ? piece.z : prop.lift ? LIFTED_Z : 0);
        // The plots that are ground (`SeasonLook.ground.props`) start over with the tiles too.
        sprite.tint = 0xffffff;
      }
      for (const { spot, sprite } of nets) {
        sprite.position.set(spot.x, horizon + spot.ground);
        sprite.zIndex = horizon + spot.ground;
      }
      // Cloud shadows: whole tiles, one spare column for the scroll; the far strip right under the horizon.
      const lay = (into: Container, texture: Texture, top: number, bottom: number): void => {
        for (const child of into.removeChildren()) child.destroy();
        for (let y = top; y < bottom; y += texture.height) {
          for (let x = -texture.width; x < width; x += texture.width) {
            const tile = new Sprite({ texture, roundPixels: true });
            tile.position.set(x, y);
            into.addChild(tile);
          }
        }
      };
      lay(farShadows, farTexture, horizon, horizon + CLOUD_SHADOW.farRows);
      lay(nearShadows, nearTexture, horizon + CLOUD_SHADOW.farRows, size.viewH);
    };

    return {
      resize,
      dispose: () => {
        figures?.clear();
        shoreEnd?.destroy(false);
        shoreEnd = null;
        for (const t of shoreCap.splice(0)) t.destroy(false);
        props.filters = [];
        moonRim.destroy();
      },
      setQuality: (q) => {
        shadowsOn = QUALITY_TIERS[q].cloudShadows;
      },
      update: ({ agents, ambient, cycle, scene, camX, season: look, sky: { mix } }) => {
        // No direct sun under a closed sky (M2-29 A4): cast shadows fade to a soft occlusion (one alpha on the batch).
        shadows.alpha = shadowLevel(mix, look);
        // Another season (M6-14): the frames already show it; the cut and the snowed-over tiles are laid anew.
        if (look !== season) {
          season = look;
          for (const d of placedDecals) {
            d.snow?.destroy();
            d.snow = null;
            const white = over(`${d.decal.sprite}/idle/00`);
            if (!white) continue;
            d.snow = new Sprite({ texture: white, roundPixels: true });
            d.snow.anchor.copyFrom(d.sprite.anchor);
            decals.addChildAt(d.snow, decals.getChildIndex(d.sprite) + 1);
          }
          if (lastSize) resize(lastSize);
        }
        // Land 2's water (M5-14): a new level re-lays the channel, the bank and the flood's tiles; the water shimmers.
        const level = scene.water ?? 'mid';
        if (level !== water) {
          water = level;
          if (lastSize) resize(lastSize);
        }
        // Snow under the night grade would outshine the walls: the land under it is dimmed, never the water.
        const light = look ? groundLight(look, cycle) : 0xffffff;
        if (light !== snowLight) {
          snowLight = light;
          for (const s of snowy) s.tint = light;
          for (const { sprite, snow } of placedDecals) (snow ?? sprite).tint = light;
          for (const { prop, sprite } of placed)
            if (look?.ground.props.includes(prop.sprite.split('.')[0] ?? '')) sprite.tint = light;
        }
        if (waterTiles.length > 0) {
          const k = lessMotion() ? 0 : Math.floor(ambient * WATER_TILE.fps) % WATER_TILE.frames;
          const suffix = `/${String(k).padStart(2, '0')}`;
          for (const t of waterTiles) {
            const texture = frame(t.stem + suffix);
            if (t.sprite.texture !== texture) t.sprite.texture = texture;
          }
        }
        // The nets (land 2): an open slot shows its stakes — empty, set, or with the catch; a closed one nothing.
        nets.forEach(({ sprite }, i) => {
          const slot = scene.nets?.[i];
          sprite.visible = slot !== undefined;
          if (slot) sprite.texture = frame(`luh-net.${NET_LOOK[slot]}/idle/00`);
        });
        // Plots follow the game (M1-19): a building's props stand while its visual tier is in their range.
        for (const { decal, sprite, snow } of placedDecals) {
          sprite.visible = plotShown(decal.plot, scene.tiers, scene.variants);
          if (snow) snow.visible = sprite.visible;
        }
        for (const t of plotTiles) {
          const { texture, snow } = plotTileTexture(t, scene.tiers);
          t.sprite.texture = texture;
          t.sprite.tint = snow ? 0xffffff : snowLight;
          if (t.over) {
            t.over.texture = snow ?? Texture.EMPTY;
            t.over.tint = snowLight;
          }
        }
        // Day-only life (bees) is out by day and never under «менше руху».
        const still = lessMotion();
        const daylight = !still && emissiveLevel(cycle) < DAYTIME_PROPS.maxEmissive;
        const flooded = water === 'flood';
        // A banner cosmetic worn (M8-14): its stem hangs instead of the land's own Sich banner.
        const swapped = pieces ? bannerSwapped(pieces, scene.worn) : false;
        for (const { prop, piece, sprite, shadow, anim, wet, still: rest } of placed) {
          const drowned = flooded && prop.flood === 'under';
          const shown = piece
            ? pieceShown(piece, scene)
            : !drowned &&
              plotShown(prop.plot, scene.tiers, scene.variants) &&
              (prop.daytime !== true || daylight) &&
              !propSwappedOut(pieces, swapped, prop.sprite);
          sprite.visible = shown;
          // No cast shadow on the water (M5-21 Б3).
          if (shadow) shadow.visible = shown && !(flooded && prop.flood !== undefined);
          if (!shown) continue;
          // A building popping in (M2-12, Q5): scaled about its pivot to a whole-px size (rows/columns repeat under
          // nearest sampling); a lifted part (sails) rides up with the grown building.
          const k = prop.plot ? (scene.pop?.[prop.plot.building] ?? 1) : 1;
          if (k !== 1 || sprite.scale.y !== 1) {
            const size = popSize(sprite.texture.width, sprite.texture.height, k);
            sprite.scale.set(size.w / sprite.texture.width, size.h / sprite.texture.height);
            sprite.y = horizon + prop.ground - Math.round((prop.lift ?? 0) * k);
          }
          const a = prop.animate;
          if (!a || anim.length === 0) {
            // A still prop that wades: its one `wet` frame at the flood, its own frame otherwise.
            if (wet) sprite.texture = flooded ? (wet[0] ?? rest) : rest;
            continue;
          }
          // `wet` was built with `anim`'s frame count (both `count`), so the index fits either.
          const frames = flooded && wet ? wet : anim;
          const index =
            a.kind === 'sway' ? swayFrame(ambient, a, scene.wind, still) : cycleFrame(ambient, a, scene.wind);
          const texture = frames[index];
          if (texture) sprite.texture = texture;
        }
        // Under rain or fog there is no direct sun, so no cloud shadows (ART-17).
        const shade = cloudShadowLevel(cycle) * mix.clear;
        cloudShadows.visible = shadowsOn && shade > 0.01;
        cloudShadows.alpha = CLOUD_SHADOW.alpha * shade;
        const scroll = (speed: number, w: number): number => Math.round((((ambient * speed) % w) + w) % w);
        nearShadows.x = scroll(CLOUD_SHADOW.speed, nearTexture.width);
        farShadows.x = scroll(CLOUD_SHADOW.speed * CLOUD_SHADOW.farSpeed, farTexture.width);
        poseFrame += 1;
        for (const pose of agents) {
          const p = person(pose.id, pose.sprite);
          p.seen = poseFrame;
          const { sprite, shadow } = p;
          const frames = personFrames(p, pose.anim);
          const texture = frames.body[pose.frame];
          if (texture) sprite.texture = texture;
          const ground = frames.shadow[frames.shadow.length > 1 ? pose.frame : 0];
          if (ground) shadow.texture = ground;
          const y = horizon + pose.ground;
          sprite.position.set(pose.x, y);
          shadow.position.set(pose.x, y);
          // Mirrored about the pivot column; the anchor keeps the feet on the same px.
          sprite.scale.x = pose.facing;
          sprite.zIndex = y;
          // A raid squad's man fading in the gate's passage (M3-14): two steps, with his shadow and the корогва.
          const alpha = pose.alpha ?? 1;
          sprite.alpha = alpha;
          shadow.alpha = alpha;
          if (p.cloth && clothTextures) {
            const { dx, dy } = BEARER_BANNER.hoist;
            const lift = dy[pose.anim === 'march' ? 'march' : 'idle'][pose.frame] ?? dy.idle[0];
            const cloth = clothTextures[cycleFrame(ambient, BEARER_BANNER.animate, scene.wind)];
            if (cloth) p.cloth.texture = cloth;
            p.cloth.position.set(pose.x + (pose.facing === 1 ? dx : 1 - dx), y + lift);
            p.cloth.alpha = alpha;
            // Over the bearer it hangs from (inserted after him: same zIndex keeps the insertion order).
            p.cloth.zIndex = y;
          }
        }
        for (const [id, p] of persons) if (p.seen !== poseFrame) drop(id, p);
        // The world is ~5 screens wide (M2-01): only what overlaps the view (+ margin) is drawn.
        const x0 = camX - CULL_MARGIN;
        const x1 = camX + viewW + CULL_MARGIN;
        for (const into of [tiles, decals, shadows, props, nearShadows, farShadows]) cullByX(into, x0, x1);
        // Moonlight: toward the moon's side of the sky (its x on the sky's 0..1), strength by the key.
        const moon = cycle.moon.y > 0 ? keyLevel(MOON_RIM_LEVELS, cycle) * mix.clear : 0;
        if (moon > 0.01) {
          moonRim.set(cycle.moon.x < 0.5 ? 'left' : 'right', MOON_RIM.alpha * Math.min(1, moon));
        }
        if (moon > 0.01 !== moonOn) {
          moonOn = moon > 0.01;
          props.filters = moonOn ? [moonRim.filter] : [];
        }
        // Outlines of the marked buildings (selected row, a night tier flash), cut by whatever stands in front.
        if (outlines) {
          const marks = scene.marks ?? [];
          if (marks.length > 0) {
            const items: OutlineItem<Sprite>[] = [];
            for (const child of props.children) {
              if (!(child instanceof Sprite)) continue;
              items.push({
                item: child,
                building: ownerOf.get(child) ?? null,
                visible: child.visible,
                z: child.zIndex,
                box: box(child),
              });
            }
            marks.forEach((m, i) => {
              const { parts, occluders } = outlineSets(items, m.building);
              outlines.draw(i, parts, occluders, m);
            });
          }
          outlines.hideFrom(marks.length);
        }
      },
    };
  });
}
