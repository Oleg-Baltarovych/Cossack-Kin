// Pixi world app (plan §0, ADR 001): the world renders into a low-res worldRT of (W+1)×(H+1) logical px
// with nearest sampling, then one upscale sprite draws it ×scale to the canvas, shifted by
// −fracDevicePx device px. The camera moves the world by whole logical px only.
// Inside worldRT (ART-04/08): sky (ungraded light source) → far + mid landscape (ungraded, painted in the sky's
// colours) → graded container (clouds, ground … fx, one LitGradeFilter: the CPU-blended time-of-day and weather LUT, mixed at night
// with the «under fire» LUT by the light map, M4-15a) →
// [water passes, ART-09 water.ts: the band above the horizon mirrored into the river under it, two draw calls] →
// light layer (haze band) → post-grade container (emissive hook, debug swatch).
// CSP (M0-12): without this Pixi probes `new Function` (a CSP violation under `script-src 'self'`) and
// generates uniform/UBO sync code with it; the module swaps in eval-free polyfills before any renderer exists.
import 'pixi.js/unsafe-eval';
import {
  Application,
  Container,
  Rectangle,
  RenderTexture,
  Sprite,
  TextureSource,
  UPDATE_PRIORITY,
  type Texture,
} from 'pixi.js';
import type { ZoneId } from '../content/villages/khortytsia.layout.ts';
import type { VillageId } from '../content/lands.ts';
import { dayCycle } from './atmosphere/dayCycle.ts';
import { emissiveLevel, keyLevel, viewLift } from './atmosphere/emissive.ts';
import { createGrading, loadLuts } from './atmosphere/grading.ts';
import {
  changing,
  fallLevel,
  createStrikes,
  flashAt,
  heardLook,
  mixAt,
  overcast,
  rainbowAt,
  shiftTo,
  skyScene,
  type SkyFrame,
  type SkyScene,
  type WeatherShift,
} from './atmosphere/weather.ts';
import { createLightMap } from './lightMap.ts';
import { frame, frameLookup, loadAtlases, unloadAtlases, type Atlases } from './atlases.ts';
import type { LandWorld } from './world.ts';
import { worldPieces } from './pieces.ts';
import { framedY, layerOffset, levelView, revealY, skyShift, split } from './camera.ts';
import { skyPixel } from './atmosphere/skyPaint.ts';
import {
  cancel,
  createMotion,
  lose,
  glideTo,
  isSettled,
  jumpTo,
  move,
  press,
  release,
  setY,
  skipCentre,
  step,
  zoomTo,
  type CameraView,
  type PointerSample,
} from './camera/motion.ts';
import { zoneAt } from './zones.ts';
import { worldMinutes } from '../core/systems/world-time.ts';
import { createClock, createCosmeticRng, type RenderClock } from './clock.ts';
import { createWorldLayers, type WorldLayer } from './layers/index.ts';
import { createAgents } from './agents/sim.ts';
import { createAgentDriver, stepCap } from './agents/driver.ts';
import { createVisitClock } from './agents/visits.ts';
import { LINEUP, lineupPoses, raidLineupPoses } from './debug/lineup.ts';
import type { AgentContext, AgentCounts, SquadPhase } from './agents/sim.ts';
import { AGENT_BUDGET, BUILDERS } from '../content/agents.ts';
import { propFrames, type Figure } from './layers/Ground.ts';
import { horizonY } from './layers/Layer.ts';
import { createGuests, type GuestFrame, type GuestKind, type GuestsNow } from './guests.ts';
import type { BirdSky } from './birds.ts';
import { createWater } from './water.ts';
import { createBoats } from './boats.ts';
import { createPostGrade } from './postGrade.ts';
import { rampColor, rampCss } from './palette.ts';
import { DEFAULT_SCENE, type SceneState, type SoundScene, type WorldCue } from './scene.ts';
import { SOUND_SKY } from './onScreen.ts';
import { createWardrobe, groundLight, loadSeason, seasonScene, type SeasonSheets } from './season.ts';
import type { Quality, RenderSettings, Season } from './settings.ts';
import { createFpsProbe } from './quality.ts';
import {
  AUTO_QUALITY,
  BIRD,
  CAMERA,
  FRAMING,
  PLOT_MARK,
  PLOT_TAP,
  WIND_STRENGTH,
  WORK_GLINT,
} from './atmosphere/config.ts';
import { plotAt, plotSpan } from './plotHit.ts';
import { clientToGround, groundToClient } from './screenMap.ts';
import { createTargets } from './plotTargets.ts';
import { createCoinFx } from './fx/coins.ts';
import { createBuildFx } from './fx/build.ts';
import { createOutlines } from './fx/outline.ts';
import { shakeOffset } from './fx/shake.ts';
import type { PlotBuilding } from '../content/villages/khortytsia.layout.ts';
import { computeViewport, worldTargetSize, type Viewport, type ZoomLevel } from './viewport.ts';

/** SPEC §9.2: 30 fps idle / 60 interactive — fixed at 60 until the interaction-driven switch (M2). */
export const TARGET_FPS = 60;

/**
 * A tap on the world: client (CSS) px for DOM feedback, ground-space logical px for the scene, and the building drawn
 * there (M2-13, SPEC §3.3: a tap on a building opens its row instead of earning; `null` = open ground).
 */
export interface WorldTap {
  readonly clientX: number;
  readonly clientY: number;
  readonly x: number;
  readonly y: number;
  readonly building: PlotBuilding | null;
}

/** The bird and the visitor one can tap (M6-15): the UI's own controls and the action a tap sends read them here. */
export interface WorldGuests {
  readonly now: () => GuestsNow;
  /** Calls `listener` when who can be tapped changes; returns the unsubscribe. */
  readonly onChange: (listener: () => void) => () => void;
  /** Calls `listener` for a tap on a guest — such a tap is nobody else's (`onTap` does not hear it). */
  readonly onTap: (listener: (guest: GuestKind) => void) => () => void;
  /** Where the guest is on screen (client px), or null (e2e: what to tap). */
  readonly at: (guest: GuestKind) => { readonly x: number; readonly y: number } | null;
}

/** How a world is shown (M5-21 Б3). */
export interface WorldOptions {
  /** A land of the kin on view (M5-19): only looked at; at night its frame starts lower (`VIEW_NIGHT`). */
  readonly view?: boolean;
  /** The game's season now (M6-14): its sheets load with the atlases, so the first frame already wears them. */
  readonly season?: Season;
}

