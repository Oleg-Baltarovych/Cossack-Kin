// The render bridge (SPEC §9.2, rules/render.md; plan M1-19): the only place render meets the game. It reads the
// state through core selectors and reacts to store events — never dispatches, never writes state (render must not
// import core/actions.ts; ESLint `imports[render-actions]`). On connect and on every event it recomputes the plots' tiers,
// their cosmetic variants (M2-10, from the seed), the Cossacks the army has (M2-19: `CossackHired` → one more walks out
// of the kurin), the food carts' period (M2-20: from the kharch), the visitors' seed and clock (M2-21) and the wind (a new scene only if something shows differently); on `Tapped` it pops a coin where the player tapped.
// M2-12: `BuildingUpgraded` / `SichUpgraded` 0 → 1 builds the plot on screen (scaffold → pop → confetti), `TierReached` celebrates it
// (flash, rising standard) — the level is already in the state; the animation never holds the economy back.
// M2-29 D: a level past the first (`from` ≥ 1) squashes the building as the coins from the counter land (`world.bump`).
// M2-29 D: the household's size (`populationView.villagers`) goes into the scene with the army's.
// M2-26: the big events in content SHAKE shake the camera (`world.shake`; none under «менше руху»).
// M3-14: the raid slots (`raidSceneView`) go into the scene once per change with all its events (`onEvents`): a slot
// that changed is `live` (its squad marches) unless the state was replaced (a load, a reset) or — for a return — the
// change came with an absence (`OfflineApplied`: the squad is simply home, its chest on the maidan, Q14).
// M4-15: the heroes (`heroesSceneView`) the same way — one who came is `live` (walks out of his door) only when his
// `HeroJoined` came in the batch with no absence and no replaced state; else he is simply at his place.
// M8-14: the fair day (`FairStarted`/`FairEnded`, read as `boosts.fairUntil` against the state's clock) and the
// cosmetics worn (`CosmeticChanged`, `shop.equipped`) go into the scene on any event, like the tiers. `RaidHurried`
// needs nothing of its own: the squad stays away until `advance` returns the raid at its new `returnAt`.
// M6-13: the core's weather and season (`weatherView`) go into the scene on any event too (`WeatherChanged`, a load, an
// absence); how the world gets from one look to the next is the render's own (atmosphere/weather.ts).
import { HERO_IDS } from '../content/heroes.ts';
import { SHAKE } from '../content/juice.ts';
import { heroesSceneView } from '../core/culture-selectors.ts';
import type { GameEvent } from '../core/events.ts';
import { raidSceneView } from '../core/raid-selectors.ts';
import { dealBuildingAt } from '../core/modifiers.ts';
import { plotVariants, populationView, visualTiers, type PlotVariants, type VisualTiers } from '../core/selectors.ts';
import type { GameState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import { weatherAt } from '../core/systems/meta-time.ts';
import { seasonAt } from '../core/systems/season.ts';
import { windLevelOf } from '../core/systems/village-mechanics/wind.ts';
import { netSlotView, netsView } from '../core/kray-selectors.ts';
import { NETS } from '../content/villages/velykyi-luh.ts';
import { fairRunning, weatherView, wornCosmetics } from '../core/scene-selectors.ts';
import type { HeroesScene, HeroScene, SquadScene } from './agents/sim.ts';
import type { WorldApp, WorldTap } from './App.ts';
import { WIND_STRENGTH } from './atmosphere/config.ts';
import type { WeatherScene } from './atmosphere/weather.ts';
import type { GuestFeed, NetLook, SceneState, VisitorFeed } from './scene.ts';

/** The big events that shake the camera (content SHAKE, M2-26); typed here so a renamed event fails to compile. */
const SHAKING: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>(SHAKE.events);

/**
 * What render may read from the game: the state and the event stream, nothing that changes either; `view` = a land of
 * the kin only looked at (M5-19 `viewGame`; M5-21 Б3: its world frames the night lower).
 */
export type GameView = Pick<GameStore, 'getState' | 'onEvent' | 'onEvents' | 'subscribe'> & { readonly view?: true };

/** Visual tiers of a state: core `visualTiers`, or a dev/test override (`?state=tiers` shows locked buildings). */
export type TiersOf = (state: GameState) => VisualTiers;

/** Plot variants of a state: core `plotVariants`, or a dev/test pin (`?state=showcase`: none, the M-ART frames). */
export type VariantsOf = (state: GameState) => PlotVariants | null;

/** The seed the visitors' timetable runs on (M2-21): the game's, or a dev/test pin (`?state=showcase`: no visitors). */
export type VisitorsOf = (state: GameState) => number | null;
const gameSeed: VisitorsOf = (state) => state.seed;

export function sceneOf(
  state: GameState,
  tiersOf: TiersOf = visualTiers,
  variantsOf: VariantsOf = plotVariants,
  visitors: VisitorFeed | null = null,
  raids: readonly SquadScene[] = squadsOf(state, null, []),
  heroes: HeroesScene = heroesOf(state, null, []),
): SceneState {
  const people = populationView(state);
  const nets = netsView(state);
  const wind = windLevelOf(state);
  return {
    ...(nets ? { water: nets.water, nets: netLooks(state, nets.nets) } : {}),
    visitors,
    raids,
    heroes,
    tiers: tiersOf(state),
    variants: variantsOf(state),
    // A land without wind (land 2: its mechanic is water, not wind): the steady air of a breeze for sails and sway.
    wind: WIND_STRENGTH[wind ?? 'breeze'],
    weather: { ...weatherView(state), windless: wind === null },
    cossacks: people.cossacks,
    villagers: people.villagers,
    cartPeriodS: people.cartPeriodS,
    fair: fairRunning(state),
    worn: wornCosmetics(state),
    deal: dealBuildingAt(state, state.time.lastSeen),
  };
}

/** The open net slots' looks (M5-14): the first `open` slots, each idle, set or ready. */
export function netLooks(state: GameState, open: number): readonly NetLook[] {
  const out: NetLook[] = [];
  for (let slot = 0; slot < Math.min(open, NETS.maxNets); slot++) {
    const kind = netSlotView(state, slot).kind;
    if (kind !== 'closed') out.push(kind);
  }
  return out;
}

/**
 * The raid slots for the scene after a change with `events`: the same array when no slot changed; a slot that changed
 * is live unless the change came with a replaced state, or is a return that came with an absence. `prev` null = the
 * first look (nothing live).
 */
export function squadsOf(
  state: GameState,
  prev: readonly SquadScene[] | null,
  events: readonly GameEvent[],
): readonly SquadScene[] {
  const slots = raidSceneView(state).slots;
  if (prev && slots.length === prev.length && slots.every((x, i) => x === prev[i]?.state)) return prev;
  const replaced = events.some((e) => e.type === 'StateReplaced');
  const absent = events.some((e) => e.type === 'OfflineApplied');
  return slots.map((x, i) => {
    const was = prev?.[i];
    if (was?.state === x) return was;
    return { state: x, live: prev !== null && !replaced && !(x === 'back' && absent) };
  });
}

/**
 * The heroes for the scene after a change with `events`: the same object when nobody came or went; one who came is
 * live only when his `HeroJoined` is in `events` with neither an absence (`OfflineApplied`) nor a replaced state.
 * `prev` null = the first look (nobody live).
 */
export function heroesOf(state: GameState, prev: HeroesScene | null, events: readonly GameEvent[]): HeroesScene {
  const { present } = heroesSceneView(state);
  if (prev && HERO_IDS.every((id) => prev[id].present === present[id])) return prev;
  const quiet = !events.some((e) => e.type === 'StateReplaced' || e.type === 'OfflineApplied');
  const next: Partial<Record<(typeof HERO_IDS)[number], HeroScene>> = {};
  for (const id of HERO_IDS) {
    const was = prev?.[id];
    next[id] =
      was?.present === present[id]
        ? was
        : {
            present: present[id],
            live: prev !== null && present[id] && quiet && events.some((e) => e.type === 'HeroJoined' && e.id === id),
          };
  }
  // Every hero id was written above.
  return next as HeroesScene;
}

// Object.keys widens to string[]; the keys of a VisualTiers / PlotVariants are exactly its ids.
function sameRecord<T extends Readonly<Record<string, number>>>(a: T | null, b: T | null): boolean {
  if (a === null || b === null) return a === b;
  return Object.keys(a).every((k) => a[k] === b[k]);
}

const sameList = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]));

