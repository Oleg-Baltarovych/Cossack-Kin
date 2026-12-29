import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD, type Plot } from '../../../src/content/villages/khortytsia.layout.ts';
import { Big } from '../../../src/core/big.ts';
import { plotVariant, plotVariants, visualTiers } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { dealAt, weatherAt, weatherChanges } from '../../../src/core/systems/meta-time.ts';
import { windAt } from '../../../src/core/systems/village-mechanics/wind.ts';
import type { WorldTap } from '../../../src/render/App.ts';
import { WIND_STRENGTH } from '../../../src/render/atmosphere/config.ts';
import { connectWorld, netLooks, sceneOf, type GameView } from '../../../src/render/bridge.ts';
import { netsView } from '../../../src/core/kray-selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { AGENT_BUDGET } from '../../../src/content/agents.ts';
import { SHAKE } from '../../../src/content/juice.ts';
import { agentPoses, createAgents, stepInPlace, type AgentContext } from '../../../src/render/agents/sim.ts';
import { plotShown, type SceneState } from '../../../src/render/scene.ts';
import {
  FROZEN_NOW,
  noVariants,
  parseGameDebug,
  presetState,
  showcaseTiers,
  tiersIgnoringUnlocks,
} from '../../../src/ui/debug/gameDebug.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { readFileSync } from 'node:fs';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { withOwnLevels } from '../core/land1.ts';
import { viewGame } from '../../../src/ui/landViewGame.ts';
import { applyRaids } from '../../../src/core/systems/raids-actions.ts';

const T0 = 1_763_400_000_000;

function fakeWorld() {
  const scenes: SceneState[] = [];
  const coins: [number, number][] = [];
  const built: string[] = [];
  const celebrated: string[] = [];
  const bumped: string[] = [];
  const shakes = { n: 0 };
  let tap: ((t: WorldTap) => void) | null = null;
  return {
    scenes,
    coins,
    built,
    celebrated,
    bumped,
    shakes,
    tapAt: (x: number, y: number, building: WorldTap['building'] = null) =>
      tap?.({ clientX: 0, clientY: 0, x, y, building }),
    world: {
      land: 'khortytsia' as const,
      setScene: (s: SceneState) => scenes.push(s),
      onTap: (l: (t: WorldTap) => void) => {
        tap = l;
        return () => {
          tap = null;
        };
      },
      spawnCoin: (x: number, y: number) => coins.push([x, y]),
      construct: (b: string) => built.push(b),
      celebrate: (b: string) => celebrated.push(b),
      bump: (b: string) => bumped.push(b),
      shake: () => {
        shakes.n += 1;
      },
    },
  };
}

function rich(): GameState {
  const s = createInitialState({ seed: 4, now: T0 });
  return { ...s, currencies: { ...s.currencies, ducats: Big.from(1e9) } };
}

describe('plotShown (M1-19)', () => {
  const plot: Plot = { building: 'potter', from: 1, until: 3 };
  it('no game attached shows everything; an empty plot hides; [from, until) picks the tier sprite', () => {
    expect(plotShown(plot, null, null)).toBe(true);
    expect(plotShown(undefined, visualTiers(rich()), null)).toBe(true);
    const at = (potter: number): boolean => {
      const s = rich();
      return plotShown(plot, visualTiers({ ...s, village: withOwnLevels(s.village, { potter }) }), null);
    };
    expect([at(0), at(1), at(24), at(25)]).toEqual([false, true, true, false]);
  });

  it('every plot in the layouts names a building that exists in the tiers', () => {
    const tiers = visualTiers(rich());
    for (const layout of [KHORTYTSIA_WORLD]) {
      for (const item of [...layout.props, ...layout.decals]) {
        if (item.plot) expect(tiers[item.plot.building], item.sprite).toBeTypeOf('number');
      }
    }
  });
});

