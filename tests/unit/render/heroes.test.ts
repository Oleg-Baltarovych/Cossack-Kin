// Heroes on the scene (M4-15, SPEC §3.5, plan Q10, ADR 013): the bridge reads core `heroesSceneView` and the change's
// events — a hero is live only when his `HeroJoined` came while the game ran (no absence, no replaced state); the agents
// put a hero who came in an absence (or with a loaded save) straight at his place, and walk a live one out of his door.
// The Кобзар plays by the tavern by day and by the Sich fire at night; the Характерник sits in the Sich. While the Кобзар
// is there the wandering кобзар takes up no new visit. Nobody is there before he has come; no game = no heroes.
import { describe, expect, it } from 'vitest';
import {
  AGENT_BUDGET,
  COSSACK_DAY,
  type HeroSpawn,
  type NodeBuilding,
  type VisitorSpawn,
} from '../../../src/content/agents.ts';
import { HERO_IDS, type HeroId } from '../../../src/content/heroes.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { STORY_BEAT_IDS, STORY_BEATS } from '../../../src/content/story.ts';
import { VISITOR_SCHEDULE } from '../../../src/content/visitors.ts';
import { KHORTYTSIA_BUILDING_IDS } from '../../../src/content/villages/khortytsia.ts';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import type { VisualTiers } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { createStore } from '../../../src/core/store.ts';
import { nodeOf } from '../../../src/render/agents/graph.ts';
import {
  agentCounts,
  agentPoses,
  createAgents,
  stepInPlace,
  TICK_HZ,
  type AgentContext,
  type AgentPose,
  type HeroesScene,
} from '../../../src/render/agents/sim.ts';
import { connectWorld, heroesOf } from '../../../src/render/bridge.ts';
import type { SceneState } from '../../../src/render/scene.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;
const { paths: GRAPH, agents: SPAWNS } = KHORTYTSIA_WORLD;
const HEROES = SPAWNS.filter((s): s is HeroSpawn => s.routine === 'hero');
const heroSpawn = (id: HeroId): HeroSpawn => {
  const s = HEROES.find((h) => h.hero === id);
  if (!s) throw new Error(`no ${id} on the scene`);
  return s;
};
const KOBZAR = heroSpawn('kobzar');
const KHARAKTERNYK = heroSpawn('kharakternyk');
const KOBZAR_VISITOR = ((): VisitorSpawn => {
  const s = SPAWNS.find((v): v is VisitorSpawn => v.routine === 'visitor' && v.visitor === 'kobzar');
  if (!s) throw new Error('no wandering кобзар on the scene');
  return s;
})();
const VISITOR_ID = SPAWNS.indexOf(KOBZAR_VISITOR);
const VISIT_S = VISITOR_SCHEDULE.visitors.kobzar.durationS;
const visit = (slot: number, elapsedS: number) => ({ visitor: 'kobzar' as const, slot, elapsedS, durationS: VISIT_S });
const NOON = 13 * 60;
const NIGHT = 23 * 60;

function allStanding(): VisualTiers {
  const out: Record<string, number> = {};
  for (const id of [...KHORTYTSIA_BUILDING_IDS, ...SICH_BUILDING_IDS] as NodeBuilding[]) out[id] = 4;
  // Every farm and Sich id was written above.
  return out as VisualTiers;
}

const scene = (present: readonly HeroId[], live: readonly HeroId[] = []): HeroesScene => {
  const out: Partial<Record<HeroId, { present: boolean; live: boolean }>> = {};
  for (const id of HERO_IDS) out[id] = { present: present.includes(id), live: live.includes(id) };
  // Every hero id was written above.
  return out as HeroesScene;
};

const ctxOf = (minutes: number, heroes: HeroesScene | undefined, extra: Partial<AgentContext> = {}): AgentContext => ({
  minutes,
  tiers: allStanding(),
  heroes,
  ...extra,
});

/** The pose of `spawn`'s agent (its id is its index among the land's spawns). */
const poseOf = (poses: readonly AgentPose[], spawn: HeroSpawn): AgentPose | undefined =>
  poses.find((p) => p.id === SPAWNS.indexOf(spawn));

/** World x of the place `dx` px beside `at`, and its row. */
const placeOf = (p: { at: string; dx: number }) => {
  const n = nodeOf(GRAPH, p.at);
  return { x: n.x + p.dx, ground: n.ground };
};

