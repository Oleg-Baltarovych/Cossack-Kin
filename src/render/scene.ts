// What the game shows in the scene (plan M1-19, SPEC §6.5): per building its visual tier (which plot props stand),
// per plot its cosmetic variant (M2-10: which add-ons stand) and the wind. Render only reads it — render/bridge.ts
// fills it from store events; without a game (render alone, the M-ART look) every plot stands, no add-on does, and a
// breeze blows.
import { isVariantPlot } from '../content/variants.ts';
import type { Plot, PlotBuilding, WorldZone } from '../content/villages/khortytsia.layout.ts';
import type { BuildingId, VillageId } from '../content/lands.ts';
import type { PlotVariants, VisualTiers } from '../core/selectors.ts';
import type { CosmeticId } from '../content/monetization.ts';
import type { WaterLevel } from '../content/villages/velykyi-luh.ts';
import { WIND } from './atmosphere/config.ts';
import type { WeatherLook, WeatherScene } from './atmosphere/weather.ts';
import type { HeroesScene, SquadScene } from './agents/sim.ts';
import type { BirdKind } from './birds.ts';
import type { PlotMark } from './fx/outline.ts';

export interface SceneState {
  /** Visual tier per building; `null` = no game attached: show everything. */
  readonly tiers: VisualTiers | null;
  /** Cosmetic add-on set per plot (core `plotVariants`); `null` = none (no game, the M-ART showcase). */
  readonly variants: PlotVariants | null;
  /** Wind strength 0..1 for sails and sway. */
  readonly wind: number;
  /** Cossacks the army has on the scene (core `populationView`, M2-19); absent = no game: every Cossack walks. */
  readonly cossacks?: number;
  /** Villagers the household has on the scene (core `populationView`, M2-29 D); absent = no game: every villager. */
  readonly villagers?: number;
  /**
   * Seconds between food carts leaving the farm (core `populationView`, M2-20); `null` = no food, no carts; absent =
   * no game: the busiest traffic.
   */
  readonly cartPeriodS?: number | null;
  /**
   * Where the visitors' timetable comes from (M2-21): the game's seed and its clock (core `visitorAt` reads both);
   * `null` or absent = nobody visits (no game, the showcase). The same object for the bridge's whole life.
   */
  readonly visitors?: VisitorFeed | null;
  /**
   * The game's weather and season (M6-13, core `weatherView`); absent = no game: clear summer. The same object while it
   * lasts. What the world makes of it: atmosphere/weather.ts `skyScene`.
   */
  readonly weather?: WeatherScene;
  /** The game's clock (ms, `GameState.time.lastSeen`), read per frame by the rainbow; absent = no game. */
  readonly gameMs?: () => number;
  /**
   * The raid slots (M3-14, core `raidSceneView`): each open slot's squad home, away or back with its chest, and whether
   * the last change was seen live (a parade) or not (a load, an absence). Absent = no game: no raids.
   */
  readonly raids?: readonly SquadScene[];
  /**
   * The heroes (M4-15, core `heroesSceneView`): who has come, and whether his `HeroJoined` was seen live (he walks out
   * of his door) or not (an absence, a load: he is at his place). Absent = no game: no heroes.
   */
  readonly heroes?: HeroesScene;
  /**
   * Land 2's water now (M5-14, core `waterAt` through `netsView`): the channel, the bank and the flood follow it. Absent
   * = a land without it, or no game (a middle water).
   */
  readonly water?: WaterLevel;
  /**
   * Land 2's net slots open at the mechanic's step (M5-14, core `netSlotView`): each one's stakes on the water — empty,
   * a net set, or a catch to haul. A set net looks the same whatever the water since its start: its catch was fixed
   * then (M5-07), and the scene never hints at more. Absent = none.
   */
  readonly nets?: readonly NetLook[];
  /**
   * The fair day runs (M8-14, core `fairRunning`): the garlands over the fair building and, by day, its crowd. Absent =
   * no fair (no game).
   */
  readonly fair?: boolean;
  /**
   * The cosmetics worn (M8-14, core `wornCosmetics`, sorted); the world shows those it has art for (render/pieces.ts).
   * Absent = none (no game).
   */
  readonly worn?: readonly CosmeticId[];
  /** The building of the deal of the day (M6-15, core `dealBuildingAt`): its pennant is out. Absent, null = none. */
  readonly deal?: BuildingId | null;
  /**
   * What the bird and the visitor's sign are read from (M6-15, render/guests.ts); absent or null = none (no game, a land
   * on view). The same object for a game's whole life: another one is another game (`StateReplaced`).
   */
  readonly guests?: GuestFeed | null;
  /**
   * Buildings popping in right now (plan M2-12, Q5): their props are drawn at this scale about their pivots, in whole
   * px. Set by render/fx/build.ts for one frame at a time, never by the bridge.
   */
  readonly pop?: Readonly<Partial<Record<PlotBuilding, number>>>;
  /**
   * Buildings outlined this frame (M2-29, render/fx/outline.ts): the selected row's building and a new tier's night
   * rim. Set per frame by App and render/fx/build.ts, never by the bridge.
   */
  readonly marks?: readonly PlotMark[];
}