describe('the weather on the scene (M6-13)', () => {
  it('is the core’s from the first scene, changes with it, and is one scene for a whole stretch', () => {
    const seed = 4;
    const [, start = 0, end = 0] = weatherChanges(seed, T0, T0 + 86_400_000);
    // From a minute before a change: the ticks run up to it and across it.
    const s = { ...rich(), seed };
    const store = createStore({ ...s, time: { ...s.time, lastSeen: start - 60_000 } });
    const f = fakeWorld();
    const off = connectWorld(f.world, store);
    const shown = (): SceneState['weather'] => f.scenes.at(-1)?.weather;
    expect(shown()?.weather).toBe(weatherAt(seed, start - 60_000));
    expect(f.scenes.at(-1)?.gameMs?.()).toBe(store.getState().time.lastSeen);
    store.tick(start - 1);
    expect(shown()?.weather).toBe(weatherAt(seed, start - 1));
    store.tick(start + 1000);
    const after = shown();
    expect(after).toMatchObject({
      weather: weatherAt(seed, start),
      before: weatherAt(seed, start - 1),
      since: start,
      windless: false,
    });
    expect(after?.weather).not.toBe(after?.before);
    // Later in the same stretch an event that changes nothing on screen (level 2 of a tier) makes no new scene.
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, start + 2000);
    const scenes = f.scenes.length;
    const heard: GameEvent['type'][] = [];
    store.onEvent((e) => heard.push(e.type));
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, Math.min(end - 1, start + 5000));
    expect(heard).toContain('BuildingUpgraded');
    expect(f.scenes).toHaveLength(scenes);
    expect(shown()).toEqual(after);
    off();
  });

  it('a new season comes at its local midnight, with no event to bring it', () => {
    // The first of December, in a game whose weather holds over it.
    const midnight = Date.UTC(2025, 11, 1);
    const seed = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => weatherChanges(n, midnight - 1000, midnight + 1000).length === 0);
    if (seed === undefined) throw new Error('every seed changes its weather at this midnight');
    const s = createInitialState({ seed, now: midnight - 1000 });
    const store = createStore({ ...s, settings: { ...s.settings, tzOffsetMin: 0 } });
    const f = fakeWorld();
    const off = connectWorld(f.world, store);
    store.tick(midnight - 1);
    const heard: GameEvent[] = [];
    store.onEvent((e) => heard.push(e));
    expect(f.scenes.map((x) => x.weather?.season)).toEqual(['autumn']);
    store.tick(midnight);
    store.tick(midnight + 1000);
    expect(heard).toEqual([]);
    expect(f.scenes.map((x) => x.weather?.season)).toEqual(['autumn', 'winter']);
    off();
  });

  // M6-15: the deal of the day turns at the player's midnight without an event.
  it('the deal of the day goes to the scene, and moves on with the date on a silent tick', () => {
    const s = presetState('tiers', 5, FROZEN_NOW);
    const store = createStore(s);
    const f = fakeWorld();
    const off = connectWorld(f.world, store);
    const tz = s.settings.tzOffsetMin;
    const deals = Array.from({ length: 6 }, (_, d) => dealAt(s.seed, FROZEN_NOW + d * 86_400_000, tz, 'khortytsia'));
    expect(f.scenes.at(-1)?.deal).toBe(deals[0]);
    const seen = deals.map((_, d) => {
      store.tick(FROZEN_NOW + d * 86_400_000);
      return f.scenes.at(-1)?.deal;
    });
    expect(seen).toEqual(deals);
    expect(new Set(deals).size).toBeGreaterThan(1);
    off();
  });

  it('the guests’ feed reads the game: its seed, time, caught slot and tapped visit', () => {
    const s = rich();
    const f = fakeWorld();
    connectWorld(f.world, createStore({ ...s, stork: { slot: 41 }, visitors: { slot: 12 } }));
    const feed = f.scenes.at(-1)?.guests;
    expect([feed?.seed, feed?.gameMs(), feed?.caught(), feed?.tapped()]).toEqual([s.seed, T0, 41, 12]);
  });

  it('another game (an import, a reset): the guests and the visits get a feed of their own', () => {
    const f = fakeWorld();
    const store = createStore(rich());
    connectWorld(f.world, store);
    const before = f.scenes.at(-1);
    store.replace({ ...rich(), seed: 77, stork: { slot: 5 } });
    const after = f.scenes.at(-1);
    expect(after?.guests).not.toBe(before?.guests);
    expect(after?.visitors).not.toBe(before?.visitors);
    expect([after?.guests?.seed, after?.guests?.caught(), after?.visitors?.seed]).toEqual([77, 5, 77]);
    // The same game goes on under the same feed.
    store.dispatch({ type: 'tap' }, T0 + 1000);
    expect(f.scenes.at(-1)?.guests).toBe(after?.guests);
  });

  it('a land on view hears no events, but its sky is the game’s', () => {
    const r = decodeSave(readFileSync('tests/fixtures/saves/v6-land2.json', 'utf8').trim(), MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    const [turn = 0] = weatherChanges(r.state.seed, r.state.time.lastSeen, r.state.time.lastSeen + 86_400_000);
    const store = createStore(r.state);
    const view = viewGame(store, 'khortytsia');
    if (!view) throw new Error('land 1 is no land of this kin');
    const f = fakeWorld();
    const off = connectWorld(f.world, view);
    store.tick(turn);
    expect(f.scenes.at(-1)?.weather?.weather).toBe(weatherAt(r.state.seed, turn));
    expect(f.scenes).toHaveLength(2);
    // Nobody to tap there and no deal of the day (M6-15): it is only looked at.
    expect(f.scenes.map((s) => [s.guests, s.deal])).toEqual([
      [null, null],
      [null, null],
    ]);
    off();
  });
});