/** One stretch of weather: `since` names it (its draw and the weather before follow from the seed). */
const sameWeather = (a: WeatherScene | undefined, b: WeatherScene | undefined): boolean =>
  a?.since === b?.since && a?.weather === b?.weather && a?.season === b?.season && a?.draw === b?.draw;

/** Connects `world` to `game`; returns the disconnect function. Call it before UI tap handlers subscribe. */
export function connectWorld(
  world: Pick<WorldApp, 'land' | 'setScene' | 'onTap' | 'spawnCoin' | 'construct' | 'celebrate' | 'bump' | 'shake'>,
  game: GameView,
  tiersOf: TiersOf = visualTiers,
  variantsOf: VariantsOf = plotVariants,
  visitorsOf: VisitorsOf = gameSeed,
): () => void {
  // The visitors' timetable (M2-21): the seed is fixed for a game; time is read from the state each frame by render.
  const visitorFeed = (): VisitorFeed | null => {
    const seed = visitorsOf(game.getState());
    return seed === null ? null : { seed, gameMs: () => game.getState().time.lastSeen };
  };
  let visitors = visitorFeed();
  let raids = squadsOf(game.getState(), null, []);
  let heroes = heroesOf(game.getState(), null, []);
  const gameMs = (): number => game.getState().time.lastSeen;
  // The bird and the visitor one can tap (M6-15); a land on view is only looked at.
  const guestFeed = (): GuestFeed | null =>
    game.view
      ? null
      : {
          get seed() {
            return game.getState().seed;
          },
          gameMs,
          caught: () => game.getState().stork.slot,
          tapped: () => game.getState().visitors.slot,
        };
  let guests = guestFeed();
  const look = (): SceneState => {
    const s = sceneOf(game.getState(), tiersOf, variantsOf, visitors, raids, heroes);
    return { ...s, gameMs, guests, ...(game.view ? { deal: null } : {}) };
  };
  let scene = look();
  world.setScene(scene);
  // M5-14: once the game is in another land (`Resettled`, an import) this world only waits to be replaced by the UI —
  // it never shows the new land's tiers on its own plots.
  const moved = (): boolean => game.getState().village.id !== world.land;
  const refresh = (): void => {
    if (moved()) return;
    const next = look();
    // A new object only when something shows differently: the layers compare nothing, they just read it.
    if (
      next.wind === scene.wind &&
      next.cossacks === scene.cossacks &&
      next.villagers === scene.villagers &&
      next.cartPeriodS === scene.cartPeriodS &&
      next.raids === scene.raids &&
      next.heroes === scene.heroes &&
      next.water === scene.water &&
      next.fair === scene.fair &&
      next.deal === scene.deal &&
      next.guests === scene.guests &&
      sameWeather(next.weather, scene.weather) &&
      sameList(next.worn, scene.worn) &&
      sameList(next.nets, scene.nets) &&
      sameRecord(next.tiers, scene.tiers) &&
      sameRecord(next.variants, scene.variants)
    )
      return;
    scene = next;
    world.setScene(scene);
  };

  // The point of the last tap: the coin of the `Tapped` it causes pops there.
  let lastTap: WorldTap | null = null;
  const offTap = world.onTap((tap) => {
    // A tap on a building opens its row (SPEC §3.3) and earns nothing: no coin.
    lastTap = tap.building ? null : tap;
  });
  const offEvents = game.onEvent((e) => {
    if (moved()) return;
    if (SHAKING.has(e.type)) world.shake();
    switch (e.type) {
      case 'Tapped':
        if (lastTap) world.spawnCoin(lastTap.x, lastTap.y);
        lastTap = null;
        return;
      case 'ActionRejected':
        return;
      case 'BuildingUpgraded':
      case 'SichUpgraded':
        // Before the refresh: the new plot must not stand for a frame before its scaffold does.
        if (e.from === 0) world.construct(e.id);
        // An ordinary upgrade (M2-29 D): the squash as the coins land. Only actions emit it: never on load/offline.
        else world.bump(e.id);
        refresh();
        return;
      case 'TierReached':
        world.celebrate(e.id);
        refresh();
        return;
      default:
        // Every other event may change what stands (a new kind of event included): refresh() only makes a new scene
        // when something shows differently, and events are rare (a tick without a wind change emits none).
        refresh();
    }
  });
  // After every `onEvent` above: the change's events together say whether a raid slot changed or a hero came live.
  const offBatch = game.onEvents((events) => {
    if (moved()) return;
    const nextRaids = squadsOf(game.getState(), raids, events);
    const nextHeroes = heroesOf(game.getState(), heroes, events);
    // Another game (a new one, an import): its own visits, and the guests of the last one are forgotten (M6-15).
    const replaced = guests !== null && events.some((e) => e.type === 'StateReplaced');
    if (replaced) {
      visitors = visitorFeed();
      guests = guestFeed();
    }
    if (nextRaids === raids && nextHeroes === heroes && !replaced) return;
    raids = nextRaids;
    heroes = nextHeroes;
    refresh();
  });
  // The sky follows the clock, not only events: a season turns without one (a local midnight, a new time zone), and a
  // land on view hears none. The deal of the day turns with the date too (M6-15). A few hashes a change of the state.
  const offState = game.subscribe(() => {
    const state = game.getState();
    const { seed, time, settings } = state;
    const now = scene.weather;
    if (
      seasonAt(time.lastSeen, settings.tzOffsetMin) !== now?.season ||
      weatherAt(seed, time.lastSeen) !== now.weather ||
      (guests && dealBuildingAt(state, time.lastSeen) !== scene.deal)
    )
      refresh();
  });
  return () => {
    offTap();
    offEvents();
    offBatch();
    offState();
  };
}