describe('heroes in the agents (M4-15)', () => {
  it('no game (no heroes in the context) and a hero who has not come: nobody', () => {
    for (const heroes of [undefined, scene([])]) {
      const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, heroes));
      expect(poseOf(agentPoses(pool), KOBZAR)).toBeUndefined();
      expect(poseOf(agentPoses(pool), KHARAKTERNYK)).toBeUndefined();
      expect(agentCounts(pool).hero).toBe(0);
    }
  });

  it('a hero who came is at his day place by day and his night place at night, in his pose', () => {
    for (const [minutes, key] of [
      [NOON, 'day'],
      [NIGHT, 'night'],
    ] as const) {
      const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(minutes, scene(['kobzar', 'kharakternyk'])));
      const poses = agentPoses(pool);
      for (const spawn of [KOBZAR, KHARAKTERNYK]) {
        const place = spawn[key];
        const pose = poseOf(poses, spawn);
        expect(pose, `${spawn.hero} ${key}`).toMatchObject({
          ...placeOf(place),
          facing: place.facing,
          anim: place.anim,
          sprite: spawn.sprite,
        });
      }
      expect(agentCounts(pool).hero).toBe(2);
    }
  });

  it('the Кобзар plays by the tavern by day and in the Sich at night; the Характерник is in the Sich', () => {
    const zoneOf = (x: number) => KHORTYTSIA_WORLD.zones.find((z) => x >= z.x0 && x < z.x1)?.id;
    expect(zoneOf(placeOf(KOBZAR.day).x)).toBe('suburb');
    expect(KOBZAR.day.at).toBe('suburb.tavern');
    expect(KOBZAR.day.anim).toBe('play');
    expect(zoneOf(placeOf(KOBZAR.night).x)).toBe('sich');
    expect(zoneOf(placeOf(KHARAKTERNYK.day).x)).toBe('sich');
    expect(zoneOf(placeOf(KHARAKTERNYK.night).x)).toBe('sich');
  });

  it('a hero who comes live walks out of his door and reaches his place; one who came in an absence is there at once', () => {
    const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene([])));
    const live = ctxOf(NOON, scene(['kharakternyk'], ['kharakternyk']));
    stepInPlace(pool, 1, live);
    const first = poseOf(agentPoses(pool), KHARAKTERNYK);
    const door = nodeOf(GRAPH, KHARAKTERNYK.home);
    expect(first?.anim).toBe('walk');
    expect(Math.abs((first?.x ?? 0) - door.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((first?.ground ?? 0) - door.ground)).toBeLessThanOrEqual(1);
    stepInPlace(pool, 60 * TICK_HZ, live);
    expect(poseOf(agentPoses(pool), KHARAKTERNYK)).toMatchObject({
      ...placeOf(KHARAKTERNYK.day),
      anim: KHARAKTERNYK.day.anim,
    });

    const offline = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene([])));
    stepInPlace(offline, 1, ctxOf(NOON, scene(['kharakternyk'])));
    expect(poseOf(agentPoses(offline), KHARAKTERNYK)).toMatchObject({
      ...placeOf(KHARAKTERNYK.day),
      anim: KHARAKTERNYK.day.anim,
    });
  });

  it('at the turn of the hour the Кобзар walks from the tavern to the Sich fire', () => {
    const heroes = scene(['kobzar']);
    const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, heroes));
    const dusk = ctxOf(COSSACK_DAY.until, heroes);
    stepInPlace(pool, 1, dusk);
    expect(poseOf(agentPoses(pool), KOBZAR)?.anim).toBe('walk');
    stepInPlace(pool, 120 * TICK_HZ, dusk);
    expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject({ ...placeOf(KOBZAR.night), anim: KOBZAR.night.anim });
  });

  it('at dawn the Кобзар walks from the Sich fire back to the tavern', () => {
    const heroes = scene(['kobzar']);
    const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NIGHT, heroes));
    expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject(placeOf(KOBZAR.night));
    const dawn = ctxOf(COSSACK_DAY.from, heroes);
    stepInPlace(pool, 1, dawn);
    expect(poseOf(agentPoses(pool), KOBZAR)?.anim).toBe('walk');
    stepInPlace(pool, 120 * TICK_HZ, dawn);
    expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject({ ...placeOf(KOBZAR.day), anim: KOBZAR.day.anim });
  });

  it("a hero mid-walk when the hour turns again goes on to the new hour's place", () => {
    const heroes = scene(['kobzar']);
    const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, heroes));
    stepInPlace(pool, 10 * TICK_HZ, ctxOf(COSSACK_DAY.until, heroes));
    const midway = poseOf(agentPoses(pool), KOBZAR);
    expect(midway?.anim).toBe('walk');
    expect(midway).not.toMatchObject(placeOf(KOBZAR.day));
    // The hour turns back to day before he reaches the fire: he ends at the tavern, not in the Sich.
    stepInPlace(pool, 120 * TICK_HZ, ctxOf(COSSACK_DAY.from, heroes));
    expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject({ ...placeOf(KOBZAR.day), anim: KOBZAR.day.anim });
  });

  it('a pool made while a hero is present puts him at his place even if his join was live (a stale `live` never replays)', () => {
    for (const minutes of [NOON, NIGHT]) {
      const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(minutes, scene(['kobzar'], ['kobzar'])));
      const place = minutes === NOON ? KOBZAR.day : KOBZAR.night;
      expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject({ ...placeOf(place), anim: place.anim });
      stepInPlace(pool, TICK_HZ, ctxOf(minutes, scene(['kobzar'], ['kobzar'])));
      expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject({ ...placeOf(place), anim: place.anim });
    }
  });

  it('the Кобзар who comes while the wandering кобзар still plays sits aside; with no visit he takes his own place', () => {
    if (KOBZAR.aside === undefined) throw new Error('content: the Кобзар has no aside place');
    const tavern = nodeOf(GRAPH, KOBZAR.day.at);
    const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene([]), { visit: visit(7, 200) }));
    stepInPlace(pool, 1, ctxOf(NOON, scene(['kobzar']), { visit: visit(7, 201) }));
    expect(poseOf(agentPoses(pool), KOBZAR)).toMatchObject({ x: tavern.x + KOBZAR.aside, ground: tavern.ground });
    const alone = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene([])));
    stepInPlace(alone, 1, ctxOf(NOON, scene(['kobzar'])));
    expect(poseOf(agentPoses(alone), KOBZAR)).toMatchObject(placeOf(KOBZAR.day));
  });

  it('a hero gone from the state (a reset) is gone from the scene', () => {
    const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene(['kobzar'])));
    stepInPlace(pool, 1, ctxOf(NOON, scene([])));
    expect(poseOf(agentPoses(pool), KOBZAR)).toBeUndefined();
  });

  it('while the Кобзар is there the wandering кобзар takes up no new visit; one under way runs to its end', () => {
    expect(KOBZAR_VISITOR.hero).toBe('kobzar');
    const visitorPose = (heroes: HeroesScene, slot: number, elapsedS: number) => {
      const pool = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, heroes, { visit: visit(slot, elapsedS) }));
      return agentPoses(pool).find((p) => p.id === VISITOR_ID);
    };
    expect(visitorPose(scene([]), 7, VISIT_S / 2)).toBeDefined();
    expect(visitorPose(scene(['kobzar']), 7, VISIT_S / 2)).toBeUndefined();

    // The same visit goes on exactly as it would without the hero: walking in, then playing at his spot.
    const withHero = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene([]), { visit: visit(7, 1) }));
    const without = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 1, ctxOf(NOON, scene([]), { visit: visit(7, 1) }));
    for (const e of [2, 60, VISIT_S / 2]) {
      stepInPlace(withHero, 1, ctxOf(NOON, scene(['kobzar'], ['kobzar']), { visit: visit(7, e) }));
      stepInPlace(without, 1, ctxOf(NOON, scene([]), { visit: visit(7, e) }));
      const a = agentPoses(withHero).find((p) => p.id === VISITOR_ID);
      expect(a, `${String(e)} s`).toBeDefined();
      expect(a).toEqual(agentPoses(without).find((p) => p.id === VISITOR_ID));
    }
    expect(agentPoses(withHero).find((p) => p.id === VISITOR_ID)?.anim).toBe('play');
    stepInPlace(withHero, 1, ctxOf(NOON, scene(['kobzar'], ['kobzar']), { visit: visit(8, 1) }));
    expect(agentPoses(withHero).find((p) => p.id === VISITOR_ID)).toBeUndefined();
  });

  it('appending the heroes and their fire place moves nobody else: same seed, same poses', () => {
    // The land before M4-15: no hero spawns, no `sich.fire.s` (a leaf off `sich.fire`).
    const old = {
      nodes: GRAPH.nodes.filter((n) => n.id !== 'sich.fire.s'),
      edges: GRAPH.edges.filter((e) => e[0] !== 'sich.fire.s' && e[1] !== 'sich.fire.s'),
    };
    const others = SPAWNS.filter((sp) => sp.routine !== 'hero');
    for (const heroes of [undefined, scene(['kobzar', 'kharakternyk'])])
      for (const minutes of [NOON, NIGHT]) {
        const ctx = ctxOf(minutes, heroes, { cossacks: AGENT_BUDGET.cossack });
        const now = createAgents(GRAPH, SPAWNS, AGENT_BUDGET, 3, ctx);
        const before = createAgents(old, others, AGENT_BUDGET, 3, ctx);
        for (let k = 0; k < 4; k++) {
          stepInPlace(now, 30 * TICK_HZ, ctx);
          stepInPlace(before, 30 * TICK_HZ, ctx);
          const ids = new Set(HEROES.map((h) => SPAWNS.indexOf(h)));
          expect(agentPoses(now).filter((p) => !ids.has(p.id))).toEqual(agentPoses(before));
        }
      }
  });
});