describe('connectWorld (M1-19)', () => {
  it('sets the scene at once, and again only when a tier or the wind changes', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    const off = connectWorld(f.world, store);
    expect(f.scenes).toHaveLength(1);
    expect(f.scenes[0]?.tiers?.potter).toBe(0);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 100);
    // The field has no plot sprite, but its tier changed 0 → I: a new scene.
    expect(f.scenes).toHaveLength(2);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 200);
    // Level 2 is still tier I: nothing to redraw.
    expect(f.scenes).toHaveLength(2);
    store.dispatch({ type: 'buyBuilding', id: 'potter', mode: 25 }, T0 + 300);
    expect(f.scenes.at(-1)?.tiers?.potter).toBe(3);
    off();
    store.dispatch({ type: 'buyBuilding', id: 'garden', mode: 1 }, T0 + 400);
    expect(f.scenes).toHaveLength(3);
  });

  it('M5-14: once the game is in another land the world stands still until the UI replaces it', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    const r = decodeSave(readFileSync('tests/fixtures/saves/v6-land2.json', 'utf8').trim(), MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    store.replace(r.state);
    store.dispatch({ type: 'buyBuilding', id: 'cattle', mode: 1 }, r.state.time.lastSeen + 1000);
    store.tick(r.state.time.lastSeen + 60_000);
    // Only the first scene (land 1's): no land-2 scene, no scaffold, no shake, no coin reaches land 1's world.
    expect(f.scenes).toHaveLength(1);
    expect(f.built).toEqual([]);
    expect(f.shakes.n).toBe(0);
    expect(f.coins).toEqual([]);
  });

  it('M5-14: a land-2 scene carries the water level and the open nets, each idle, set or ready', () => {
    const state = presetState('luh', 1, FROZEN_NOW);
    const nets = netsView(state);
    if (!nets) throw new Error('land 2 has nets');
    const scene = sceneOf(state);
    expect(scene.water).toBe(nets.water);
    // The preset sets net 0 long enough ago to be ready and net 1 twenty minutes ago (still out).
    expect(netLooks(state, nets.nets).slice(0, 2)).toEqual(['ready', 'set']);
    expect(scene.nets).toEqual(netLooks(state, nets.nets));
    expect(scene.nets).toHaveLength(nets.nets);
    // Land 1 has no water and no nets in its scene.
    expect(sceneOf(rich()).water).toBeUndefined();
    expect(sceneOf(rich()).nets).toBeUndefined();
  });

  it('a coin pops where the world was tapped — only when the core accepted the tap', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    f.tapAt(120, 300);
    store.dispatch({ type: 'tap' }, T0 + 100);
    expect(f.coins).toEqual([[120, 300]]);
    // 11 taps in one second: the 11th is refused (plan Q8) and pops nothing.
    for (let i = 0; i < 11; i += 1) {
      f.tapAt(10, 10);
      store.dispatch({ type: 'tap' }, T0 + 1000 + i);
    }
    expect(f.coins).toHaveLength(11);
  });

  it('a tap on a building (M2-13) pops no coin, even if a Tapped follows from elsewhere', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    f.tapAt(120, 300, 'windmill');
    store.dispatch({ type: 'tap' }, T0 + 100);
    expect(f.coins).toEqual([]);
    // The next ground tap pops its own coin where it was.
    f.tapAt(40, 280);
    store.dispatch({ type: 'tap' }, T0 + 200);
    expect(f.coins).toEqual([[40, 280]]);
  });

  it('the wind follows the game: storm bends, calm stills (render WIND_STRENGTH)', () => {
    const s = rich();
    expect(sceneOf(s).wind).toBe(WIND_STRENGTH[windAt(s.seed, s.time.lastSeen)]);
  });
});

