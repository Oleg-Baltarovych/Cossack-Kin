// Render-side settings. In production they are always the defaults; dev/test builds derive them from
// debug URL params (render/debug/params.ts). Field names are deliberately neutral so the production
// bundle carries no debug vocabulary (plan M0-05: no `freeze` string in dist/).

import type { VillageId } from '../content/lands.ts';
import type { WaterLevel } from '../content/villages/velykyi-luh.ts';
import type { ZoneId } from '../content/villages/khortytsia.layout.ts';
import type { WindLevel } from '../content/villages/khortytsia.ts';
import type { ZoomLevel } from './viewport.ts';

export const WEATHERS = ['clear', 'rain', 'fog'] as const;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
/** The world's zones (content `ZoneId`): `?zone=` puts the camera at the zone's anchor (M2-01). */
export const ZONES: readonly ZoneId[] = ['farm', 'suburb', 'sich'];
export const QUALITIES = ['low', 'med', 'high'] as const;
/** Land 2's water levels (content `WaterLevel`, the nets mechanic). */
export const WATERS: readonly WaterLevel[] = ['low', 'mid', 'high', 'flood'];
/** The game's wind levels (content `WindLevel`, land-1 mechanic). */
export const WINDS: readonly WindLevel[] = ['calm', 'breeze', 'storm'];

export type Weather = (typeof WEATHERS)[number];
export type Season = (typeof SEASONS)[number];
export type Zone = ZoneId;
export type Quality = (typeof QUALITIES)[number];
export type Wind = WindLevel;

export interface RenderSettings {
  /** Cosmetic RNG seed; `null` = random per session. */
  readonly seed: number | null;
  /** Animation time pinned to this many seconds; `null` = real time. */
  readonly frozenAt: number | null;
  /** Time of day pinned to minutes after midnight; `null` = the world's own clock (a day an hour long). */
  readonly fixedMinutes: number | null;
  /** Dev/test pin (`?weather=`; the test build's own is clear); `null` = the game's weather (M6-13). */
  readonly weather: Weather | null;
  /** Dev/test pin (`?season=`; the test build's own is summer); `null` = the game's season. */
  readonly season: Season | null;
  readonly zone: Zone;
  /** `null` = automatic (fps-based detection arrives in ART-18; until then treated as `high`). */
  readonly quality: Quality | null;
  readonly showOverlay: boolean;
  /** Initial camera x in logical px; `null` = scene default. */
  readonly camX: number | null;
  /** Initial zoom level (M2-03): 1 = closer, about the screen centre of the initial framing. */
  readonly zoom: ZoomLevel;
  /** «Менше руху» (SPEC §6.3, §6.8): plants stand upright (ART-14). The settings screen drives it from M2. */
  readonly lessMotion: boolean;
  /**
   * Dev/test: an animation lineup replaces the agents (render/debug/lineup.ts): `work` = the villager set (`?lineup`),
   * `raid` = the raid's figures (`?lineup=raid`, M3-13); `false` = the agents.
   */
  readonly lineup: false | LineupSet;
  /** Dev/test: sails, sway and smoke at this wind level whatever the game's wind is; `null` = the game's. */
  readonly fixedWind: Wind | null;
  /** Dev/test (`?lightprobe`): two fully lit light-map px at the frame's bottom corners (M4-15a mapping check). */
  readonly lightProbe: boolean;
  /** Dev/test (`?noswatch`): the debug palette swatch left out (review shots of a view with no sheet, M5-19). */
  readonly noSwatch: boolean;
  /** Dev/test: land 2's water at this level whatever the game's water is (`?water=`, M5-14); `null` = the game's. */
  readonly fixedWater: WaterLevel | null;
  /** Dev/test (`?guests=off`, the test build's own): no bird, no visitor's sign and no pennant of the deal (M6-15). */
  readonly guests: boolean;
  /** The world's land when no game is attached (dev/test `?land=`, M5-14); `null` = land 1. A game's own land wins. */
  readonly land: VillageId | null;
}

/** The dev lineups (`?lineup`, `?lineup=raid`). */
export type LineupSet = 'work' | 'raid';

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  seed: null,
  frozenAt: null,
  fixedMinutes: null,
  weather: null,
  season: null,
  zone: 'farm',
  quality: null,
  showOverlay: false,
  camX: null,
  zoom: 0,
  lessMotion: false,
  lineup: false,
  fixedWind: null,
  lightProbe: false,
  noSwatch: false,
  fixedWater: null,
  guests: true,
  land: null,
};