/** A net slot on the scene: no net, a net set, a catch waiting for the haul. */
export type NetLook = 'idle' | 'set' | 'ready';

/** The game's seed and a reader of its time (ms, `GameState.time.lastSeen`): read-only, for the visitors. */
export interface VisitorFeed {
  readonly seed: number;
  readonly gameMs: () => number;
}

/** What the game tells the guests: its seed and time, the last caught bird's slot and the last tapped visit's. */
export interface GuestFeed {
  readonly seed: number;
  readonly gameMs: () => number;
  readonly caught: () => number;
  readonly tapped: () => number;
}

export const DEFAULT_SCENE: SceneState = { tiers: null, variants: null, wind: WIND.strength };

export interface SoundSky {
  readonly dusk: number;
  readonly night: number;
  readonly dawn: number;
}

/**
 * What the sound reads of the world on screen (M7-09, SPEC §7.1/§7.2, `WorldApp.soundScene()`): read-only copies of
 * fields the render already keeps — the land, the camera's window, the sky's time of day, the scene's weather, wind and
 * land 2's water, and the layout's zones and river (shared, never changed). No pixels, nothing drawn.
 */
export interface SoundScene {
  readonly land: VillageId;
  /** The view's left edge and width (logical world px; the closer zoom shows a narrower window). */
  readonly camX: number;
  readonly viewW: number;
  /** The render clock's time of day (minutes after midnight; `?time=` pins it): what the sky shows. */
  readonly minutes: number;
  /** The sky's key times the sound's day and night follow (minutes): dusk, night, dawn (`skyKeys.ts`). */
  readonly sky: SoundSky;
  /** What falls on screen now (M6-13): rain only while drops are drawn, `snow` = winter's rain, which makes no sound. */
  readonly weather: WeatherLook;
  /** Wind strength 0..1 (sails and sway). */
  readonly wind: number;
  /** Land 2's water; undefined on a land without it. */
  readonly water: WaterLevel | undefined;
  readonly zones: readonly WorldZone[];
  /** The river's world span; null = a land without one. */
  readonly river: { readonly x0: number; readonly x1: number } | null;
}

/**
 * A moment of the world the sound plays (`WorldApp.onCue`): a builders' knock (M7-10) or the slot's bird coming into view
 * (M6-16; `slot`: which flight) at world x (logical px), or a lightning strike seen, `far` 0 (near) … 1.
 * None on a frozen clock but the knocks.
 */
export type WorldCue =
  | { readonly kind: 'knock'; readonly x: number }
  | { readonly kind: BirdKind; readonly x: number; readonly slot: number }
  | { readonly kind: 'thunder'; readonly far: number };

/** Whether a prop or decal with `plot` stands now. A variant add-on needs its plot's variant (none without a game). */
export function plotShown(plot: Plot | undefined, tiers: VisualTiers | null, variants: PlotVariants | null): boolean {
  if (plot?.variant !== undefined) {
    const v = variants && isVariantPlot(plot.building) ? variants[plot.building] : undefined;
    if (v !== plot.variant) return false;
  }
  if (!plot || !tiers) return true;
  const t = tiers[plot.building];
  if (t < plot.from || (plot.until !== undefined && t >= plot.until)) return false;
  return (plot.requires ?? []).every((r) => tiers[r.building] >= r.from);
}