describe('construction and tier juice (M2-12)', () => {
  it('the first level builds (scaffold → pop), a milestone celebrates; the level is in the state at once', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 100);
    expect(levelOf(store.getState().village, 'field')).toBe(1);
    expect(f.built).toEqual(['field']);
    expect(f.celebrated).toEqual([]);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 10 }, T0 + 200);
    expect(levelOf(store.getState().village, 'field')).toBe(11);
    expect(f.built).toEqual(['field']);
    expect(f.celebrated).toEqual(['field']);
    // 0 → 10 in one purchase: built and celebrated (the celebration waits for the reveal in render).
    store.dispatch({ type: 'buyBuilding', id: 'garden', mode: 10 }, T0 + 300);
    expect(f.built).toEqual(['field', 'garden']);
    expect(f.celebrated).toEqual(['field', 'garden']);
  });

  it('a Sich building goes up under scaffolding on its first level too (M2-12 tail), and only then', () => {
    const s = rich();
    const store = createStore({ ...s, currencies: { ...s.currencies, glory: Big.from(1e9) } });
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.dispatch({ type: 'buySich', id: 'kurins', mode: 1 }, T0 + 100);
    expect(store.getState().village.sichLevels.kurins).toBe(1);
    expect(f.built).toEqual(['kurins']);
    store.dispatch({ type: 'buySich', id: 'kurins', mode: 1 }, T0 + 200);
    expect(f.built).toEqual(['kurins']);
    // 0 → 10 at once (a milestone): built, then celebrated after the reveal (render waits).
    store.dispatch({ type: 'buySich', id: 'walls', mode: 10 }, T0 + 300);
    expect(f.built).toEqual(['kurins', 'walls']);
    expect(f.celebrated).toEqual(['walls']);
  });
});

describe('ordinary upgrade juice (M2-29 D, SPEC §6.5)', () => {
  it('a level past the first squashes the building; the first level builds instead', () => {
    const s = rich();
    const store = createStore({ ...s, currencies: { ...s.currencies, glory: Big.from(1e9) } });
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 100);
    expect(f.bumped).toEqual([]);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 200);
    store.dispatch({ type: 'buySich', id: 'kurins', mode: 1 }, T0 + 300);
    store.dispatch({ type: 'buySich', id: 'kurins', mode: 10 }, T0 + 400);
    expect(f.bumped).toEqual(['field', 'kurins']);
  });

  it('never on load, a tick, offline time or a refused purchase', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 100);
    const leveled = rich();
    store.replace({ ...leveled, village: withOwnLevels(leveled.village, { field: 40 }) });
    store.tick(T0 + 3_600_000);
    store.dispatch({ type: 'buySich', id: 'kurins', mode: 1 }, T0 + 3_600_100);
    expect(f.bumped).toEqual([]);
  });
});

describe('ordinary upgrade juice: exactly which events bump (M2-29 D, code review)', () => {
  it('only BuildingUpgraded / SichUpgraded from ≥ 1: never from 0, TierReached or ActionRejected', () => {
    const state = rich();
    const listeners: ((e: GameEvent) => void)[] = [];
    const game: GameView = {
      getState: () => state,
      onEvent: (l) => {
        listeners.push(l);
        return () => undefined;
      },
      onEvents: () => () => undefined,
      subscribe: () => () => undefined,
    };
    const f = fakeWorld();
    connectWorld(f.world, game);
    const events: readonly GameEvent[] = [
      { type: 'BuildingUpgraded', id: 'field', from: 0, to: 1 },
      { type: 'SichUpgraded', id: 'kurins', from: 0, to: 1 },
      { type: 'TierReached', zone: 'farm', id: 'field', tier: 2 },
      { type: 'ActionRejected', action: 'buyBuilding', reason: 'ducats' },
      { type: 'BuildingUpgraded', id: 'apiary', from: 1, to: 2 },
      { type: 'SichUpgraded', id: 'kurins', from: 3, to: 13 },
    ];
    for (const e of events) for (const l of listeners) l(e);
    expect(f.bumped).toEqual(['apiary', 'kurins']);
    expect(f.built).toEqual(['field', 'kurins']);
    expect(f.celebrated).toEqual(['field']);
  });
});