// ── the bridge ──────────────────────────────────────────────────────────────────────────────────────────────────────

const KOBZAR_BEAT = STORY_BEATS.find((b) => b.id === 'khortytsia.kobzar');
const TAVERN = KOBZAR_BEAT?.trigger.kind === 'building' ? KOBZAR_BEAT.trigger.level : 0;

/** A game one tavern check away from the Кобзар: every other beat seen (their heroes with them), the tavern at his level. */
function beforeKobzar(): GameState {
  const s = createInitialState({ seed: 4, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(1e9) },
    village: withOwnLevels(s.village, { tavern: TAVERN }),
    story: { seen: STORY_BEAT_IDS.filter((id) => id !== 'khortytsia.kobzar') },
    heroes: { otaman: 1, kharakternyk: 1 },
  };
}

function fakeWorld() {
  const scenes: SceneState[] = [];
  return {
    scenes,
    world: {
      land: 'khortytsia' as const,
      setScene: (s: SceneState) => scenes.push(s),
      onTap: () => () => undefined,
      spawnCoin: () => undefined,
      construct: () => undefined,
      celebrate: () => undefined,
      bump: () => undefined,
      shake: () => undefined,
    },
  };
}

describe('heroes through the bridge (M4-15)', () => {
  it('heroesOf: the same object while nobody changes; a join is live only with its HeroJoined and no absence', () => {
    const before = beforeKobzar();
    const first = heroesOf(before, null, []);
    expect(first).toEqual(scene(['otaman', 'kharakternyk']));
    expect(heroesOf(before, first, [])).toBe(first);
    const after = { ...before, heroes: { ...before.heroes, kobzar: 1 }, story: { seen: [...STORY_BEAT_IDS] } };
    const joined: GameEvent[] = [{ type: 'HeroJoined', id: 'kobzar' }];
    expect(heroesOf(after, first, joined).kobzar).toEqual({ present: true, live: true });
    const absence = applyOffline(before, T0 + 3600_000).events.filter((e) => e.type === 'OfflineApplied');
    expect(absence).toHaveLength(1);
    expect(heroesOf(after, first, [...joined, ...absence]).kobzar.live).toBe(false);
    expect(heroesOf(after, null, joined).kobzar.live).toBe(false);
    // The others keep their entries.
    expect(heroesOf(after, first, joined).kharakternyk).toBe(first.kharakternyk);
  });

  it('a join that comes with a replaced state (a load, a reset) is not live', () => {
    const before = beforeKobzar();
    const first = heroesOf(before, null, []);
    const after = { ...before, heroes: { ...before.heroes, kobzar: 1 }, story: { seen: [...STORY_BEAT_IDS] } };
    const replaced: GameEvent[] = [{ type: 'StateReplaced' }, { type: 'HeroJoined', id: 'kobzar' }];
    expect(heroesOf(after, first, replaced).kobzar).toEqual({ present: true, live: false });
  });

  it('a Кобзар who comes on a tick is live; one who came in an absence or with a loaded save is not', () => {
    const live = createStore(beforeKobzar());
    const f = fakeWorld();
    connectWorld(f.world, live);
    expect(f.scenes.at(-1)?.heroes?.kobzar).toEqual({ present: false, live: false });
    live.tick(T0 + 1000);
    expect(live.getState().heroes.kobzar).toBe(1);
    expect(f.scenes.at(-1)?.heroes?.kobzar).toEqual({ present: true, live: true });

    const away = createStore(beforeKobzar());
    const g = fakeWorld();
    connectWorld(g.world, away);
    away.resume(T0 + 3 * 3600_000);
    expect(away.getState().heroes.kobzar).toBe(1);
    expect(g.scenes.at(-1)?.heroes?.kobzar).toEqual({ present: true, live: false });
    away.replace(beforeKobzar());
    expect(g.scenes.at(-1)?.heroes?.kobzar).toEqual({ present: false, live: false });
  });
});