export interface WorldApp {
  readonly app: Application;
  readonly world: Container;
  readonly layers: readonly WorldLayer[];
  /** Post-grade container at ground parallax for emissive night masks (ART-05/16). */
  readonly emissive: Container;
  readonly atlases: Atlases;
  readonly clock: RenderClock;
  /** Cosmetic RNG (seeded by `?seed` in dev/test); never for game state. */
  readonly rng: () => number;
  /** The viewport on screen: the normal one, or the closer zoom level's (scale + 1, M2-03). */
  viewport(): Viewport;
  /** The quality tier in use (the auto-detect may change it once, ART-18). */
  quality(): Quality;
  /** Puts the camera at `camX` logical px at once (clamped to the world). */
  setCamX(camX: number): void;
  /** Glides the camera to the zone's anchor (UI tabs, M2-02); «менше руху» jumps. Cosmetic: no game state. */
  focusZone(zone: ZoneId): void;
  /** The camera x on screen in the last frame (logical px, a multiple of 1/scale). */
  camX(): number;
  /** Rows of the normal frame above the screen in the last frame (whole logical px; 0 at the normal level). */
  camY(): number;
  /** The zoom level on screen in the last frame (0 normal, 1 closer; pinch / ctrl+wheel, M2-03). */
  zoom(): ZoomLevel;
  /**
   * The closer view without a pinch (M9-08): the level switches about the middle of the world on screen, `bottom` being
   * the client y where the sheet over it begins. Nothing while a finger is on the world.
   */
  setZoom(level: ZoomLevel, bottom: number): void;
  /** Calls `listener` after each frame that changed `zoom()`; returns the unsubscribe. */
  readonly onZoom: (listener: () => void) => () => void;
  /** Agents alive on the world by role (M2-16; debug stats). */
  agentCounts(): AgentCounts;
  /** Villagers in a work animation this frame (M2-18; debug stats). */
  working(): number;
  /** Where each raid slot's squad is (M3-14; debug stats, e2e waits on it). */
  squads(): readonly SquadPhase[];
  /**
   * What the sound reads (M7-09, SPEC §7.2): the land, the camera's window, the time of day, weather, wind and water —
   * copies of fields the render keeps anyway (no pixels, nothing drawn). The audio polls it at 4 Hz.
   */
  soundScene(): SoundScene;
  /** Scaffold stages gone up since start, the builders' knocks (M2-18; debug stats). */
  knocks(): number;
  /** The world's moments the sound plays (M7-10: the builders' knocks, `build_hammer`); returns the unsubscribe. */
  onCue(listener: (cue: WorldCue) => void): () => void;
  /** The newest work glint: world x and age in ms (M2-18; debug stats, e2e finds one on screen). */
  lastGlint(): { readonly x: number; readonly ageMs: number } | null;
  /** Figures lit by night light this frame (M4-15a; debug stats). */
  litFigures(): number;
  /** The weather of the last frame: each look's share, the lightning, the rainbow (M6-13; debug stats). */
  sky(): SkyFrame;
  /** The seed of the cosmetic RNG and the agents (`?seed`, else random per session). */
  readonly seed: number;
  /** The land whose world this is (M5-14: another land = another world app). */
  readonly land: VillageId;
  /**
   * Calls `listener` with the zone under the view's centre now and whenever the camera settles in another one
   * (with hysteresis, M2-02: the panel tab follows the camera); returns the unsubscribe function.
   */
  readonly onZoneChange: (listener: (zone: ZoneId) => void) => () => void;
  /**
   * «Менше руху» at runtime (the settings switch, UI-03): every part of the world follows from the next frame — camera
   * (no glide, no coast), ambient clock, plants, smoke, sparks, dust, fireflies, splashes, coins, glints, builds, shake.
   */
  setLessMotion(on: boolean): void;
  /** What the game shows (plots by tier, wind); render/bridge.ts sets it from store events (M1-19). */
  setScene(scene: SceneState): void;
  /** The building drawn at a client (CSS px) point in the last frame, or `null` (the same test a tap makes). */
  plotAtClient(clientX: number, clientY: number): PlotBuilding | null;
  /**
   * The bottom sheet opened on `building`'s row (M2-13) with its top edge at client y `sheetTop`: at the closer zoom
   * level the camera moves up just enough that the building stays above the sheet; at the normal level y stays. With
   * `centre` (a quest's target, M3-15) a building off screen or at its edge first gets the camera x centred on it (a
   * glide; «менше руху»: a jump); a world tap's building is where the player sees it, so its x stays.
   */
  reveal(building: PlotBuilding, sheetTop: number, centre?: boolean): void;
  /**
   * A card pressed in the list (owner 2026-12-30): the camera x glides to centre `building`'s plot («менше руху»: a
   * jump) and, at the closer level, y clears a sheet with its top edge at client y `sheetTop`. Whether the plot then
   * stands clear above that edge; null = this land has no such plot, nothing moved.
   */
  show(building: PlotBuilding, sheetTop: number): boolean | null;
  /**
   * The building whose row is selected in the sheet (M2-29), or `null`: a 1-px warm outline on it in the world while it
   * is set. Cosmetic: no game state.
   */
  mark(building: PlotBuilding | null): void;
  /** Calls `listener` for every tap on the world (not a drag; both taps of a double tap); returns the unsubscribe. */
  onTap(listener: (tap: WorldTap) => void): () => void;
  readonly guests: WorldGuests;
  /** A tap coin at ground-space px (render/bridge.ts on the core's `Tapped`). */
  spawnCoin(x: number, y: number): void;
  /** A new building (level 0 → 1, M2-12): scaffold stages, then the pop and confetti. Cosmetic only. */
  construct(building: PlotBuilding): void;
  /** A new tier (M2-12): the flash and the rising standard (after the reveal if it is still being built). */
  celebrate(building: PlotBuilding): void;
  /** An ordinary upgrade (M2-29 D): the building squashes as the coins land; none under «менше руху». */
  bump(building: PlotBuilding): void;
  /**
   * The client point (CSS px) of `building`'s middle in the last frame, when the player sees it there — drawn, and the
   * world canvas is the topmost element at that point (not under the HUD or the sheet) — else `null` (M2-29 D: the
   * upgrade coins fly to it).
   */
  buildingOnScreen(building: PlotBuilding): { readonly x: number; readonly y: number } | null;
  /** A big event (M2-26, content SHAKE): the camera shakes SHAKE.px logical px for SHAKE.ms; none under «менше руху». */
  shake(): void;
  destroy(): void;
}

/** Which app currently owns `body[data-ready]` (StrictMode can run two apps back to back). */
let readyOwner: object | null = null;

/**
 * The world of one land (`land`: its layout and atlases, render/world.ts) — farm → suburb → Sich, one continuous world
 * (plan M2-01); `?zone=` only places the camera. A move to another land (M5-14) destroys this app and builds the next.
 */