describe('camera shake (M2-26)', () => {
  it('only the big events of SHAKE shake the camera: a new tier does, a plain level, a tap or a tick does not', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 100);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 200);
    store.dispatch({ type: 'tap' }, T0 + 300);
    store.tick(T0 + 400);
    expect(SHAKE.events).toEqual(['TierReached', 'RelicFound']);
    expect(f.shakes.n).toBe(0);
    // Field 2 → 11 crosses the tier-II level: one shake for the one new tier.
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 10 }, T0 + 500);
    expect(f.celebrated).toEqual(['field']);
    expect(f.shakes.n).toBe(1);
  });
  it('a raid claim shakes only when it finds a relic (M3-12); a plain claim does not', () => {
    const raid = (relic: 'pernach' | null) => ({
      kind: 'returned' as const,
      raid: {
        region: 'porohy' as const,
        tier: 'h4' as const,
        startedAt: T0 - 4 * 3600_000,
        returnAt: T0,
        success: true,
        rumor: false,
        hurries: 0 as const,
        loot: { ducats: Big.from(10), glory: Big.from(1), pysanky: 0, relic },
      },
    });
    const s = rich();
    const store = createStore({ ...s, raids: { ...s.raids, slots: [raid(null), raid('pernach'), { kind: 'idle' }] } });
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.run((st, at) => applyRaids(st, { type: 'claimRaid', slot: 0 }, at), T0 + 100);
    expect(f.shakes.n).toBe(0);
    store.run((st, at) => applyRaids(st, { type: 'claimRaid', slot: 1 }, at), T0 + 200);
    expect(f.shakes.n).toBe(1);
  });
  it('never on load, offline catch-up or the return: only a player action reaches a tier (no shake behind the window)', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.replace(rich());
    store.resume(T0 + 3 * 3600_000);
    expect(store.getState().returnReport).not.toBeNull();
    store.dispatch({ type: 'claimReturn' }, T0 + 3 * 3600_000);
    store.tick(T0 + 3 * 3600_000 + 100);
    expect(f.shakes.n).toBe(0);
  });
});

describe('plot variants in the scene (M2-10)', () => {
  const kennel: Plot = { building: 'potter', from: 1, variant: 1 };
  it('a variant add-on stands only with its plot variant, and never without a game (the M-ART frames)', () => {
    const tiers = visualTiers({
      ...rich(),
      village: withOwnLevels(rich().village, { potter: 1 }),
    });
    const variants = (potter: number) => ({ ...plotVariants(rich()), potter });
    expect(plotShown(kennel, tiers, variants(1))).toBe(true);
    expect(plotShown(kennel, tiers, variants(0))).toBe(false);
    expect(plotShown(kennel, tiers, null)).toBe(false);
    expect(plotShown(kennel, null, null)).toBe(false);
    // The variant still needs its building to stand.
    expect(plotShown(kennel, visualTiers(rich()), variants(1))).toBe(false);
  });

  it('the scene takes the variants from the game seed; showcase pins none', () => {
    for (const seed of [1, 2, 3]) {
      const s = createInitialState({ seed, now: T0 });
      expect(sceneOf(s).variants?.potter).toBe(plotVariant(seed, 'potter'));
    }
    expect(sceneOf(presetState('showcase', 1, FROZEN_NOW), showcaseTiers, noVariants).variants).toBeNull();
  });
});

describe('debug presets (M1-19)', () => {
  it('?freeze puts seed 1 in a breeze: the wind the M-ART frames were judged with', () => {
    expect(windAt(1, FROZEN_NOW)).toBe('breeze');
  });

  it('showcase builds every plot to the M-ART tier; fresh leaves them empty', () => {
    const show = visualTiers(presetState('showcase', 1, FROZEN_NOW));
    expect(show).toMatchObject({ potter: 3, windmill: 3, walls: 2, kurins: 2, maidan: 2, special: 2, church: 2 });
    expect(visualTiers(presetState('fresh', 1, FROZEN_NOW))).toMatchObject({ potter: 0, windmill: 0, walls: 0 });
  });

  it('showcase draws the windmill at tier I (its M-ART sprite) while the game has it at III', () => {
    const state = presetState('showcase', 1, FROZEN_NOW);
    expect(showcaseTiers(state)).toEqual({ ...visualTiers(state), windmill: 1 });
    expect(visualTiers(state).windmill).toBe(3);
  });

  it('?state=tiers&tier=N shows every building at visual tier N (the Sich capped at IV, the cannonry hidden)', () => {
    const farm = ['field', 'garden', 'apiary', 'windmill', 'potter', 'smithy', 'tavern', 'fair'];
    const sich = ['kurins', 'maidan', 'walls', 'treasury', 'church', 'special'];
    for (const n of [0, 1, 2, 3, 4, 5, 6]) {
      const state = presetState('tiers', 1, FROZEN_NOW, n);
      const t: Record<string, number> = sceneOf(state, tiersIgnoringUnlocks).tiers ?? {};
      for (const id of farm) expect(t[id], `${id} @${String(n)}`).toBe(n);
      for (const id of sich) expect(t[id], `${id} @${String(n)}`).toBe(Math.min(n, 4));
      expect(t['cannonry']).toBe(0);
      // The game itself keeps the church locked until every farm building is at 25 (tier III); only the scene shows it.
      expect(visualTiers(state).church).toBe(n >= 3 ? Math.min(n, 4) : 0);
    }
  });

  it('parses ?state=tiers&tier=N from an allowlist; anything else is the top tier', () => {
    const tierOf = (q: string): number => parseGameDebug(q, 'test').tier;
    expect(parseGameDebug('?state=tiers&tier=0', 'test')).toMatchObject({ preset: 'tiers', tier: 0 });
    expect(tierOf('?state=tiers&tier=4')).toBe(4);
    for (const bad of ['', '&tier=7', '&tier=-1', '&tier=1.0', '&tier=%201', '&tier=x']) {
      expect(tierOf(`?state=tiers${bad}`), bad).toBe(6);
    }
    expect(parseGameDebug('?state=tiers&tier=2', 'production')).toMatchObject({ preset: null });
  });
});

describe('connectWorld follows every change (M1-19 code review)', () => {
  it('the wind changes through store ticks: a new scene with the new strength', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    const s = store.getState();
    // Walk 10-minute slots until the wind level changes.
    let t = s.time.lastSeen;
    const start = windAt(s.seed, t);
    while (windAt(s.seed, t) === start) t += 600_000;
    for (let now = s.time.lastSeen + 1000; now <= t + 1000; now += 1000) store.tick(now);
    expect(f.scenes.at(-1)?.wind).toBe(WIND_STRENGTH[windAt(s.seed, t)]);
    expect(f.scenes.at(-1)?.wind).not.toBe(f.scenes[0]?.wind);
  });

  it('a loaded save (StateReplaced) and a long absence (OfflineApplied) both refresh the plots', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    const built = rich();
    store.replace({ ...built, village: withOwnLevels(built.village, { potter: 30 }) });
    expect(f.scenes.at(-1)?.tiers?.potter).toBe(3);
    const count = f.scenes.length;
    store.tick(store.getState().time.lastSeen + 3 * 3600_000);
    // Nothing that shows changed unless the wind did: a scene only when it differs.
    expect(f.scenes.length - count).toBeLessThanOrEqual(1);
  });

  it('events that change nothing on screen make no new scene (claiming a return)', () => {
    const store = createStore(rich());
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.dispatch({ type: 'claimReturn' }, T0 + 10);
    store.dispatch({ type: 'hire', n: 1 }, T0 + 20);
    expect(f.scenes).toHaveLength(1);
  });
});