export async function createWorldApp(
  host: HTMLElement,
  settings: RenderSettings,
  land: LandWorld,
  options: WorldOptions = {},
): Promise<WorldApp> {
  TextureSource.defaultOptions.scaleMode = 'nearest';
  host.style.background = rampCss('ink', 0);
  // A land on view at night (M5-21 Б3, art-director M5-19): the frame starts VIEW_NIGHT.lift rows lower — the dark sky
  // gives way to the yards above the board. Decided once, at the start (the clock's time of day then): the camera of a
  // short look, not a mode.
  const lift = viewLift(options.view === true, settings.fixedMinutes ?? worldMinutes(Date.now()));
  const horizonAt = (viewH: number): number => horizonY(viewH) - lift;

  // Atlases and LUTs first, so the first frame already has everything. A failed load releases what did load (a partial
  // atlas set inside loadAtlases; the whole set when the LUTs fail).
  const opening = settings.season ?? options.season ?? 'summer';
  const [atlasesLoad, lutsLoad, seasonLoad] = await Promise.allSettled([
    loadAtlases(land.atlases),
    loadLuts(),
    loadSeason(opening, land.land),
  ]);
  /** The season's sheets on screen (render/season.ts); null = summer. */
  let dressed: SeasonSheets | null = seasonLoad.status === 'fulfilled' ? seasonLoad.value : null;
  const releaseSheets = (): void => {
    if (atlasesLoad.status === 'fulfilled') void unloadAtlases(atlasesLoad.value);
    dressed?.release();
    dressed = null;
  };
  if (atlasesLoad.status === 'rejected' || lutsLoad.status === 'rejected') {
    releaseSheets();
    throw atlasesLoad.status === 'rejected' ? atlasesLoad.reason : lutsLoad.status === 'rejected' && lutsLoad.reason;
  }
  const atlases = atlasesLoad.value;
  const luts = lutsLoad.value;
  let vp = measure(host);
  let closerVp = measure(host, 1);
  const app = new Application();
  try {
    await app.init({
      preference: 'webgl',
      antialias: false,
      roundPixels: true,
      resolution: 1,
      autoDensity: false,
      width: vp.deviceW,
      height: vp.deviceH,
      backgroundColor: rampColor('ink', 0),
    });
  } catch (error) {
    // The canvas is not in the page yet; a renderer created before the failure still holds a GL context — release it
    // (a retry creates a new one). Pixi types `renderer` as always set, but it is unset when renderer creation threw.
    if ((app as { renderer?: unknown }).renderer) app.destroy({ removeView: true }, { children: true });
    releaseSheets();
    throw error;
  }

  // Teardown runs in reverse creation order: observer → ticker → layers → world → worldRT → app (+ canvas) → atlases.
  // It is used both by destroy() and when anything below throws during setup.
  const disposers: (() => void)[] = [];
  const disposeAll = (): void => {
    for (let undo = disposers.pop(); undo; undo = disposers.pop()) undo();
  };
  // The atlases go last, after the app and every sprite that drew from them.
  disposers.push(releaseSheets);
  disposers.push(() => {
    app.destroy({ removeView: true }, { children: true });
  });

  try {
    const canvas = app.canvas;
    canvas.style.display = 'block';
    canvas.style.imageRendering = 'pixelated';
    host.appendChild(canvas);

    let target = worldTargetSize(vp);
    const worldRT = RenderTexture.create({
      width: target.width,
      height: target.height,
      resolution: 1,
      scaleMode: 'nearest',
      antialias: false,
      dynamic: true,
    });
    disposers.push(() => {
      worldRT.destroy(true);
    });

    // The world renders in two parts with the water passes between them (ART-09): the base (sky … graded ground)
    // is what the river mirrors; the top (light layer with the haze band, post-grade emissive) lies over the water too.
    const world = new Container({ label: 'world' });
    const worldTop = new Container({ label: 'world-top' });
    disposers.push(() => {
      world.destroy();
      worldTop.destroy();
    });
    const grading = createGrading(luts);
    grading.setSeason(dressed?.luts ?? {});
    disposers.push(() => {
      grading.destroy();
    });
    const graded = new Container({ label: 'graded' });
    graded.filters = [grading.filter];
    disposers.push(() => {
      graded.filters = [];
      graded.destroy();
    });
    const layout = land.layout;
    // The world's conditional pieces (M8-14): the cosmetics it can wear and the fair day's garlands.
    const pieces = worldPieces(layout, land.worn, land.banner);
    // One seed for the cosmetic RNG and the agents (`?seed` in dev/test, else random): frozen frames repeat.
    const seed = settings.seed ?? Math.floor(Math.random() * 2 ** 32);
    /**
     * «Менше руху» now: the settings switch flips it while the world runs (`setLessMotion`, UI-03); every part reads it
     * per frame through `stillNow` — the camera, the ambient clock, agents, plants, smoke, sparks, dust, fireflies,
     * rain splashes, coins, glints, builds and the shake.
     */
    let lessMotion = settings.lessMotion;
    const stillNow = (): boolean => lessMotion;
    // People on the path graph (M2-16, M2-18): a pure pool stepped in whole ticks on the animation clock, never game
    // state; made on the first frame, so villagers start where that hour and the buildings standing put them. Made
    // once per world: a resize (`applyViewport`) only re-lays the layers and never touches the driver, so nobody
    // jumps; a move to another land (M5-14) tears the whole app down and builds the next land's.
    const agents = createAgentDriver(
      (ctx) => createAgents(layout.paths, layout.agents, AGENT_BUDGET, seed, ctx, layout.raid, layout.fair?.crowd),
      stepCap(settings.frozenAt !== null),
    );
    /** The agents' context, rewritten in place each frame (the pool reads it during `advance`, never keeps it). */
    const agentCtx: { -readonly [K in keyof AgentContext]-?: AgentContext[K] } = {
      minutes: 0,
      tiers: null,
      cossacks: undefined,
      villagers: undefined,
      cartPeriodS: undefined,
      visit: null,
      builds: undefined,
      raids: undefined,
      lessMotion,
      heroes: undefined,
      fair: undefined,
      closed: undefined,
    };
    // The visitors' timetable (M2-21): the core's, on the game's seed and time, read through the scene's feed.
    const visits = createVisitClock(settings.frozenAt !== null);
    // Every texture of the scene comes from the wardrobe, which turns them all with the season (M6-14).
    const wardrobe = createWardrobe(frameLookup(atlases, land.atlases));
    wardrobe.dress(dressed, []);
    disposers.push(() => {
      wardrobe.destroy();
    });
    const findFrame = wardrobe.find;
    const sceneFrame = (name: string): Texture => {
      const texture = wardrobe.find(name);
      if (!texture) throw new Error(`no world atlas has frame "${name}" — run \`pnpm sprites\``);
      return texture;
    };
    // The debug swatch (and its atlas) exist only in dev/test builds; production drops both (M0-08 review).
    const post = createPostGrade({
      layout,
      frame: findFrame,
      quality: settings.quality ?? AUTO_QUALITY.start,
      lessMotion: stillNow,
      pieces,
      swatch: __CK_DEBUG__ && !settings.noSwatch ? frame(atlases, 'debug', 'swatch/idle/00') : undefined,
    });
    disposers.push(() => {
      post.destroy();
    });
    // Outlines of the selected building and of a new tier at night (M2-29): one slot each, after the grade.
    const outlines = createOutlines(2);
    disposers.push(() => {
      outlines.destroy();
    });
    /** The agents' figures by id: the ground layer keeps them, the light map lights them (M4-15a). */
    const figures = new Map<number, Figure>();
    const layers = createWorldLayers({
      figures,
      outlines,
      pieces,
      layout,
      frame: sceneFrame,
      over: wardrobe.over,
      extra: wardrobe.extra,
      quality: settings.quality ?? AUTO_QUALITY.start,
      lessMotion: stillNow,
    });
    // Night light (M4-15a, ADR 015): fires, windows, torches and the beacon light the graded world through a light map.
    const lightMap = createLightMap({ layout, findFrame, figures, probe: __CK_DEBUG__ && settings.lightProbe });
    disposers.push(() => {
      grading.setLightMap(null);
      lightMap.destroy();
    });
    const water = createWater(worldRT, layout.river);
    disposers.push(() => {
      water.destroy();
    });
    disposers.push(() => {
      for (const layer of layers) layer.destroy();
    });
    for (const layer of layers) {
      // Sky, far/mid landscape (painted in the sky's colours) and the light layer are not graded by the world LUT.
      const ungraded = layer.id === 'sky' || layer.id === 'far' || layer.id === 'mid' || layer.id === 'light';
      if (layer.id === 'light') {
        world.addChild(graded);
        worldTop.addChild(layer.container, outlines.container);
        continue;
      }
      (ungraded ? world : graded).addChild(layer.container);
    }
    // Tap coins over the world, after the grade (UI feedback: as bright at night as at noon, art-director M1-19).
    const coins = createCoinFx(
      Array.from({ length: 4 }, (_, i) => sceneFrame(`coin/idle/${String(i).padStart(2, '0')}`)),
      stillNow,
    );
    worldTop.addChild(coins.container);
    // The work-done glint over a villager (M2-18): its own look, never the coin (it is no income).
    const glints = createCoinFx(
      Array.from({ length: 4 }, (_, i) => sceneFrame(`glint/idle/${String(i).padStart(2, '0')}`)),
      stillNow,
      WORK_GLINT,
    );
    worldTop.addChild(glints.container);
    /** The newest work glint (world x, birth ms): debug stats only. */
    let lastGlint: { x: number; bornMs: number } | null = null;
    disposers.push(() => {
      coins.destroy();
      glints.destroy();
    });
    // Construction and tier juice (M2-12): scaffolds, dust and the standard graded right over the ground layer;
    // confetti and the flash after the grade, like the coins.
    // The builders' knocks (M2-18): counted for the debug stats, and each one a cue for the sound (M7-10).
    let knocks = 0;
    const cueListeners = new Set<(cue: WorldCue) => void>();
    const tell = (cue: WorldCue): void => {
      for (const l of cueListeners) l(cue);
    };
    const groundLayer = layers.find((l) => l.id === 'ground');
    const build = createBuildFx(
      layout,
      sceneFrame,
      stillNow,
      () => horizonAt(target.height),
      (_building, x) => {
        knocks += 1;
        if (x !== undefined) tell({ kind: 'knock', x });
      },
      // M2-29 D: the scaffold waits for its first builder (not under `?freeze`: shots keep the plain clock) and stands
      // Y-sorted among the props, so the men before it are drawn over its rails.
      (building) => agents.crew(building),
      settings.frozenAt === null ? BUILDERS.waitMaxS * 1000 : 0,
      groundLayer?.container.getChildByLabel('props', true) ?? undefined,
    );
    graded.addChildAt(
      build.world,
      groundLayer ? graded.getChildIndex(groundLayer.container) + 1 : graded.children.length,
    );
    worldTop.addChild(build.top);
    disposers.push(() => {
      build.destroy();
    });
    // The guests (M6-15): the bird and the visitor's sign, after the grade.
    const guestChange = new Set<() => void>();
    const guestTap = new Set<(guest: GuestKind) => void>();
    const guests = createGuests({
      land: land.land,
      layout,
      frame: sceneFrame,
      lessMotion: stillNow,
      frozen: settings.frozenAt !== null,
      onChange: () => {
        for (const l of [...guestChange]) l();
      },
      onTaken: (x, y) => {
        glints.spawn(x, y, performance.now() / 1000);
      },
      onSeen: (kind, x, slot) => {
        tell({ kind, x, slot });
      },
    });
    worldTop.addChild(guests.container);
    disposers.push(() => {
      guests.destroy();
      guestChange.clear();
      guestTap.clear();
    });
    worldTop.addChild(post.container);
    // Boats over the water, graded like the world, under the haze band and the rain (M2-11).
    const boats = createBoats(layout.boats, layout.river, sceneFrame, grading.filter);
    worldTop.addChildAt(boats.container, 0);
    worldTop.addChildAt(boats.film, 1);
    disposers.push(() => {
      boats.destroy();
    });

    const upscale = new Sprite({ texture: worldRT, label: 'upscale', roundPixels: true });
    app.stage.addChild(upscale);

    const anchorX = (zone: ZoneId): number => layout.zones.find((z) => z.id === zone)?.anchorX ?? 0;
    // Camera (M2-02): drag, inertia, glides — pure motion state (camera/motion.ts), stepped once per frame.
    let motion = createMotion(settings.camX ?? anchorX(settings.zone));
    /** `?lineup` stands from the start camera's left edge (dev/test). */
    const lineupX = Math.round(motion.x);
    /** When the running camera shake began (performance.now ms), or null (M2-26). */
    let shakeFrom: number | null = null;
    const zoneListeners = new Set<(zone: ZoneId) => void>();
    const zoomListeners = new Set<() => void>();
    let zone: ZoneId | null = null;
    let settled = true;
    /** `?wind=` (dev/test) pins the wind strength over whatever the game's wind is; `?water=` land 2's water (M5-14). */
    const withWind = (next: SceneState): SceneState => {
      const own = settings.guests ? next : { ...next, guests: null, deal: null };
      const windy = settings.fixedWind === null ? own : { ...own, wind: WIND_STRENGTH[settings.fixedWind] };
      return settings.fixedWater === null ? windy : { ...windy, water: settings.fixedWater };
    };
    let scene: SceneState = withWind(DEFAULT_SCENE);
    /** What the guests read, written anew each frame. */
    const guestSky: { -readonly [K in keyof BirdSky]: BirdSky[K] } = { x0: 0, w: 0, top: 0, horizon: 0 };
    const guestFrame: { -readonly [K in keyof GuestFrame]: GuestFrame[K] } = {
      seconds: 0,
      scene,
      winter: false,
      night: 0,
      warm: 1,
      sky: guestSky,
      visit: null,
      poses: [],
    };
    // The weather (M6-13): the game's, or the pins'; what is on screen moves to it over WEATHER_SHIFT.seconds. Until the
    // first frame there is nothing to move from: a world opened in rain (a load, another land) starts in rain.
    let sky: SkyScene = skyScene(settings, scene);
    let shift: WeatherShift = shiftTo(null, sky.look, 0);
    let opened = false;
    // The season (M6-14) turns once its sheets are here and in the GPU: the next frame shows all of it. A sheet that does
    // not come leaves summer. `asked` keeps a slow answer from dressing the world for a season already gone.
    let asked: Season = opening;
    let next: { readonly sheets: SeasonSheets | null } | null = null;
    let gone = false;
    disposers.push(() => {
      gone = true;
      next?.sheets?.release();
    });
    const turnTo = async (season: Season): Promise<void> => {
      if (season === asked) return;
      asked = season;
      const sheets = await loadSeason(season, land.land);
      if (gone || asked !== season) {
        sheets?.release();
        return;
      }
      next?.sheets?.release();
      for (const source of new Set([...(sheets?.frames.values() ?? [])].map((t) => t.source)))
        app.renderer.texture.initSource(source);
      next = { sheets };
    };
    // Hit-test targets of the drawn props (M2-13), laid out for the current horizon row.
    const targets = createTargets(layout, (p) =>
      sceneFrame(p.animate ? `${p.sprite}/idle/00` : propFrames(p.sprite).base),
    );
    const applySeason = (): void => {
      if (!next) return;
      const old = dressed;
      dressed = next.sheets;
      next = null;
      wardrobe.dress(dressed, [world, worldTop, lightMap.container]);
      targets.clear();
      grading.setSeason(dressed?.luts ?? {});
      old?.release();
    };
    const applyScene = (scenery: SceneState): void => {
      const windy = withWind(scenery);
      sky = skyScene(settings, windy);
      void turnTo(sky.season);
      shift = shiftTo(opened && !clock.frozen ? shift : null, sky.look, clock.seconds());
      scene = sky.wind === windy.wind ? windy : { ...windy, wind: sky.wind };
    };
    /** The sky of this frame; the last one is kept for the sound and the stats. */
    const skyAt = (seconds: number, sunY: number): SkyFrame => {
      const mix = mixAt(shift, seconds);
      const { rainbowFrom } = sky;
      return {
        mix,
        thunder: sky.thunder,
        // Lightning only with the rain down, and none under «менше руху».
        flash: sky.thunder && !lessMotion && fallLevel(mix.rain) >= 1 ? flashAt(sky.draw, seconds) : 0,
        rainbow:
          rainbowFrom === null || !scene.gameMs
            ? 0
            : rainbowAt((scene.gameMs() - rainbowFrom) / 1000, sunY) * mix.clear,
      };
    };
    let skyNow: SkyFrame = skyAt(0, 0);
    const strikes = createStrikes(settings.frozenAt !== null);
    // The scene drawn in the last frame (a building under scaffolding is still empty there): what a tap hits.
    let drawn: SceneState = DEFAULT_SCENE;
    /** The building whose row is selected in the sheet (`mark`), outlined in the world. */
    let marked: PlotBuilding | null = null;
    const selectColor = {
      day: rampColor(...PLOT_MARK.select.day),
      night: rampColor(...PLOT_MARK.select.night),
    };
    // The camera of the last frame: a tap is read in the frame the player saw.
    let lastCam = { ...split(motion.x, vp.scale), scale: vp.scale, y: 0, level: motion.level };
    // Quality (ART-18): a fixed `?quality`, else auto — start at AUTO_QUALITY.start and let the fps probe pick once.
    // No probe under `?freeze`: screenshots must not change tier mid-test.
    let quality: Quality = settings.quality ?? AUTO_QUALITY.start;
    const probe = settings.quality === null && settings.frozenAt === null ? createFpsProbe() : null;
    const applyQuality = (q: Quality): void => {
      quality = q;
      for (const layer of layers) layer.setQuality(q);
      post.setQuality(q);
    };
    const clock = createClock({
      frozenAt: settings.frozenAt,
      fixedMinutes: settings.fixedMinutes,
      nowMs: () => performance.now(),
      worldMinutes: () => worldMinutes(Date.now()),
    });
    const rng = createCosmeticRng(seed);

    const applyViewport = (): void => {
      vp = measure(host);
      closerVp = measure(host, 1);
      target = worldTargetSize(vp);
      app.renderer.resize(vp.deviceW, vp.deviceH, 1);
      const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      canvas.style.width = `${String(vp.deviceW / dpr)}px`;
      canvas.style.height = `${String(vp.deviceH / dpr)}px`;
      worldRT.resize(target.width, target.height, 1);
      lightMap.resize(target.width, target.height, horizonAt(target.height));
      const size = {
        viewW: target.width,
        viewH: target.height,
        worldW: layout.width,
        horizon: horizonAt(target.height),
      };
      for (const layer of layers) layer.resize(size);
      post.resize(size);
      water.resize(target.width, target.height, horizonAt(target.height));
      boats.resize(horizonAt(target.height));
      // Whole worldRT: the filter pass covers every row even where the graded layers draw nothing yet.
      graded.filterArea = new Rectangle(0, 0, target.width, target.height);
    };
    applyViewport();
    // Bounds use the visible width ceil(deviceW/scale) (= target.width − 1 at the normal level), not logicalW (floor):
    // with floor, the camera could stop up to one partial column past the world's right edge. The spare RT column is
    // only on screen while frac > 0, i.e. strictly inside the bounds. Zoom (M2-03): worldRT and every layer stay laid
    // out for the normal level; the closer level only shows a window of worldRT at scale + 1 (upscale sprite), so
    // culling, water, light shafts and the draw-call count are those of the normal level.
    const cameraView = (): CameraView => ({
      levels: [levelView(vp, 0, layout.width), levelView(vp, 1, layout.width)],
      lessMotion,
    });
    if (settings.zoom === 1) {
      // x about the screen centre of the `cam`/`zone` framing; y = the closer level's own framing (M2-29 review).
      const view = cameraView();
      motion = zoomTo(motion, 1, { x: vp.deviceW / 2 / vp.scale, y: vp.deviceH / 2 / vp.scale }, view);
      const rows = vp.deviceH / view.levels[1].scale;
      const y = framedY({ horizon: horizonAt(target.height), rows, maxY: view.levels[1].maxY }, FRAMING.closer);
      motion = setY(motion, y, view);
      // Before the first frame (stats, a tap): the camera as it will be drawn.
      const s = vp.scale + motion.level;
      lastCam = { ...split(motion.x, s), scale: s, y: Math.round(motion.y), level: motion.level };
    }
    zone = zoneAt(layout.zones, motion.x + cameraView().levels[motion.level].viewW / 2, null, CAMERA.zoneHysteresisPx);

    // Runs at NORMAL priority, i.e. before Application's own stage render (LOW).
    const renderWorld = (): void => {
      applySeason();
      const season = dressed?.look ?? null;
      const view = cameraView();
      motion = step(motion, performance.now(), view);
      const lv = view.levels[motion.level];
      const cam = split(motion.x, lv.scale, lv.bounds);
      // Vertical camera in whole logical px: rows stay on the scale×scale grid (row phase 0).
      const camY = Math.round(motion.y);
      const zoomed = motion.level !== lastCam.level;
      lastCam = { ...cam, scale: lv.scale, y: camY, level: motion.level };
      if (zoomed) for (const l of [...zoomListeners]) l();
      // The tab follows the camera once it has settled (not during a drag, coast, glide or pinch).
      const nowSettled = isSettled(motion);
      if (nowSettled && !settled) {
        const next = zoneAt(layout.zones, motion.x + lv.viewW / 2, zone, CAMERA.zoneHysteresisPx);
        if (next && next !== zone) {
          zone = next;
          for (const l of [...zoneListeners]) l(next);
        }
      }
      settled = nowSettled;
      const minutes = clock.minutesOfDay();
      const seconds = clock.seconds();
      const ambient = lessMotion ? 0 : seconds;
      // People walk on `seconds`, not `ambient`: «менше руху» stills shake, parallax and big tweens (SPEC §6.8), not
      // walking.
      agentCtx.minutes = minutes;
      agentCtx.tiers = scene.tiers;
      agentCtx.cossacks = scene.cossacks;
      agentCtx.villagers = scene.villagers;
      agentCtx.cartPeriodS = scene.cartPeriodS;
      agentCtx.visit = visits.at(scene.visitors, seconds);
      agentCtx.builds = build.scaffolds();
      agentCtx.raids = scene.raids;
      agentCtx.heroes = scene.heroes;
      agentCtx.fair = scene.fair;
      agentCtx.lessMotion = lessMotion;
      agentCtx.closed = season?.closed;
      agents.advance(seconds, agentCtx);
      // A finished work spell sparks a glint over the worker (M2-18, decoration only — never the coin; at most
      // `perFrame` at once after a catch-up). Not under `?freeze`: its one jump finishes many spells, and a glint in
      // mid-air would make the shot depend on real time.
      if (settings.frozenAt === null) {
        const done = agents.done();
        const y0 = horizonAt(target.height) - WORK_GLINT.lift;
        for (let i = 0; i < Math.min(done.count, WORK_GLINT.perFrame); i++) {
          const d = done.slots[i];
          if (!d) continue;
          glints.spawn(d.x, y0 + d.ground, performance.now() / 1000);
          lastGlint = { x: d.x, bornMs: performance.now() };
        }
      }
      const cycle = dayCycle(minutes);
      opened = true;
      skyNow = skyAt(seconds, cycle.sun.y);
      const far = strikes(sky.draw, seconds, skyNow.flash);
      if (far !== null) tell({ kind: 'thunder', far });
      // The scene as it looks this frame: a building under scaffolding still empty, a popping one scaled (M2-12).
      const emissive = emissiveLevel(cycle);
      const presented = seasonScene(season, build.present(scene, performance.now(), emissive));
      const shown: SceneState = marked
        ? {
            ...presented,
            marks: [
              {
                building: marked,
                color: emissive >= PLOT_MARK.nightFrom ? selectColor.night : selectColor.day,
                alpha: 1,
              },
              ...(presented.marks ?? []),
            ],
          }
        : presented;
      drawn = shown;
      // Closer level: the sky band moves down just enough to keep the shown disc in the window (art-director, M2-03).
      const skyH = horizonAt(target.height);
      const disc = cycle.sun.y > 0 ? cycle.sun : cycle.moon.y > 0 ? cycle.moon : null;
      const skyY = skyShift({
        camY,
        discRow: disc ? skyPixel(disc, target.width, skyH).y : null,
        horizon: skyH,
        margin: CAMERA.skyDiscMarginPx,
      });
      guestSky.x0 = cam.worldPx;
      guestSky.w = Math.ceil(vp.deviceW / lv.scale);
      guestSky.top = camY + Math.round((FRAMING.windowTop * vp.deviceH) / lv.scale);
      guestSky.horizon = skyH;
      guestFrame.seconds = seconds;
      guestFrame.scene = shown;
      guestFrame.winter = sky.season === 'winter';
      guestFrame.night = emissive;
      guestFrame.warm = keyLevel(BIRD.night.warm, cycle);
      guestFrame.visit = agentCtx.visit;
      guestFrame.poses = agents.poses();
      guests.update(guestFrame);
      let painted = false;
      const frameInfo = {
        minutes,
        seconds,
        // Dev/test `?lineup`: the villager animation set in two rows at the start camera (M2-17 review shots);
        // `?lineup=raid` the raid's figures (M3-13).
        agents:
          __CK_DEBUG__ && settings.lineup
            ? (settings.lineup === 'raid' ? raidLineupPoses : lineupPoses)(
                lineupX,
                LINEUP.ground,
                seconds,
                agents.counts().total,
              )
            : agents.poses(),
        ambient,
        cycle,
        sky: skyNow,
        season,
        mayPaint: () => {
          if (painted && changing(skyNow.mix)) return false;
          painted = true;
          return true;
        },
        camX: cam.worldPx,
        cameraMoving: !nowSettled,
        nowMs: performance.now(),
        scene: shown,
        skyY,
      };
      if (probe && !probe.verdict()) {
        probe.sample(performance.now());
        const picked = probe.verdict();
        if (picked && picked !== quality) applyQuality(picked);
      }
      grading.update(cycle, minutes, overcast(skyNow.mix), skyNow.flash);
      post.setEmissive(emissiveLevel(frameInfo.cycle));
      post.update(frameInfo.ambient, shown, frameInfo.agents);
      for (const layer of layers) {
        layer.update(frameInfo);
        layer.container.x = layerOffset(cam.worldPx, layer.parallax);
        if (layer.id === 'sky') layer.container.y = skyY;
      }
      post.container.x = layerOffset(cam.worldPx, post.parallax);
      outlines.container.x = layerOffset(cam.worldPx, 1);
      coins.container.x = layerOffset(cam.worldPx, 1);
      glints.container.x = coins.container.x;
      guests.container.x = coins.container.x;
      build.top.x = coins.container.x;
      build.world.x = coins.container.x;
      const shelf = season?.ice ? wardrobe.extra('ice/idle/00') : null;
      const bay = season?.ice ? wardrobe.extra('ice-bay/idle/00') : null;
      boats.freeze(
        season && shelf && bay && land.land === 'khortytsia' ? { shelf, bay, light: groundLight(season, cycle) } : null,
      );
      boats.update(frameInfo.ambient, frameInfo.cycle, cam.worldPx, target.width, fallLevel(skyNow.mix.rain));
      boats.container.x = layerOffset(cam.worldPx, 1);
      boats.film.x = boats.container.x;
      coins.update(performance.now() / 1000);
      glints.update(performance.now() / 1000);
      upscale.scale.set(lv.scale);
      upscale.x = -cam.fracDevicePx;
      // The shake (M2-26) moves the whole frame by whole logical px of the level on screen; vertical only, so the rows
      // it bares stay under the HUD and the sheet.
      let shakeY = 0;
      if (shakeFrom !== null) {
        shakeY = lessMotion ? 0 : shakeOffset(performance.now() - shakeFrom);
        if (shakeY === 0) shakeFrom = null;
      }
      upscale.y = (shakeY - camY) * lv.scale;
      // The light map first, only on a night with light (its own target; by day the grade reads none).
      const lit = lightMap.update(frameInfo);
      grading.setLightMap(lit ? lightMap.source : null);
      if (lit) lightMap.render(app.renderer);
      app.renderer.render({ container: world, target: worldRT, clear: true });
      water.render(app.renderer, frameInfo.ambient, frameInfo.cycle, cam.worldPx, skyY, skyNow.mix);
      app.renderer.render({ container: worldTop, target: worldRT, clear: false });
    };
    app.ticker.maxFPS = TARGET_FPS;
    app.ticker.add(renderWorld);
    disposers.push(() => {
      app.ticker.remove(renderWorld);
    });

    // Readiness for screenshots (plan M0-05/08): atlases are loaded (awaited above) and the first frame
    // reached the canvas (UTILITY runs after LOW).
    const readyToken = {};
    app.ticker.addOnce(
      () => {
        document.body.dataset.ready = '1';
        readyOwner = readyToken;
      },
      undefined,
      UPDATE_PRIORITY.UTILITY,
    );
    disposers.push(() => {
      if (readyOwner !== readyToken) return;
      delete document.body.dataset.ready;
      readyOwner = null;
    });

    // Pointer (M1-19, M2-02): one finger drags the camera (with inertia); a press that stays within the slop is a tap at
    // the ground-space logical px of the frame on screen; a double tap also centres the tapped point (motion.ts).
    // A second finger pinches between the two zoom levels (M2-03); lifting one hands back to a one-finger drag.
    // `touch-action: none` keeps the browser from taking the pan and the pinch; no long-press callout,
    // selection or context menu on the world. Times are `performance.now()`, not `e.timeStamp`: the frame clock uses
    // it too (and Playwright's fake clock moves it, but not event timestamps).
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';
    canvas.style.setProperty('-webkit-touch-callout', 'none');
    const tapListeners = new Set<(tap: WorldTap) => void>();
    /**
     * Screen logical px of a client point at the zoom level on screen (the frame's sub-px shift not included: drags
     * work in screen space).
     */
    const screenAt = (clientX: number, clientY: number): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      const scale = vp.scale + motion.level;
      return { x: ((clientX - rect.left) * dpr) / scale, y: ((clientY - rect.top) * dpr) / scale };
    };
    const dprNow = (): number => (window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
    /** Ground-space px under a client point in the frame on screen (render/screenMap.ts: one model with the coins'). */
    const groundAtClient = (clientX: number, clientY: number): { x: number; y: number } =>
      clientToGround({ x: clientX, y: clientY }, lastCam, canvas.getBoundingClientRect(), dprNow());
    const hit = (g: { x: number; y: number }) =>
      plotAt(targets.at(horizonAt(target.height)), g, drawn, PLOT_TAP.slopPx);
    const pointer = (e: PointerEvent): PointerSample => ({
      id: e.pointerId,
      ...screenAt(e.clientX, e.clientY),
      t: performance.now(),
      primary: e.isPrimary,
    });
    const holds = (id: number): boolean => {
      const { mode } = motion;
      if (mode.kind === 'pinch') return mode.a.id === id || mode.b.id === id;
      return (mode.kind === 'press' || mode.kind === 'drag') && mode.id === id;
    };
    const onDown = (e: PointerEvent): void => {
      if (e.button !== 0) return; // mouse: left button only
      motion = press(motion, pointer(e), cameraView());
      if (!holds(e.pointerId)) return; // an ignored third finger
      // Keep the moves and the release coming when the finger leaves the canvas (e.g. over the HUD).
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone (released before this handler ran): nothing to capture.
      }
    };
    const onMove = (e: PointerEvent): void => {
      motion = move(motion, pointer(e), cameraView());
    };
    const onUp = (e: PointerEvent): void => {
      const p = pointer(e);
      const r = release(motion, p, cameraView());
      motion = r.motion;
      if (!r.tap) return;
      // Ground-space px of the frame on screen.
      const g = groundAtClient(e.clientX, e.clientY);
      // A guest first (M6-15): it is small, it moves and it goes. With nobody to send the action (the UI's chunk is on
      // its way, or failed) the tap is an ordinary one.
      const guest = guestTap.size > 0 && guests.hit(g, (BIRD.tapCss * dprNow()) / lastCam.scale);
      if (guest) {
        motion = skipCentre(motion);
        for (const l of [...guestTap]) l(guest);
        return;
      }
      const building = hit(g);
      // A (double) tap on a building opens its row: the camera stays (M2-02 hook).
      if (building) motion = skipCentre(motion);
      const tap: WorldTap = { clientX: e.clientX, clientY: e.clientY, ...g, building };
      for (const l of [...tapListeners]) l(tap);
    };
    // The OS took the pointer (scroll, system gesture) or the capture was lost: no tap, no inertia.
    // One finger of a pinch: the other one drags on.
    const onLost = (e: PointerEvent): void => {
      motion = lose(motion, e.pointerId, performance.now(), cameraView());
    };
    // Focus or the page went away mid-gesture: the up will never come.
    const onAway = (): void => {
      if (document.visibilityState === 'hidden' || !document.hasFocus())
        motion = cancel(motion, performance.now(), cameraView());
    };
    const onContextMenu = (e: Event): void => {
      e.preventDefault();
    };
    // Desktop equivalent of the pinch: ctrl+wheel (also what a trackpad pinch sends) about the cursor; |deltaY| adds up
    // to `CAMERA.wheelZoomPx` per switch, so trackpad jitter cannot flip levels. The page itself never zooms over the
    // world. A plain sideways wheel (deltaX, or shift+wheel) pans the camera.
    let wheelZoom = 0;
    const onWheel = (e: WheelEvent): void => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1; // lines / pages → css px
      if (e.ctrlKey) {
        e.preventDefault();
        const dy = e.deltaY * unit;
        if (dy === 0) return;
        wheelZoom = Math.sign(dy) === Math.sign(wheelZoom) ? wheelZoom + dy : dy;
        if (Math.abs(wheelZoom) < CAMERA.wheelZoomPx) return;
        const level: ZoomLevel = wheelZoom < 0 ? 1 : 0;
        wheelZoom = 0;
        const next = zoomTo(motion, level, screenAt(e.clientX, e.clientY), cameraView());
        if (next !== motion) settled = false; // the tab may follow the new view centre
        motion = next;
        return;
      }
      const dx = (e.deltaX !== 0 ? e.deltaX : e.shiftKey ? e.deltaY : 0) * unit;
      const k = motion.mode.kind;
      if (dx === 0 || k === 'press' || k === 'drag' || k === 'pinch') return;
      e.preventDefault();
      const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      motion = jumpTo(motion, motion.x + (dx * dpr) / (vp.scale + motion.level), cameraView());
      settled = false;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onLost);
    canvas.addEventListener('lostpointercapture', onLost);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('blur', onAway);
    document.addEventListener('visibilitychange', onAway);
    disposers.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onLost);
      canvas.removeEventListener('lostpointercapture', onLost);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('blur', onAway);
      document.removeEventListener('visibilitychange', onAway);
      tapListeners.clear();
      zoneListeners.clear();
      zoomListeners.clear();
    });

    const observer = new ResizeObserver(applyViewport);
    observer.observe(host);
    disposers.push(() => {
      observer.disconnect();
    });

    return {
      app,
      world,
      layers,
      emissive: post.emissive,
      atlases,
      clock,
      rng,
      viewport: () => (lastCam.level === 0 ? vp : closerVp),
      quality: () => quality,
      setCamX: (x) => {
        motion = jumpTo(motion, x, cameraView());
      },
      focusZone: (zone) => {
        // The anchor frames the zone at the normal level; the closer view keeps the same centre.
        const view = cameraView();
        const centring = (view.levels[0].viewW - view.levels[motion.level].viewW) / 2;
        motion = glideTo(motion, anchorX(zone) + centring, performance.now(), view);
      },
      camX: () => lastCam.worldPx + lastCam.fracDevicePx / lastCam.scale,
      camY: () => lastCam.y,
      zoom: () => lastCam.level,
      setZoom: (level, bottom) => {
        const rect = canvas.getBoundingClientRect();
        const next = zoomTo(motion, level, screenAt(rect.left + rect.width / 2, (rect.top + bottom) / 2), cameraView());
        if (next !== motion) settled = false; // as the wheel's: the tab may follow the new view centre
        motion = next;
      },
      onZoom: (listener) => {
        zoomListeners.add(listener);
        return () => {
          zoomListeners.delete(listener);
        };
      },
      agentCounts: () => agents.counts(),
      working: () => agents.working(),
      squads: () => agents.squads(),
      soundScene: () => ({
        land: land.land,
        camX: lastCam.worldPx + lastCam.fracDevicePx / lastCam.scale,
        viewW: (lastCam.level === 0 ? vp : closerVp).deviceW / lastCam.scale,
        minutes: clock.minutesOfDay(),
        sky: SOUND_SKY,
        weather: heardLook(skyNow.mix),
        wind: scene.wind,
        water: scene.water,
        zones: layout.zones,
        river: layout.river,
      }),
      knocks: () => knocks,
      onCue: (listener) => {
        cueListeners.add(listener);
        return () => {
          cueListeners.delete(listener);
        };
      },
      litFigures: () => lightMap.lit(),
      sky: () => skyNow,
      lastGlint: () => (lastGlint ? { x: lastGlint.x, ageMs: performance.now() - lastGlint.bornMs } : null),
      seed,
      land: land.land,
      onZoneChange: (listener) => {
        zoneListeners.add(listener);
        if (zone) listener(zone);
        return () => {
          zoneListeners.delete(listener);
        };
      },
      setLessMotion: (on) => {
        lessMotion = on;
      },
      setScene: (next) => {
        applyScene(next);
      },
      plotAtClient: (clientX, clientY) => hit(groundAtClient(clientX, clientY)),
      buildingOnScreen: (building) => {
        const span = plotSpan(targets.at(horizonAt(target.height)), building, drawn);
        const site = layout.tierSprites.find((t) => t.building === building);
        if (!span || !site) return null;
        const p = groundToClient(
          { x: site.x + 0.5, y: Math.round((span.top + span.bottom) / 2) + 0.5 },
          lastCam,
          canvas.getBoundingClientRect(),
          dprNow(),
        );
        return document.elementFromPoint(p.x, p.y) === canvas ? p : null;
      },
      reveal: (building, sheetTop, centre = false) => {
        const view = cameraView();
        const lv = view.levels[motion.level];
        // A quest's target off screen or at its edge (M3-15): glide x to centre its plot first («менше руху»: a jump).
        const site = centre ? layout.tierSprites.find((t) => t.building === building) : undefined;
        const margin = PLOT_TAP.revealEdgePx;
        if (site && (site.x < motion.x + margin || site.x > motion.x + lv.viewW - margin))
          motion = glideTo(motion, site.x - lv.viewW / 2, performance.now(), view);
        // Nothing of it drawn (a stale tap) or no vertical room (the normal level): nothing to move.
        const span = plotSpan(targets.at(horizonAt(target.height)), building, drawn);
        if (!span || lv.maxY === 0) return;
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
        const y = revealY({
          camY: motion.y,
          maxY: lv.maxY,
          scale: lv.scale,
          sheetTop: (sheetTop - rect.top) * dpr,
          ...span,
          margin: PLOT_TAP.revealMarginPx,
        });
        motion = setY(motion, y, view);
      },
      show: (building, sheetTop) => {
        const site = layout.tierSprites.find((t) => t.building === building);
        if (!site) return null;
        const view = cameraView();
        const lv = view.levels[motion.level];
        motion = glideTo(motion, site.x - lv.viewW / 2, performance.now(), view);
        const horizon = horizonAt(target.height);
        // Not built yet: its bare plot's ground row.
        const ground = horizon + site.ground;
        const span = plotSpan(targets.at(horizon), building, drawn) ?? { top: ground, bottom: ground };
        const edge = (sheetTop - canvas.getBoundingClientRect().top) * dprNow();
        const margin = PLOT_TAP.revealMarginPx;
        const y = revealY({ camY: motion.y, maxY: lv.maxY, scale: lv.scale, sheetTop: edge, ...span, margin });
        motion = setY(motion, y, view);
        return span.bottom + margin <= motion.y + edge / lv.scale;
      },
      mark: (building) => {
        marked = building;
      },
      onTap: (listener) => {
        tapListeners.add(listener);
        return () => {
          tapListeners.delete(listener);
        };
      },
      guests: {
        now: guests.now,
        onChange: (listener) => {
          guestChange.add(listener);
          return () => {
            guestChange.delete(listener);
          };
        },
        onTap: (listener) => {
          guestTap.add(listener);
          return () => {
            guestTap.delete(listener);
          };
        },
        at: (guest) => {
          const p = guests.middle(guest);
          return p && groundToClient(p, lastCam, canvas.getBoundingClientRect(), dprNow());
        },
      },
      spawnCoin: (x, y) => {
        coins.spawn(x, y, performance.now() / 1000);
      },
      construct: (building) => {
        build.construct(building, performance.now());
      },
      celebrate: (building) => {
        build.celebrate(building, performance.now());
      },
      bump: (building) => {
        build.bump(building, performance.now());
      },
      shake: () => {
        if (!lessMotion) shakeFrom = performance.now();
      },
      destroy: disposeAll,
    };
  } catch (error) {
    disposeAll();
    throw error;
  }
}

function measure(host: HTMLElement, zoom: ZoomLevel = 0): Viewport {
  return computeViewport(host.clientWidth, host.clientHeight, window.devicePixelRatio, zoom);
}