describe('the army walks into the scene (M2-19)', () => {
  it('CossackHired → a scene with one more Cossack, who walks out of the kurin door', () => {
    const base = rich();
    const store = createStore({
      ...base,
      village: { ...base.village, sichLevels: { ...base.village.sichLevels, kurins: 5, maidan: 1 } },
      army: { infantry: 2 },
    });
    const f = fakeWorld();
    const hired: number[] = [];
    store.onEvent((e) => {
      if (e.type === 'CossackHired') hired.push(e.total);
    });
    connectWorld(f.world, store);
    const before = f.scenes.at(-1);
    expect(before?.cossacks).toBe(2);
    const ctx = (scene: SceneState | undefined): AgentContext => ({
      minutes: 12 * 60,
      tiers: scene?.tiers ?? null,
      ...(scene?.cossacks === undefined ? {} : { cossacks: scene.cossacks }),
      ...(scene?.cartPeriodS === undefined ? {} : { cartPeriodS: scene.cartPeriodS }),
    });
    const pool = createAgents(KHORTYTSIA_WORLD.paths, KHORTYTSIA_WORLD.agents, AGENT_BUDGET, 1, ctx(before));
    const ids = (): number[] => agentPoses(pool).map((p) => p.id);
    const seen = new Set(ids());

    store.dispatch({ type: 'hire', n: 1 }, T0 + 100);
    expect(hired).toEqual([3]);
    const after = f.scenes.at(-1);
    expect(after?.cossacks).toBe(3);
    stepInPlace(pool, 1, ctx(after));
    const fresh = agentPoses(pool).filter((p) => !seen.has(p.id));
    expect(fresh).toHaveLength(1);
    const kurin = KHORTYTSIA_WORLD.paths.nodes.find((n) => n.id === 'sich.kurin');
    expect(fresh[0]?.anim).toBe('walk');
    expect(Math.abs((fresh[0]?.x ?? 0) - (kurin?.x ?? -99))).toBeLessThanOrEqual(1);
    expect(Math.abs((fresh[0]?.ground ?? 0) - (kurin?.ground ?? -99))).toBeLessThanOrEqual(1);
  });
});

describe('raid squads in the scene (M3-14)', () => {
  const RETURN_AT = T0 + 10_000;
  const running = {
    kind: 'running' as const,
    raid: {
      region: 'porohy' as const,
      tier: 'm5' as const,
      startedAt: RETURN_AT - 5 * 60_000,
      returnAt: RETURN_AT,
      success: true,
      rumor: false,
      hurries: 0 as const,
      loot: { ducats: Big.from(10), glory: Big.from(1), pysanky: 0, relic: null },
    },
  };
  const army = (): GameState => ({ ...rich(), army: { infantry: 20 } });
  const raids = (f: ReturnType<typeof fakeWorld>) => f.scenes.at(-1)?.raids;

  it('connects with the slots as they are, none of them live (a load: no parade)', () => {
    const s = army();
    const store = createStore({ ...s, raids: { ...s.raids, slots: [running, { kind: 'idle' }, { kind: 'idle' }] } });
    const f = fakeWorld();
    connectWorld(f.world, store);
    expect(raids(f)).toEqual([
      { state: 'away', live: false },
      { state: 'idle', live: false },
    ]);
  });

  it('a start, a return seen while playing and a claim are live; the scene changes only for the raids', () => {
    const store = createStore(army());
    const f = fakeWorld();
    connectWorld(f.world, store);
    const scenes = f.scenes.length;
    store.run((st, at) => applyRaids(st, { type: 'startRaid', slot: 1, tier: 'm5' }, at), T0 + 100);
    expect(f.scenes).toHaveLength(scenes + 1);
    expect(raids(f)).toEqual([
      { state: 'idle', live: false },
      { state: 'away', live: true },
    ]);
    const back = store.getState().raids.slots[1];
    const at = back?.kind === 'running' ? back.raid.returnAt : 0;
    for (let t = T0 + 1000; t <= at + 1000; t += 1000) store.tick(t);
    expect(raids(f)?.[1]).toEqual({ state: 'back', live: true });
    store.run((st, at) => applyRaids(st, { type: 'claimRaid', slot: 1 }, at), at + 2000);
    expect(raids(f)?.[1]).toEqual({ state: 'idle', live: true });
  });

  it('a return that came during an absence (OfflineApplied) or with a loaded save is not live (Q14, R2)', () => {
    const s = army();
    const away = {
      ...s,
      raids: { ...s.raids, slots: [running, { kind: 'idle' as const }, { kind: 'idle' as const }] },
    };
    const store = createStore(away);
    const f = fakeWorld();
    connectWorld(f.world, store);
    store.resume(RETURN_AT + 3 * 3600_000);
    expect(store.getState().returnReport).not.toBeNull();
    expect(raids(f)?.[0]).toEqual({ state: 'back', live: false });
    store.replace(away);
    expect(raids(f)?.[0]).toEqual({ state: 'away', live: false });
    expect(f.shakes.n).toBe(0);
  });
});

describe('M8-14: the fair day and the cosmetics worn reach the scene', () => {
  /** A game the test drives by hand: a state and the events that say it changed, as the store delivers them. */
  function fakeGame(initial: GameState) {
    let state = initial;
    const one: ((e: GameEvent) => void)[] = [];
    const batch: ((events: readonly GameEvent[], byPlayer: boolean) => void)[] = [];
    const game: GameView = {
      getState: () => state,
      onEvent: (l) => {
        one.push(l);
        return () => undefined;
      },
      onEvents: (l) => {
        batch.push(l);
        return () => undefined;
      },
      subscribe: () => () => undefined,
    };
    const change = (next: GameState, events: readonly GameEvent[]): void => {
      state = next;
      for (const e of events) for (const l of one) l(e);
      for (const l of batch) l(events, false);
    };
    return { game, change, state: () => state };
  }
  const at = (s: GameState, now: number): GameState => ({ ...s, time: { ...s.time, lastSeen: now } });
  const last = (f: ReturnType<typeof fakeWorld>): SceneState | undefined => f.scenes[f.scenes.length - 1];

  it('FairStarted shows the fair, FairEnded at fairUntil takes it away — no other event needed', () => {
    const g = fakeGame(rich());
    const f = fakeWorld();
    connectWorld(f.world, g.game);
    expect(last(f)?.fair).toBe(false);
    const s0 = g.state();
    const until = s0.time.lastSeen + 60_000;
    g.change({ ...s0, boosts: { ...s0.boosts, fairUntil: until } }, [{ type: 'FairStarted', until }]);
    expect(last(f)?.fair).toBe(true);
    const shown = f.scenes.length;
    // The app stays open: the clock passes `fairUntil`, the core's tick says only FairEnded.
    g.change(at(g.state(), until), [{ type: 'FairEnded', at: until }]);
    expect(last(f)?.fair).toBe(false);
    expect(f.scenes).toHaveLength(shown + 1);
  });

  it('CosmeticChanged puts a cosmetic on and takes it off; the same set in another order is no new scene', () => {
    const g = fakeGame(rich());
    const f = fakeWorld();
    connectWorld(f.world, g.game);
    expect(last(f)?.worn).toEqual([]);
    const shop = (equipped: GameState['shop']['equipped']): GameState => ({
      ...g.state(),
      shop: { ...g.state().shop, equipped },
    });
    g.change(shop({ banner: 'starter.banner' }), [{ type: 'CosmeticChanged', slot: 'banner', id: 'starter.banner' }]);
    expect(last(f)?.worn).toEqual(['starter.banner']);
    g.change(shop({ banner: 'starter.banner', house: 'starter.rushnyk' }), [
      { type: 'CosmeticChanged', slot: 'house', id: 'starter.rushnyk' },
    ]);
    expect(last(f)?.worn).toEqual(['starter.banner', 'starter.rushnyk']);
    const shown = f.scenes.length;
    // Any later event (here a stale FairEnded): nothing shows differently, so no new scene.
    g.change(shop({ house: 'starter.rushnyk', banner: 'starter.banner' }), [
      { type: 'FairEnded', at: g.state().time.lastSeen },
    ]);
    expect(f.scenes).toHaveLength(shown);
    g.change(shop({ house: 'starter.rushnyk' }), [{ type: 'CosmeticChanged', slot: 'banner', id: null }]);
    expect(last(f)?.worn).toEqual(['starter.rushnyk']);
  });
});
