// The agents (plan M2-16 skeleton, M2-18 villager FSM, M2-19 Cossacks; SPEC §6.4): people walking a land's path graph.
// Deterministic — whole fixed ticks in, a seeded RNG per agent (mulberry32), no clock or Math.random. The poses are a
// function of the seed, the context the pool was made with and the whole history of steps — how many ticks each step
// took and the context (time of day, visual tiers, the army) it saw — not of the current time and tiers alone: a tier
// that changes between two steps changes what follows (tested). `?freeze` frames repeat because a frozen frame is one
// step from creation. Cosmetic only: render state, never GameState; the context is read, never written.
//
// Three routines (content `AgentSpawn`): `wander` walks its goals in turn or at random and rests between (the girls,
// who go indoors after hours); `villager` lives a day — idle → walk to a work spot whose building stands → work there →
// walk to a chat spot → talk → idle → …, and outside the working hours (content `VILLAGER_DAY`) goes to its night spot:
// outside a door or the forge, or indoors (out of sight, no pose) when that spot does not stand; `cossack` (M2-19) has a
// duty — the ranks drill in step on the maidan by one clock for the whole pool (`pool.ticks`, content
// `COSSACK_DAY.drill`) facing the otaman, who speaks and then marches the front; free Cossacks idle from haunt to haunt
// (the suburb's tavern, smithy, fair); at night both sit by a Sich fire with a pipe or go into the kurin; guards keep
// their posts by the towers (spear by day, torch at night). Only the first `AgentContext.cossacks` Cossacks with a duty
// are on the scene (the army's count); one more hired walks out of the kurin door. Nodes tied to a building are open only
// while it stands (visual tier ≥ the node's `from`, default 1): nobody walks through (re-checked node by node while
// walking), works, drills or stands guard at an empty plot.
// At creation an agent is put straight where the hour finds it (at work, in the ranks, by its door), so a first frame —
// and a `?freeze` shot — already shows the village's day or night.
//
// The frame path steps in place (`stepInPlace`, `writePoses`: no allocation per tick but on a new step of the routine);
// `stepAgents`/`agentPoses` are the pure copies for tests and tools.
import {
  BUILDERS,
  CART_PERIOD,
  CHEST_SPRITE,
  CART_TRIP,
  COSSACK_ANIMS,
  COSSACK_DAY,
  GUARD_ANIMS,
  KOBZAR_ANIMS,
  OTAMAN_ANIMS,
  RAID_ANIMS,
  RAID_SQUAD,
  VILLAGER_ANIMS,
  VILLAGER_DAY,
  isCossackAnim,
  isGuardAnim,
  isGuardSprite,
  isKharakternykSprite,
  isKobzarAnim,
  isKobzarSprite,
  isKozakSprite,
  isOtamanAnim,
  isOtamanSprite,
  isRaidAnim,
  isRaidSprite,
  isVillagerAnim,
  isVillagerSprite,
  type AgentRole,
  type AgentSpawn,
  type AgentSprite,
  type BasicAnim,
  type CartSpawn,
  type CartSprite,
  type ChestSprite,
  type CossackAnim,
  type CossackSpawn,
  type GirlSprite,
  type GuardAnim,
  type GuardSprite,
  type HeroSpawn,
  type KharakternykSprite,
  type KobzarAnim,
  type KobzarSprite,
  type KozakSprite,
  type NodeBuilding,
  type OtamanAnim,
  type RaidAnim,
  type RaidSprite,
  type OtamanSprite,
  type PathGraph,
  type PathNode,
  type PersonAnim,
  type RaidRoute,
  type Spot,
  type VillagerAnim,
  type VillagerSpawn,
  type VillagerSprite,
  type VisitorSpawn,
  type WalkerVisitorSprite,
  type WorkAnim,
} from '../../content/agents.ts';
import type { HeroId } from '../../content/heroes.ts';
import type { VisitorId } from '../../content/visitors.ts';
import type { VisualTiers } from '../../core/selectors.ts';
import { visitHours } from '../../core/systems/visitors.ts';
import { checkGraph, findPath, mayEnter, nodeOf } from './graph.ts';

/** Simulation steps per second (fixed, so stepping does not depend on the frame rate). */
export const TICK_HZ = 60;
/** SPEC §6.4 / ART-06: walk 6 frames @10 fps, idle 4 @6 fps. */
export const WALK_FRAMES = 6;
export const WALK_FPS = 10;
export const IDLE_FRAMES = 4;
export const IDLE_FPS = 6;
/** Finished work spells kept per step (a frozen jump finishes many; the cosmetic «+» needs only the last few). */
export const MAX_WORK_DONE = 16;

/** Frame count and rate of a person animation (walk/idle above; the villager and Cossack sets from content). */
export function personAnim(anim: PersonAnim): { readonly frames: number; readonly fps: number } {
  if (anim === 'walk') return { frames: WALK_FRAMES, fps: WALK_FPS };
  if (anim === 'idle') return { frames: IDLE_FRAMES, fps: IDLE_FPS };
  if (isVillagerAnim(anim)) return VILLAGER_ANIMS[anim];
  if (isCossackAnim(anim)) return COSSACK_ANIMS[anim];
  if (isOtamanAnim(anim)) return OTAMAN_ANIMS[anim];
  if (isKobzarAnim(anim)) return KOBZAR_ANIMS[anim];
  if (isRaidAnim(anim)) return RAID_ANIMS[anim];
  return GUARD_ANIMS[anim];
}

/** What every step reads: the time of day (working hours), the buildings standing (open nodes) and the army. */
export interface AgentContext {
  /** Time of day, minutes after midnight. */
  readonly minutes: number;
  /** Visual tier per building; `null` = no game attached (everything stands). */
  readonly tiers: VisualTiers | null;
  /**
   * Cossacks the army has on the scene (core `populationView`, M2-19): the first that many Cossacks with a duty are
   * there; absent = no game, all of them.
   */
  readonly cossacks?: number | undefined;
  /**
   * Villagers the household has on the scene (core `populationView`, M2-29 D): the first that many villager-role
   * spawns are there; absent = no game, all of them.
   */
  readonly villagers?: number | undefined;
  /**
   * Seconds between food carts leaving the farm (core `populationView`, M2-20); `null` = no food, no carts; absent =
   * no game: the busiest traffic (`CART_PERIOD.minS`).
   */
  readonly cartPeriodS?: number | null | undefined;
  /**
   * The visit going on now (core `visitorAt` on the game's seed and time, M2-21): who and how far into it; `null` or
   * absent = nobody visiting (no game, the showcase).
   */
  readonly visit?: VisitNow | null | undefined;
  /** Scaffolds standing now (M2-29 D, render/fx/build.ts): the nearest men of the household go and hammer there. */
  readonly builds?: readonly BuildSite[] | undefined;
  /**
   * The raid slots as the scene shows them (M3-14, core `raidSceneView` via the bridge), one per open slot; absent = no
   * game: every squad home, no chest.
   */
  readonly raids?: readonly SquadScene[] | undefined;
  /** «Менше руху» (SPEC §6.8): decorative motion stops — villagers greeting a squad stand instead of cheering. */
  readonly lessMotion?: boolean | undefined;
  /** The heroes as the scene shows them (M4-15, core `heroesSceneView` via the bridge); absent = no game: none. */
  readonly heroes?: HeroesScene | undefined;
  /**
   * The fair day runs (M8-14, the bridge's `fairRunning`): by day the household's fair-goers (`Agent.fair`) gather at
   * their crowd spots. Absent = no fair (no game).
   */
  readonly fair?: boolean | undefined;
  /** Work the season has stopped (M6-14: nobody reaps in winter): its spots are closed. Absent = none. */
  readonly closed?: readonly ClosedWork[] | undefined;
}

/** Work that rests for a season: everywhere, or only at the buildings `at` (the reaping, not the garden's beds). */
export interface ClosedWork {
  readonly work: WorkAnim;
  readonly at?: readonly NodeBuilding[];
}

/**
 * A hero as the scene shows him (M4-15): whether he has come, and whether he came while the game ran (`live`: he walks
 * out of his door) or not (an absence, a loaded save: he is simply at his place). `live` is read once, on the tick he
 * turns from absent to present; a pool made later (one per world) puts a present hero at his place whatever `live`
 * says, so a stale `live` never walks him out again (tested).
 */
export interface HeroScene {
  readonly present: boolean;
  readonly live: boolean;
}
export type HeroesScene = Readonly<Record<HeroId, HeroScene>>;

/**
 * A raid slot as the scene shows it (M3-14): its squad home (`idle`), on the road (`away`) or back with a chest on the
 * maidan (`back`); `live` = the last change came while the game ran (a start, a return seen live: the squad marches),
 * else the scene just is so (a load, an absence: no parade, Q14).
 */
export interface SquadScene {
  readonly state: 'idle' | 'away' | 'back';
  readonly live: boolean;
}

/**
 * Where a squad is (M3-14): `home` (no squad: everyone at his duty), `muster` (walking to and standing in the file),
 * `out` (marching into the gate), `away`, `in` (marching back with the chest), `halt` (standing in file, the chest set
 * down, before going back to duty).
 */
export type SquadPhase = 'home' | 'muster' | 'out' | 'away' | 'in' | 'halt';

/** A building under its scaffold (world x of its pivot, ground row) and the scaffold's size (`BUILDERS[size]` men). */
export interface BuildSite {
  readonly building: NodeBuilding;
  readonly x: number;
  readonly ground: number;
  readonly size: 's' | 'l';
}

/** A visit as the agents see it: the visitor, the timetable slot (one route per visit), seconds into it and its length. */
export interface VisitNow {
  readonly visitor: VisitorId;
  readonly slot: number;
  readonly elapsedS: number;
  readonly durationS: number;
}

/** Noon, every building standing: the context for tests and tools. */
export const NOON: AgentContext = { minutes: 12 * 60, tiers: null };

/** Whether villagers are at work at `minutes` (content `VILLAGER_DAY`). */
export const workingHours = (minutes: number): boolean => minutes >= VILLAGER_DAY.from && minutes < VILLAGER_DAY.until;

/** Whether the Sich keeps its day (drill, haunts; content `COSSACK_DAY`) at `minutes`; else the night (fires, torches). */
export const cossackHours = (minutes: number): boolean => minutes >= COSSACK_DAY.from && minutes < COSSACK_DAY.until;

/**
 * Whether `node` is open in `ctx`: no building of its own, no game, or its building stands (at its `from` tier); a work
 * spot also needs its work to go on in this season.
 */
export const nodeOpen = (ctx: AgentContext, node: PathNode): boolean =>
  !ctx.closed?.some(
    ({ work, at }) =>
      work === node.work && (at === undefined || (node.building !== undefined && at.includes(node.building))),
  ) &&
  (node.building === undefined || ctx.tiers === null || ctx.tiers[node.building] >= (node.from ?? 1));

/** A step of the drill cycle (content `COSSACK_DAY.drill`). */
export type DrillPhase = keyof typeof COSSACK_DAY.drill;
const DRILL_STEPS: readonly DrillPhase[] = ['speak', 'cheer', 'drill', 'ease'];
/** Ticks of each drill step and of the whole cycle. */
const DRILL_TICKS: readonly number[] = DRILL_STEPS.map((p) => Math.round(COSSACK_DAY.drill[p] * TICK_HZ));
const DRILL_CYCLE = DRILL_TICKS.reduce((a, b) => a + b, 0);

/** Index of the drill step at pool tick `t` and the ticks since it began (one clock for the whole maidan). */
function drillAt(t: number, into: 'step' | 'ticks'): number {
  let left = ((t % DRILL_CYCLE) + DRILL_CYCLE) % DRILL_CYCLE;
  for (let i = 0; i < DRILL_TICKS.length; i++) {
    const len = DRILL_TICKS[i] ?? 0;
    if (left < len) return into === 'step' ? i : left;
    left -= len;
  }
  return 0;
}

/** The drill step at pool tick `t`. */
export const drillPhase = (t: number): DrillPhase => DRILL_STEPS[drillAt(t, 'step')] ?? 'speak';

/** Which drill cycle `t` is in (the otaman marches the front once per cycle). */
const drillCycle = (t: number): number => Math.floor(t / DRILL_CYCLE);

/** What a rank Cossack shows at each drill step. */
const RANK_ANIM: Readonly<Record<DrillPhase, CossackAnim | 'idle'>> = {
  speak: 'idle',
  cheer: 'cheer',
  drill: 'drill',
  ease: 'idle',
};

/** What an arriving walk turns into. */
type Errand =
  | 'fair'
  | 'build'
  | 'rest'
  | 'work'
  | 'chat'
  | 'night'
  | 'indoors'
  | 'rank'
  | 'lead'
  | 'post'
  | 'haunt'
  | 'leave'
  | 'unload'
  | 'depot'
  | 'muster'
  | 'cheer'
  | 'hero';

/** What an agent is doing (villager and Cossack states included; a wanderer stands, rests, walks and goes indoors). */
export type Activity =
  | { readonly kind: 'stand' }
  /** Idle where it stands (a wanderer's rest, a villager's pause, a free Cossack at a haunt). */
  | { readonly kind: 'rest'; ticksLeft: number }
  /**
   * `path` from the node it left to its goal; `next` = index of the node it walks to; `then` = what it does on
   * arrival; `dx` = px beside the last node it stops at (people sharing a spot stand apart).
   */
  | {
      readonly kind: 'walk';
      readonly path: readonly string[];
      next: number;
      readonly then: Errand;
      readonly dx: number;
      /** The otaman's review step along the ranks (M2-19), a squad mustering (M3-14), else a plain walk. */
      readonly gait: 'walk' | 'march';
      /** Rows off the last node it stops at (the otaman beside the banner, M3-14); absent = on its row. */
      readonly dy?: number;
    }
  | { readonly kind: 'work'; ticksLeft: number; readonly anim: WorkAnim; readonly spot: string }
  | { readonly kind: 'chat'; ticksLeft: number }
  | { readonly kind: 'night'; readonly anim: 'sit' | 'talk' | 'idle' | 'sit-smoke' }
  /** Gone in at a door for the night: out of sight, no pose. */
  | { readonly kind: 'indoors' }
  /** A Cossack the army does not have now (M2-19), a villager the household does not (M2-29 D): no pose. */
  | { readonly kind: 'absent' }
  /** In his place in the ranks: the drill clock picks the animation. */
  | { readonly kind: 'rank' }
  /** The otaman at his stand before the ranks: speaking or watching, by the drill clock. */
  | { readonly kind: 'lead' }
  /** A guard at his post: on the spear by day, a torch at night. */
  | { readonly kind: 'post'; readonly anim: 'watch' | 'torch' }
  /** A builder hammering at a scaffold (M2-29 D). */
  | { readonly kind: 'build' }
  /** A food cart waiting beyond the world's edge for its turn (M2-20): out of sight, no pose. */
  | { readonly kind: 'depot' }
  /** A cart stopped short of the gate, unloading (still full), then standing turned (empty) before the way back. */
  | { readonly kind: 'unload' | 'turn'; ticksLeft: number }
  /** A visitor between visits (M2-21): out of the village, no pose. */
  | { readonly kind: 'away' }
  /** A visitor on its visit: walking in, staying (idle or playing), walking out — placed from the visit's time. */
  | { readonly kind: 'visit'; readonly anim: 'walk' | 'idle' | KobzarAnim; readonly out: boolean }
  /** A raid squad's man in the file on the maidan before setting off (M3-14). */
  | { readonly kind: 'muster' }
  /** On the raid's march, placed by the squad's clock along its line (M3-14). */
  | { readonly kind: 'march' }
  /** Back, standing in the halted file by the chest (M3-14). */
  | { readonly kind: 'halt' }
  /** A villager greeting a returned squad at the Sich's threshold (M3-14); stands under «менше руху». */
  | { kind: 'cheer'; ticksLeft: number; readonly anim: 'cheer' | 'idle' }
  /** A hero at his place (M4-15) in its pose; `night` = the night place (he moves at the turn of the hour). */
  | { readonly kind: 'hero'; readonly anim: 'idle' | KobzarAnim | 'sit-smoke'; readonly night: boolean };

/** One agent; mutated in place by `stepInPlace` (treat as read-only outside this module). */
export interface Agent {
  /** Stable for the agent's life (layers key sprites by it; carts and visitors will come and go, M2-20/21). */
  readonly id: number;
  readonly role: AgentRole;
  readonly sprite: AgentSprite;
  readonly spawn: AgentSpawn;
  /** A wanderer's goals it can reach from its home (checked once at creation); none for a villager. */
  readonly goals: readonly string[];
  /** Px beside a shared spot (chat, night) this agent stands at; the sign is the side, it faces the spot's middle. */
  readonly offset: number;
  /** Place among the Cossacks with a duty (on the scene while < `AgentContext.cossacks`); −1 for everyone else. */
  readonly enlist: number;
  /** Place among the villager-role spawns (on the scene while < `AgentContext.villagers`); −1 for everyone else. */
  readonly settle: number;
  /** The otaman: the drill cycle whose front he marched last (−1 before the first). */
  reviewed: number;
  /** The raid slot whose squad this Cossack marches with (M3-14); −1 = none. */
  squad: number;
  /** His place in the squad's file (0 = the bearer); −1 for the otaman beside the banner and for everyone else. */
  file: number;
  /** Drawn opacity (1; the two steps of a man fading in the gate's passage, M3-14; 0 = not there yet). */
  alpha: number;
  /** Where this villager greets a returning squad (px beside the Sich's threshold, facing); `null` = not greeting. */
  cheer: { readonly dx: number; readonly facing: 1 | -1 } | null;
  /** This villager's spot in the fair day's crowd (M8-14; the first non-sellers by household order); `null` = none. */
  readonly fair: Spot | null;
  /** The scaffold this villager is building at (M2-29 D): the node it stands by and px beside it; `null` = none. */
  crew: { readonly building: NodeBuilding; readonly at: string; readonly dx: number; readonly facing: 1 | -1 } | null;
  /** The last node reached. */
  at: string;
  /** Index into `goals` of the goal picked last (`cycle` order); −1 before the first. */
  goal: number;
  /** World x and rows below the horizon (fractional; poses round them). */
  x: number;
  y: number;
  facing: 1 | -1;
  activity: Activity;
  /** Ticks since the current activity began (animation frames count from it). */
  animTicks: number;
  /** mulberry32 state. */
  rng: number;
  /** A visitor's way in for the current visit (made once per visit); `null` for everyone else and between visits. */
  route: VisitRoute | null;
  /**
   * The timetable slot whose visit this visitor has taken up (route found or none: then it stays away for that slot,
   * and the path is not searched again); NaN before the first.
   */
  routeSlot: number;
}

/**
 * A visitor's way from beyond the world's edge to its spot (M2-21): the polyline's points, the distance along it to
 * each point and the spot's facing. Walking out is the same line backwards.
 */
export interface VisitRoute {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly along: readonly number[];
  readonly facing: 1 | -1;
}

/** A finished work spell (plan M2-18): where the cosmetic «+» rises. Nothing about the economy. */
export interface WorkDone {
  x: number;
  ground: number;
  building: NodeBuilding;
}

/** The work spells finished in the last step (`slots[0 … count − 1]`; slots reused). */
export interface WorkDoneLog {
  count: number;
  readonly slots: WorkDone[];
}

export interface AgentPool {
  readonly graph: PathGraph;
  readonly agents: Agent[];
  readonly done: WorkDoneLog;
  /** Ticks the pool has been stepped: the clock the maidan drills by (M2-19). */
  ticks: number;
  /** The food carts' timetable (M2-20). */
  readonly carts: CartSchedule;
  /** Builders sent to each scaffold standing (agent ids; M2-29 D): chosen once per scaffold. */
  readonly crews: Map<NodeBuilding, readonly number[]>;
  /** One per raid slot of the land's route (M3-14); none without a route. */
  readonly squads: Squad[];
  /** The squads' lines, made once from the route; `null` = a land without one. */
  readonly lines: SquadLines | null;
}

/** A raid slot's squad on the scene (M3-14); mutated in place by the step. */
export interface Squad {
  /** The slot's scene state the pool saw last. */
  seen: SquadScene['state'];
  phase: SquadPhase;
  /** Its men (indexes into `pool.agents`), the bearer first; empty while home. */
  members: number[];
  /** The otaman beside the banner (first squad only; index into `pool.agents`), −1 = none. */
  otaman: number;
  /** Whether the last two men carry the chest home (a squad of three or more). */
  carriers: boolean;
  /** Pool tick the phase's clock counts from (muster: the departure, once everyone stands in file; −1 = not yet). */
  t0: number;
  /** Whether the slot's chest stands on the maidan. */
  chest: boolean;
}

/** A polyline with the distance along it to each point (made once). */
export interface Line {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly along: readonly number[];
}

/**
 * The squads' ways (M3-14), world px: `out` from behind the muster line's rear through its head (`musterAt` px along)
 * to the foot of the trail and into the gate's passage (its end); `ins[slot]` from the passage down the trail to the
 * slot's chest spot (`chestAt` px along) and on along the halt line; the facing each return starts with.
 */
export interface SquadLines {
  readonly out: Line;
  readonly musterAt: number;
  readonly ins: readonly Line[];
  readonly chestAt: readonly number[];
  readonly inFacing: readonly (1 | -1)[];
  readonly route: RaidRoute;
}

/**
 * When the next food cart may leave (pool tick; `null` before the first) and whose turn it is (index among the pool's
 * carts). One departure per period: after each, `next` moves on by the period of that moment, so a live change of the
 * period never bunches carts or skips one; while every cart is out, the departure waits for the first one back.
 */
export interface CartSchedule {
  next: number | null;
  turn: number;
}

interface PoseBase {
  readonly id: number;
  /** World x of the pivot, whole px. */
  readonly x: number;
  /** Pivot row below the horizon, whole px (also the Y-sort key). */
  readonly ground: number;
  /** 1 = facing right (as drawn), −1 = mirrored. */
  readonly facing: 1 | -1;
  readonly frame: number;
  /** Opacity (absent = 1): a raid squad's man fading in the gate's passage (M3-14). */
  readonly alpha?: number;
}

/** Which animations each person sprite family has frames for (M2-17 villagers, M2-19 Cossacks). */
type Look =
  | { sprite: VillagerSprite; anim: BasicAnim | VillagerAnim }
  | { sprite: KozakSprite; anim: BasicAnim | CossackAnim }
  | { sprite: OtamanSprite; anim: BasicAnim | OtamanAnim }
  | { sprite: GuardSprite; anim: BasicAnim | GuardAnim }
  | { sprite: GirlSprite; anim: BasicAnim }
  | { sprite: KobzarSprite; anim: BasicAnim | KobzarAnim }
  | { sprite: KharakternykSprite; anim: BasicAnim | 'sit-smoke' }
  | { sprite: WalkerVisitorSprite; anim: BasicAnim }
  | { sprite: CartSprite; anim: BasicAnim }
  | { sprite: RaidSprite; anim: 'idle' | RaidAnim }
  | { sprite: ChestSprite; anim: 'idle' };

/**
 * A person this frame. Each sprite family has its own animations beyond walk/idle — the villagers' work set (M2-17),
 * the Cossacks' drill / pipe / cheer, the otaman's speak / march, the guards' watch / torch (M2-19) — so a pose naming
 * a frame that does not exist does not type-check.
 */
export type AgentPose = PoseBase & Readonly<Look>;

/** A pose slot reused frame to frame (`writePoses`). */
export type PoseSlot = { -readonly [K in keyof PoseBase]: PoseBase[K] } & Look;

export type AgentCounts = { readonly total: number } & Readonly<Record<AgentRole, number>>;

/** One mulberry32 draw: a value in [0, 1) and the next state. */
function draw(state: number): [number, number] {
  const a = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), a | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

/** The agent's next draw in [0, 1). */
function roll(agent: Agent): number {
  const [r, next] = draw(agent.rng);
  agent.rng = next;
  return r;
}

/** Whole ticks for a step of [lo, hi] s, drawn from the agent's RNG (at least one). */
const span = (agent: Agent, [lo, hi]: readonly [number, number]): number =>
  Math.max(1, Math.round((lo + roll(agent) * (hi - lo)) * TICK_HZ));

/** One of `items`, drawn from the agent's RNG; undefined for none. */
const pick = <T>(agent: Agent, items: readonly T[]): T | undefined =>
  items.length === 0 ? undefined : items[Math.floor(roll(agent) * items.length)];

function setActivity(agent: Agent, activity: Activity): void {
  agent.activity = activity;
  agent.animTicks = 0;
}

/** Idle where it stands for `ticks`. */
const rest = (agent: Agent, ticks: number): void => {
  setActivity(agent, { kind: 'rest', ticksLeft: ticks });
};

/** A wanderer's rest at a goal, and the wait before trying again when no goal is open: at least one tick. */
const restTicks = (spawn: AgentSpawn): number =>
  Math.max(1, Math.round((spawn.routine === 'wander' ? spawn.rest : 0) * TICK_HZ));

/** The pause before trying again (no goal open, no way there): by routine. */
const pauseTicks = (agent: Agent): number =>
  agent.spawn.routine === 'villager'
    ? span(agent, VILLAGER_DAY.idleS)
    : agent.spawn.routine === 'cossack'
      ? span(agent, COSSACK_DAY.hauntS)
      : restTicks(agent.spawn);

/**
 * Moves `speed / TICK_HZ` px along its path (to `dx` beside the last node); on reaching the end, arrives. A node ahead
 * that closed since the path was found (its building gone: a reset, a new land) is never entered: the agent picks
 * again from the last node it reached.
 */
function walk(ctx: AgentContext, pool: AgentPool, agent: Agent, t: number): void {
  const { graph } = pool;
  const a = agent.activity;
  if (a.kind !== 'walk') return;
  let left = agent.spawn.speed / TICK_HZ;
  while (left > 0 && a.next < a.path.length) {
    const node = nodeOf(graph, a.path[a.next] ?? '');
    if (a.next > 0 && !nodeOpen(ctx, node)) {
      replan(ctx, pool, agent, t);
      return;
    }
    const last = a.next === a.path.length - 1;
    const tx = node.x + (last ? a.dx : 0);
    const ty = node.ground + (last ? (a.dy ?? 0) : 0);
    const dx = tx - agent.x;
    const dy = ty - agent.y;
    const d = Math.hypot(dx, dy);
    if (dx !== 0) agent.facing = dx > 0 ? 1 : -1;
    if (d <= left) {
      agent.x = tx;
      agent.y = ty;
      agent.at = node.id;
      left -= d;
      a.next += 1;
    } else {
      agent.x += (dx / d) * left;
      agent.y += (dy / d) * left;
      left = 0;
    }
  }
  if (a.next >= a.path.length) arrive(ctx, pool, agent, a.then, t);
  else agent.animTicks += 1;
}

/** A walk whose way closed: a villager or a Cossack plans afresh, a wanderer rests and picks another goal. */
function replan(ctx: AgentContext, pool: AgentPool, agent: Agent, t: number): void {
  const spawn = agent.spawn;
  if (spawn.routine === 'cart') homeward(ctx, pool, agent, spawn, t);
  else if (spawn.routine === 'villager') plan(ctx, pool, agent, spawn, t);
  else if (spawn.routine === 'cossack') duty(ctx, pool, agent, spawn, t);
  else if (spawn.routine === 'hero') heroGo(ctx, pool, agent, spawn, t);
  else rest(agent, restTicks(spawn));
}

/** Turns to face a shared spot's middle (the left one faces right). */
function faceSpot(agent: Agent): void {
  if (agent.offset !== 0) agent.facing = agent.offset < 0 ? 1 : -1;
}

/** What an agent does at the end of a walk. One whose errand no longer fits the hour idles a moment. */
function arrive(ctx: AgentContext, pool: AgentPool, agent: Agent, then: Errand, t: number): void {
  const spawn = agent.spawn;
  if (spawn.routine === 'cossack') {
    cossackArrive(ctx, pool, agent, spawn, then, t);
    return;
  }
  if (spawn.routine === 'cart') {
    cartArrive(agent, then);
    return;
  }
  if (spawn.routine === 'hero') {
    heroArrive(ctx, agent, spawn);
    return;
  }
  if (then === 'cheer') {
    if (agent.cheer) agent.facing = agent.cheer.facing;
    setActivity(agent, {
      kind: 'cheer',
      ticksLeft: Math.round(RAID_SQUAD.cheer.s * TICK_HZ),
      anim: ctx.lessMotion === true ? 'idle' : 'cheer',
    });
    return;
  }
  if (then === 'build') {
    if (agent.crew) agent.facing = agent.crew.facing;
    setActivity(agent, { kind: 'build' });
    return;
  }
  if (then === 'leave') {
    // In at the door: the household no longer has this villager (or, back again on the way, out next tick).
    setActivity(agent, settled(ctx, agent) ? { kind: 'rest', ticksLeft: 0 } : { kind: 'absent' });
    return;
  }
  const day = workingHours(ctx.minutes);
  if (then === 'indoors' && !day) {
    setActivity(agent, { kind: 'indoors' });
    return;
  }
  if (spawn.routine !== 'villager') {
    rest(agent, restTicks(spawn));
    return;
  }
  const node = nodeOf(pool.graph, agent.at);
  if (then === 'work' && day && node.work !== undefined && nodeOpen(ctx, node)) {
    setActivity(agent, { kind: 'work', ticksLeft: span(agent, VILLAGER_DAY.workS), anim: node.work, spot: node.id });
  } else if (then === 'fair' && day && agent.fair) {
    // At the fair (M8-14): facing the stalls or a neighbour, talking while the fair day lasts.
    agent.facing = agent.fair.facing;
    setActivity(agent, { kind: 'chat', ticksLeft: span(agent, VILLAGER_DAY.chatS) });
  } else if (then === 'chat' && day) {
    faceSpot(agent);
    setActivity(agent, { kind: 'chat', ticksLeft: span(agent, VILLAGER_DAY.chatS) });
  } else if (then === 'night' && !day && spawn.night.anim !== 'indoors') {
    agent.facing = spawn.night.facing;
    setActivity(agent, { kind: 'night', anim: spawn.night.anim });
  } else {
    rest(agent, span(agent, VILLAGER_DAY.idleS));
  }
}

/** Sets off toward `target` (this tick), or arrives at once when it is already there; idles when it cannot get there. */
function goTo(
  ctx: AgentContext,
  pool: AgentPool,
  agent: Agent,
  target: string,
  then: Errand,
  dx: number,
  t: number,
): void {
  const path = findPath(pool.graph, agent.at, target, agent.role, (n) => nodeOpen(ctx, n));
  if (!path) {
    rest(agent, pauseTicks(agent));
    return;
  }
  // From index 0: an agent stopped beside a node (or turned back mid-edge) first returns to it — 0 px when it is there.
  setActivity(agent, { kind: 'walk', path, next: 0, then, dx, gait: 'walk' });
  walk(ctx, pool, agent, t);
}

/** Ids of `ids` that are open in `ctx`. */
const openOf = (ctx: AgentContext, graph: PathGraph, ids: readonly string[]): string[] =>
  ids.filter((id) => nodeOpen(ctx, nodeOf(graph, id)));

/** Whether a spot's node is open in `ctx`. */
const spotOpen = (ctx: AgentContext, graph: PathGraph, spot: Spot): boolean => nodeOpen(ctx, nodeOf(graph, spot.at));

/** Where a villager spends the night: outside its night spot while that stands, else indoors at home. */
function nightPlace(
  ctx: AgentContext,
  graph: PathGraph,
  spawn: VillagerSpawn,
): { readonly at: string; readonly then: 'night' | 'indoors'; readonly dx: number } {
  const n = spawn.night;
  if (n.anim !== 'indoors' && nodeOpen(ctx, nodeOf(graph, n.at))) return { at: n.at, then: 'night', dx: n.dx };
  return { at: n.anim === 'indoors' && nodeOpen(ctx, nodeOf(graph, n.at)) ? n.at : spawn.home, then: 'indoors', dx: 0 };
}

/** A villager's next step: its night place after hours, else a work spot that stands, else a chat, else a pause. */
function plan(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: VillagerSpawn, t: number): void {
  if (!workingHours(ctx.minutes)) {
    const night = nightPlace(ctx, pool.graph, spawn);
    goTo(ctx, pool, agent, night.at, night.then, night.dx, t);
    return;
  }
  const fair = fairSpot(ctx, pool, agent);
  if (fair) {
    goTo(ctx, pool, agent, fair.at, 'fair', fair.dx, t);
    return;
  }
  // Nobody works a building still under its scaffold (its builders do): the level is bought, the work starts after.
  const work = pick(
    agent,
    openOf(ctx, pool.graph, spawn.work).filter((id) => !underScaffold(ctx, nodeOf(pool.graph, id))),
  );
  if (work !== undefined) goTo(ctx, pool, agent, work, 'work', 0, t);
  else chat(ctx, pool, agent, spawn, t);
}

/** This villager's crowd spot while the fair day runs by day and the fair stands (M8-14); else `null`. */
const fairSpot = (ctx: AgentContext, pool: AgentPool, agent: Agent): Spot | null =>
  agent.fair && ctx.fair === true && workingHours(ctx.minutes) && spotOpen(ctx, pool.graph, agent.fair)
    ? agent.fair
    : null;

/** Off to talk at one of its open chat spots (another than where it stands, when it has one); else a pause. */
function chat(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: VillagerSpawn, t: number): void {
  const fair = fairSpot(ctx, pool, agent);
  if (fair) {
    goTo(ctx, pool, agent, fair.at, 'fair', fair.dx, t);
    return;
  }
  const open = openOf(ctx, pool.graph, spawn.chat).filter((id) => !crowded(pool, nodeOf(pool.graph, id)));
  const away = open.filter((id) => id !== agent.at);
  const target = pick(agent, away.length > 0 ? away : open);
  if (target === undefined) rest(agent, span(agent, VILLAGER_DAY.idleS));
  else goTo(ctx, pool, agent, target, 'chat', agent.offset, t);
}

function recordDone(done: WorkDoneLog, agent: Agent, building: NodeBuilding): void {
  const slot = done.slots[done.count];
  if (!slot) return;
  slot.x = Math.round(agent.x);
  slot.ground = Math.round(agent.y);
  slot.building = building;
  done.count += 1;
}

// ── the household (M2-29 D) ───────────────────────────────────────────────────────────────────────────────────────

/** Whether the household has this villager on the scene now (everyone else: always). */
const settled = (ctx: AgentContext, agent: Agent): boolean =>
  agent.settle < 0 || ctx.villagers === undefined || agent.settle < ctx.villagers;

/** The door a villager comes out of and goes back in at: a wanderer's indoors door, else its home. */
const doorOf = (spawn: AgentSpawn): string => (spawn.routine === 'wander' ? (spawn.indoors ?? spawn.home) : spawn.home);

/**
 * Comings and goings of the household (like the army's Cossacks, M2-19): a villager the household no longer has walks
 * in at its door and is gone; one it has again (on its way in) turns back; a newcomer walks out of the door. Returns
 * whether the tick was spent on that (the routine does nothing more this tick).
 */
function household(ctx: AgentContext, pool: AgentPool, agent: Agent, t: number): boolean {
  const a = agent.activity;
  const leaving = a.kind === 'walk' && a.then === 'leave';
  if (!settled(ctx, agent)) {
    if (a.kind === 'absent') return true;
    if (a.kind === 'indoors') setActivity(agent, { kind: 'absent' });
    else if (leaving) walk(ctx, pool, agent, t);
    else goTo(ctx, pool, agent, doorOf(agent.spawn), 'leave', 0, t);
    return true;
  }
  if (a.kind === 'absent') {
    atNode(pool.graph, agent, doorOf(agent.spawn), 0);
    rest(agent, 0);
    return false;
  }
  if (leaving) rest(agent, 0);
  return false;
}

function villagerTick(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: VillagerSpawn, t: number): void {
  if (household(ctx, pool, agent, t)) return;
  if (agent.cheer) {
    greet(ctx, pool, agent, spawn, agent.cheer.dx, t);
    return;
  }
  const a = agent.activity;
  const building = a.kind === 'build' || (a.kind === 'walk' && a.then === 'build');
  if (agent.crew) {
    // A builder: to the scaffold, then hammer until it comes down.
    if (a.kind === 'build') agent.animTicks += 1;
    else if (building) walk(ctx, pool, agent, t);
    else goTo(ctx, pool, agent, agent.crew.at, 'build', agent.crew.dx, t);
    return;
  }
  if (building) {
    // The scaffold came down: back to the day.
    plan(ctx, pool, agent, spawn, t);
    return;
  }
  const day = workingHours(ctx.minutes);
  switch (a.kind) {
    case 'walk':
      walk(ctx, pool, agent, t);
      return;
    case 'rest':
      if (a.ticksLeft <= 0) plan(ctx, pool, agent, spawn, t);
      else {
        a.ticksLeft -= 1;
        agent.animTicks += 1;
      }
      return;
    case 'work': {
      const spot = nodeOf(pool.graph, a.spot);
      if (!day || !nodeOpen(ctx, spot)) {
        plan(ctx, pool, agent, spawn, t);
      } else if (a.ticksLeft <= 0) {
        if (spot.building !== undefined) recordDone(pool.done, agent, spot.building);
        chat(ctx, pool, agent, spawn, t);
      } else {
        a.ticksLeft -= 1;
        agent.animTicks += 1;
      }
      return;
    }
    case 'chat':
      // At its crowd spot while the fair day lasts: the talk goes on (M8-14).
      if (day && a.ticksLeft <= 0 && fairSpot(ctx, pool, agent)?.at === agent.at)
        a.ticksLeft = span(agent, VILLAGER_DAY.chatS);
      if (!day || a.ticksLeft <= 0) rest(agent, span(agent, VILLAGER_DAY.idleS));
      else {
        a.ticksLeft -= 1;
        agent.animTicks += 1;
      }
      return;
    case 'night':
    case 'indoors':
      if (day) plan(ctx, pool, agent, spawn, t);
      else agent.animTicks += 1;
      return;
    default:
      agent.animTicks += 1;
  }
}

// ── Cossacks (M2-19) ────────────────────────────────────────────────────────────────────────────────────────────────

/** Whether the army has this Cossack on the scene now. */
const enlisted = (ctx: AgentContext, agent: Agent): boolean =>
  agent.enlist < 0 || ctx.cossacks === undefined || agent.enlist < ctx.cossacks;

/** A free Cossack (or a rank one without a maidan) off to another open haunt; a pause when none is open. */
function haunt(ctx: AgentContext, pool: AgentPool, agent: Agent, haunts: readonly string[], t: number): void {
  const open = openOf(ctx, pool.graph, haunts);
  const away = open.filter((id) => id !== agent.at);
  const target = pick(agent, away.length > 0 ? away : open);
  if (target === undefined || target === agent.at) rest(agent, span(agent, COSSACK_DAY.hauntS));
  else goTo(ctx, pool, agent, target, 'haunt', agent.offset, t);
}

/** The node and errand a Cossack is bound for now (by the hour and what stands), and px beside it. */
function cossackGoal(
  ctx: AgentContext,
  graph: PathGraph,
  spawn: CossackSpawn,
): { readonly at: string; readonly then: Errand; readonly dx: number } | 'haunt' {
  const day = cossackHours(ctx.minutes);
  const home = { at: spawn.home, then: 'indoors', dx: 0 } as const;
  switch (spawn.duty) {
    case 'guard':
      return spotOpen(ctx, graph, spawn.post) ? { at: spawn.post.at, then: 'post', dx: spawn.post.dx } : home;
    case 'otaman':
      return day && spotOpen(ctx, graph, spawn.stand) ? { at: spawn.stand.at, then: 'lead', dx: spawn.stand.dx } : home;
    case 'rank':
    case 'free': {
      if (!day) {
        const n = spawn.night;
        return n.anim !== 'indoors' && spotOpen(ctx, graph, n) ? { at: n.at, then: 'night', dx: n.dx } : home;
      }
      if (spawn.duty === 'rank' && spotOpen(ctx, graph, spawn.rank))
        return { at: spawn.rank.at, then: 'rank', dx: spawn.rank.dx };
      return 'haunt';
    }
  }
}

/** A Cossack's next step: where his duty, the hour and the buildings standing send him. */
function duty(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CossackSpawn, t: number): void {
  const goal = cossackGoal(ctx, pool.graph, spawn);
  if (goal === 'haunt')
    haunt(ctx, pool, agent, spawn.duty === 'otaman' || spawn.duty === 'guard' ? [] : spawn.haunts, t);
  else goTo(ctx, pool, agent, goal.at, goal.then, goal.dx, t);
}

/** A guard's animation at his post: the torch after dark. */
const postAnim = (ctx: AgentContext): 'watch' | 'torch' => (cossackHours(ctx.minutes) ? 'watch' : 'torch');

function cossackArrive(
  ctx: AgentContext,
  pool: AgentPool,
  agent: Agent,
  spawn: CossackSpawn,
  then: Errand,
  t: number,
): void {
  if (then === 'muster') {
    // In his place in the squad's file, facing the trail (M3-14).
    agent.facing = 1;
    setActivity(agent, { kind: 'muster' });
    return;
  }
  if (then === 'leave') {
    // Back in the kurin: the army no longer has him (or, re-hired on the way, he turns out again next tick).
    setActivity(agent, enlisted(ctx, agent) ? { kind: 'rest', ticksLeft: 0 } : { kind: 'absent' });
    return;
  }
  const goal = cossackGoal(ctx, pool.graph, spawn);
  // Bound elsewhere now (the hour turned, a building fell while it walked): off again, after a breath.
  const due = goal === 'haunt' ? 'haunt' : goal.then;
  if (then !== due) {
    rest(agent, 1);
    return;
  }
  switch (then) {
    case 'post':
      if (spawn.duty === 'guard') agent.facing = spawn.post.facing;
      setActivity(agent, { kind: 'post', anim: postAnim(ctx) });
      return;
    case 'lead':
      if (spawn.duty === 'otaman') agent.facing = spawn.stand.facing;
      setActivity(agent, { kind: 'lead' });
      // Arriving mid-drill does not start another march this cycle.
      agent.reviewed = drillPhase(t) === 'drill' ? drillCycle(t) : agent.reviewed;
      return;
    case 'rank':
      if (spawn.duty === 'rank') agent.facing = spawn.rank.facing;
      setActivity(agent, { kind: 'rank' });
      return;
    case 'night':
      if ((spawn.duty === 'rank' || spawn.duty === 'free') && spawn.night.anim !== 'indoors') {
        agent.facing = spawn.night.facing;
        setActivity(agent, { kind: 'night', anim: spawn.night.anim });
      }
      return;
    case 'indoors':
      setActivity(agent, { kind: 'indoors' });
      return;
    default:
      faceSpot(agent);
      rest(agent, span(agent, COSSACK_DAY.hauntS));
  }
}

/** The otaman sets off along the front (stand → review nodes → stand) in the review step. */
function march(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CossackSpawn, t: number): void {
  if (spawn.duty !== 'otaman') return;
  agent.reviewed = drillCycle(t);
  const path = [spawn.stand.at, ...spawn.review, spawn.stand.at];
  setActivity(agent, { kind: 'walk', path, next: 0, then: 'lead', dx: spawn.stand.dx, gait: 'march' });
  walk(ctx, pool, agent, t);
}

/** Whether a Cossack where he is (at a duty place, indoors) should be somewhere else now. */
function misplaced(ctx: AgentContext, graph: PathGraph, agent: Agent, spawn: CossackSpawn): boolean {
  const goal = cossackGoal(ctx, graph, spawn);
  const kind = agent.activity.kind;
  if (goal === 'haunt') return kind !== 'rest';
  const want: Readonly<Record<Errand, Activity['kind']>> = {
    post: 'post',
    lead: 'lead',
    rank: 'rank',
    night: 'night',
    indoors: 'indoors',
    rest: 'rest',
    haunt: 'rest',
    work: 'work',
    chat: 'chat',
    fair: 'chat',
    leave: 'absent',
    build: 'build',
    unload: 'unload',
    depot: 'depot',
    muster: 'muster',
    cheer: 'cheer',
    hero: 'hero',
  };
  return want[goal.then] !== kind;
}

/** Puts a Cossack at his home door (a hire walks out of the kurin). */
function atNode(graph: PathGraph, agent: Agent, id: string, dx: number): void {
  const node = nodeOf(graph, id);
  agent.at = id;
  agent.x = node.x + dx;
  agent.y = node.ground;
}

function cossackTick(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CossackSpawn, t: number): void {
  const a = agent.activity;
  if (!enlisted(ctx, agent)) {
    // The army lost him (a reset, a new land): he walks back into the kurin, then is gone — never popped mid-drill.
    if (a.kind === 'absent') return;
    if (a.kind === 'indoors') setActivity(agent, { kind: 'absent' });
    else if (a.kind === 'walk' && a.then === 'leave') walk(ctx, pool, agent, t);
    else goTo(ctx, pool, agent, spawn.home, 'leave', 0, t);
    return;
  }
  if (a.kind === 'walk' && a.then === 'leave') {
    // Re-hired on his way out: back to his duty from where he is.
    duty(ctx, pool, agent, spawn, t);
    return;
  }
  switch (a.kind) {
    case 'absent':
      // Hired: out of the kurin door, off to his duty.
      atNode(pool.graph, agent, spawn.home, 0);
      duty(ctx, pool, agent, spawn, t);
      return;
    case 'walk':
      walk(ctx, pool, agent, t);
      return;
    case 'rest':
      if (a.ticksLeft <= 0) duty(ctx, pool, agent, spawn, t);
      else {
        a.ticksLeft -= 1;
        agent.animTicks += 1;
      }
      return;
    case 'lead':
      if (misplaced(ctx, pool.graph, agent, spawn)) duty(ctx, pool, agent, spawn, t);
      else if (drillPhase(t) === 'drill' && agent.reviewed !== drillCycle(t)) march(ctx, pool, agent, spawn, t);
      else agent.animTicks += 1;
      return;
    case 'post':
      if (misplaced(ctx, pool.graph, agent, spawn)) duty(ctx, pool, agent, spawn, t);
      else if (a.anim !== postAnim(ctx)) setActivity(agent, { kind: 'post', anim: postAnim(ctx) });
      else agent.animTicks += 1;
      return;
    default:
      if (misplaced(ctx, pool.graph, agent, spawn)) duty(ctx, pool, agent, spawn, t);
      else agent.animTicks += 1;
  }
}

/**
 * Puts a Cossack where the hour finds him: in the ranks, at the stand, at his post, by the fire, at a haunt (part way
 * through his idle there) or indoors; one the army does not have is absent.
 */
function placeCossack(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CossackSpawn, t: number): void {
  if (!enlisted(ctx, agent)) {
    setActivity(agent, { kind: 'absent' });
    return;
  }
  const goal = cossackGoal(ctx, pool.graph, spawn);
  if (goal !== 'haunt') {
    atNode(pool.graph, agent, goal.at, goal.dx);
    cossackArrive(ctx, pool, agent, spawn, goal.then, t);
    return;
  }
  const at = pick(agent, openOf(ctx, pool.graph, spawn.duty === 'rank' || spawn.duty === 'free' ? spawn.haunts : []));
  if (at === undefined) {
    rest(agent, span(agent, COSSACK_DAY.hauntS));
    return;
  }
  atNode(pool.graph, agent, at, agent.offset);
  cossackArrive(ctx, pool, agent, spawn, 'haunt', t);
  const a = agent.activity;
  if (a.kind === 'rest') a.ticksLeft = Math.floor(roll(agent) * a.ticksLeft);
}

// ── food carts (M2-20) ───────────────────────────────────────────────────────────────────────────────────────────

/** Ticks between departures for `ctx` (null: no food, no carts; no game: the busiest). */
function cartPeriodTicks(ctx: AgentContext): number | null {
  const s = ctx.cartPeriodS === undefined ? CART_PERIOD.minS : ctx.cartPeriodS;
  return s === null ? null : Math.max(1, Math.round(s * TICK_HZ));
}

/**
 * The timetable at tick `t`: when a departure is due, the first cart waiting in its depot from the one whose turn it
 * is (round the pool's carts, so never more out than the pool has: ≤ the budget) sets off, the turn passes to the
 * cart after it and the next departure is one period on. None waiting: it waits. No food: nothing leaves.
 */
function dispatch(ctx: AgentContext, pool: AgentPool, carts: number, t: number): void {
  const p = cartPeriodTicks(ctx);
  const sched = pool.carts;
  if (p === null || carts === 0) return;
  sched.next ??= t;
  if (t < sched.next) return;
  for (let k = 0; k < carts; k++) {
    const want = (sched.turn + k) % carts;
    let index = 0;
    for (const agent of pool.agents) {
      if (agent.spawn.routine !== 'cart') continue;
      if (index++ !== want) continue;
      if (agent.activity.kind !== 'depot') break;
      setOut(ctx, pool, agent, agent.spawn, t);
      sched.turn = (want + 1) % carts;
      sched.next = t + p;
      return;
    }
  }
}

/** Carts in the pool (the timetable goes round them). */
function cartCount(pool: AgentPool): number {
  let n = 0;
  for (const agent of pool.agents) if (agent.spawn.routine === 'cart') n += 1;
  return n;
}

/** One tick of the carts, all together (they share the timetable): departures first, then each cart's step. */
function cartsTick(ctx: AgentContext, pool: AgentPool, carts: number, t: number): void {
  dispatch(ctx, pool, carts, t);
  for (const agent of pool.agents) if (agent.spawn.routine === 'cart') tick(ctx, pool, agent, t);
}

/** Sets off along `path`; homeward from its second node (it stands beside the gate: never a step toward it). */
function drive(
  ctx: AgentContext,
  pool: AgentPool,
  agent: Agent,
  path: readonly string[] | null,
  then: Errand,
  dx: number,
  t: number,
): void {
  if (!path) {
    setActivity(agent, { kind: 'depot' });
    return;
  }
  const next = then === 'depot' && path.length > 1 ? 1 : 0;
  setActivity(agent, { kind: 'walk', path, next, then, dx, gait: 'walk' });
  walk(ctx, pool, agent, t);
}

/** Out of the depot, full, toward the gate: it stops `CART_TRIP.reach` px short of it, so the oxen never pass it. */
function setOut(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CartSpawn, t: number): void {
  atNode(pool.graph, agent, spawn.depot.at, spawn.depot.dx);
  const path = findPath(pool.graph, spawn.depot.at, spawn.gate, 'cart', (n) => nodeOpen(ctx, n));
  drive(ctx, pool, agent, path, 'unload', -CART_TRIP.reach, t);
}

/** Back west, empty, to the depot beyond the world's edge. */
function homeward(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CartSpawn, t: number): void {
  const path = findPath(pool.graph, agent.at, spawn.depot.at, 'cart', (n) => nodeOpen(ctx, n));
  drive(ctx, pool, agent, path, 'depot', spawn.depot.dx, t);
}

function cartArrive(agent: Agent, then: Errand): void {
  setActivity(
    agent,
    then === 'unload' ? { kind: 'unload', ticksLeft: span(agent, CART_TRIP.unloadS) } : { kind: 'depot' },
  );
}

function cartTick(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: CartSpawn, t: number): void {
  const a = agent.activity;
  switch (a.kind) {
    case 'depot':
      // Waits for its turn (`dispatch`).
      return;
    case 'walk':
      walk(ctx, pool, agent, t);
      return;
    case 'unload':
    case 'turn':
      if (a.ticksLeft > 0) {
        a.ticksLeft -= 1;
        agent.animTicks += 1;
      } else if (a.kind === 'unload') {
        setActivity(agent, { kind: 'turn', ticksLeft: Math.round(CART_TRIP.turnS * TICK_HZ) });
      } else {
        homeward(ctx, pool, agent, spawn, t);
      }
      return;
    default:
      setActivity(agent, { kind: 'depot' });
  }
}

/** Whether a cart is loaded now (on the way to the gate, or unloading there). */
const cartFull = (a: Activity): boolean => a.kind === 'unload' || (a.kind === 'walk' && a.then === 'unload');

// ── wanderers ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A wanderer picks its next open goal and starts toward it (this tick); rests again when none is open. */
function depart(ctx: AgentContext, pool: AgentPool, agent: Agent, t: number): void {
  const { goals } = agent;
  const { graph } = pool;
  let target: string | undefined;
  if (agent.spawn.routine === 'wander' && agent.spawn.order === 'cycle') {
    for (let tries = 0; tries < goals.length && target === undefined; tries++) {
      agent.goal = (agent.goal + 1) % goals.length;
      const g = goals[agent.goal];
      if (g !== undefined && nodeOpen(ctx, nodeOf(graph, g))) target = g;
    }
  } else {
    target = pick(
      agent,
      openOf(ctx, graph, goals).filter((g) => g !== agent.at),
    );
  }
  if (target === undefined || target === agent.at) {
    rest(agent, restTicks(agent.spawn));
    return;
  }
  goTo(ctx, pool, agent, target, 'rest', 0, t);
}

function wanderTick(ctx: AgentContext, pool: AgentPool, agent: Agent, t: number): void {
  if (household(ctx, pool, agent, t)) return;
  const a = agent.activity;
  const spawn = agent.spawn;
  const door = spawn.routine === 'wander' && !workingHours(ctx.minutes) ? spawn.indoors : undefined;
  if (a.kind === 'indoors') {
    if (door === undefined) rest(agent, restTicks(spawn));
    else agent.animTicks += 1;
  } else if (door !== undefined && !(a.kind === 'walk' && a.then === 'indoors')) {
    // After hours a wanderer with a door goes in (few walkers at night, art-director M2-18).
    goTo(ctx, pool, agent, door, 'indoors', 0, t);
  } else if (a.kind === 'walk') {
    walk(ctx, pool, agent, t);
  } else if (a.kind === 'rest' && a.ticksLeft <= 0) {
    depart(ctx, pool, agent, t);
  } else {
    if (a.kind === 'rest') a.ticksLeft -= 1;
    agent.animTicks += 1;
  }
}

// ── visitors (M2-21) ─────────────────────────────────────────────────────────────────────────────────────────────

const AWAY: Activity = { kind: 'away' };
const VISIT_IN: Activity = { kind: 'visit', anim: 'walk', out: false };
const VISIT_OUT: Activity = { kind: 'visit', anim: 'walk', out: true };
const STAY: Readonly<Record<VisitorSpawn['stay'], Activity>> = {
  idle: { kind: 'visit', anim: 'idle', out: false },
  play: { kind: 'visit', anim: 'play', out: false },
};

/**
 * The way in for a visit: from the entry beyond the world's edge to the first of the spawn's spots that is open (its
 * building stands) and reachable for a visitor; `null` when none is (content keeps an always-open last spot).
 */
function visitRoute(ctx: AgentContext, graph: PathGraph, spawn: VisitorSpawn): VisitRoute | null {
  for (const spot of spawn.spots) {
    const path = findPath(graph, spawn.entry.at, spot.at, 'visitor', (n) => nodeOpen(ctx, n));
    if (!path) continue;
    const entry = nodeOf(graph, spawn.entry.at);
    const xs = [entry.x + spawn.entry.dx];
    const ys = [entry.ground];
    for (const id of path) {
      const n = nodeOf(graph, id);
      xs.push(n.x);
      ys.push(n.ground);
    }
    xs.push((xs[xs.length - 1] ?? 0) + spot.dx);
    ys.push(ys[ys.length - 1] ?? 0);
    const along = [0];
    for (let i = 1; i < xs.length; i++)
      along.push((along[i - 1] ?? 0) + Math.hypot((xs[i] ?? 0) - (xs[i - 1] ?? 0), (ys[i] ?? 0) - (ys[i - 1] ?? 0)));
    return { xs, ys, along, facing: spot.facing };
  }
  return null;
}

/** Puts `agent` `d` px along `route`, facing the way it walks (`back`: toward the entry). */
function alongRoute(agent: Agent, route: VisitRoute, d: number, back: boolean): void {
  const last = route.xs.length - 1;
  let i = 1;
  while (i < last && (route.along[i] ?? 0) < d) i++;
  const a0 = route.along[i - 1] ?? 0;
  const len = (route.along[i] ?? 0) - a0;
  const k = len > 0 ? Math.min(1, Math.max(0, (d - a0) / len)) : 1;
  const x0 = route.xs[i - 1] ?? 0;
  const y0 = route.ys[i - 1] ?? 0;
  const dx = (route.xs[i] ?? 0) - x0;
  agent.x = x0 + k * dx;
  agent.y = y0 + k * ((route.ys[i] ?? 0) - y0);
  if (dx !== 0) agent.facing = dx > 0 !== back ? 1 : -1;
}

/** The route's length in px. */
const routeLength = (route: VisitRoute): number => route.along[route.along.length - 1] ?? 0;

/**
 * A visitor this frame (M2-21), from the visit alone: away unless the timetable's visit is its own; else walking in
 * for the time its route takes at its speed, staying at the spot, and walking the route back out over the visit's last
 * stretch. The same visit time always gives the same pose. Shared activity objects: nothing is allocated but the
 * route, once per visit.
 * Day only: a visit is taken up only when first seen in the visitors' hours (`visitHours`, shared with the core's tap,
 * M6-08) — a visit the timetable has at night stays out of sight — and one taken up runs to its end whatever the hour,
 * so nobody vanishes mid-walk at dusk (the timetable is hour-blind; the tap checks the hours itself, `visibleVisit`).
 */
function visitorStep(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: VisitorSpawn): void {
  const v = ctx.visit;
  if (!v || v.visitor !== spawn.visitor || v.elapsedS >= v.durationS) {
    agent.activity = AWAY;
    return;
  }
  if (agent.routeSlot !== v.slot) {
    // The hero who stayed in this visitor's place (M4-15): no new visit while he is there.
    if (!visitHours(ctx.minutes) || (spawn.hero !== undefined && heroHere(ctx, spawn.hero))) {
      agent.activity = AWAY;
      return;
    }
    agent.routeSlot = v.slot;
    agent.route = visitRoute(ctx, pool.graph, spawn);
  }
  const route = agent.route;
  if (!route) {
    agent.activity = AWAY;
    return;
  }
  const length = routeLength(route);
  const walkS = length / spawn.speed;
  const e = Math.max(0, v.elapsedS);
  const leaveS = v.durationS - walkS;
  if (e < walkS && e < leaveS) {
    agent.activity = VISIT_IN;
    alongRoute(agent, route, e * spawn.speed, false);
    agent.animTicks = Math.round(e * TICK_HZ);
  } else if (e < leaveS) {
    agent.activity = STAY[spawn.stay];
    agent.x = route.xs[route.xs.length - 1] ?? agent.x;
    agent.y = route.ys[route.ys.length - 1] ?? agent.y;
    agent.facing = route.facing;
    agent.animTicks = Math.round((e - walkS) * TICK_HZ);
  } else {
    agent.activity = VISIT_OUT;
    alongRoute(agent, route, Math.max(0, length - (e - leaveS) * spawn.speed), true);
    agent.animTicks = Math.round((e - leaveS) * TICK_HZ);
  }
}

// ── heroes (M4-15) ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Whether `hero` has come (the scene says so); no game, no heroes. */
const heroHere = (ctx: AgentContext, hero: HeroId): boolean => ctx.heroes?.[hero].present === true;

/** The place the hour sends a hero to: his night place outside the Cossacks' hours. */
const heroPlace = (ctx: AgentContext, spawn: HeroSpawn): HeroSpawn['day'] =>
  cossackHours(ctx.minutes) ? spawn.day : spawn.night;

/** Whether the visitor `hero` replaces is in the village now, on a visit taken up before he came. */
const replacedVisiting = (pool: AgentPool, hero: HeroId): boolean =>
  pool.agents.some((a) => a.spawn.routine === 'visitor' && a.spawn.hero === hero && a.activity.kind === 'visit');

/** Px beside the hour's place: aside by day while the visitor he replaces still finishes a visit (looked up then). */
const heroDx = (ctx: AgentContext, pool: AgentPool, spawn: HeroSpawn): number => {
  const place = heroPlace(ctx, spawn);
  return place === spawn.day && spawn.aside !== undefined && replacedVisiting(pool, spawn.hero)
    ? spawn.aside
    : place.dx;
};

/** Settles a hero at the hour's place, facing its way, in its pose. */
function heroSettle(ctx: AgentContext, agent: Agent, spawn: HeroSpawn): void {
  const place = heroPlace(ctx, spawn);
  agent.facing = place.facing;
  setActivity(agent, { kind: 'hero', anim: place.anim, night: place === spawn.night });
}

/** Off to the hour's place (this tick); a pause when he cannot get there. */
function heroGo(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: HeroSpawn, t: number): void {
  goTo(ctx, pool, agent, heroPlace(ctx, spawn).at, 'hero', heroDx(ctx, pool, spawn), t);
}

/** At the end of his walk: settled when it ended at the hour's place, else (the hour turned meanwhile) off again. */
function heroArrive(ctx: AgentContext, agent: Agent, spawn: HeroSpawn): void {
  if (agent.at === heroPlace(ctx, spawn).at) heroSettle(ctx, agent, spawn);
  else rest(agent, 1);
}

/** Puts a hero at the hour's place (one who came in an absence, or before the pool was made). */
function placeHero(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: HeroSpawn): void {
  atNode(pool.graph, agent, heroPlace(ctx, spawn).at, heroDx(ctx, pool, spawn));
  heroSettle(ctx, agent, spawn);
}

/**
 * One tick of a hero: absent until he has come; then, if he came live, out of his door and off to his place, else
 * straight there; at the turn of the hour he walks to his other place. Gone from the state (a reset): gone at once.
 */
function heroTick(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: HeroSpawn, t: number): void {
  const a = agent.activity;
  if (!heroHere(ctx, spawn.hero)) {
    if (a.kind !== 'absent') setActivity(agent, { kind: 'absent' });
    return;
  }
  switch (a.kind) {
    case 'absent':
      if (ctx.heroes?.[spawn.hero].live === true) {
        atNode(pool.graph, agent, spawn.home, 0);
        heroGo(ctx, pool, agent, spawn, t);
      } else placeHero(ctx, pool, agent, spawn);
      return;
    case 'walk':
      walk(ctx, pool, agent, t);
      return;
    case 'rest':
      if (a.ticksLeft <= 0) heroGo(ctx, pool, agent, spawn, t);
      else {
        a.ticksLeft -= 1;
        agent.animTicks += 1;
      }
      return;
    case 'hero':
      if (a.night === cossackHours(ctx.minutes)) heroGo(ctx, pool, agent, spawn, t);
      else agent.animTicks += 1;
      return;
    default:
      heroGo(ctx, pool, agent, spawn, t);
  }
}

/** One tick of `agent`; `t` = the pool's clock at this tick (the drill). */
function tick(ctx: AgentContext, pool: AgentPool, agent: Agent, t: number): void {
  // A raid squad's man steps with his squad (`squadsTick`), tick by tick with the others.
  if (agent.squad >= 0) return;
  const spawn = agent.spawn;
  if (spawn.routine === 'villager') villagerTick(ctx, pool, agent, spawn, t);
  else if (spawn.routine === 'cart') cartTick(ctx, pool, agent, spawn, t);
  else if (spawn.routine === 'cossack') cossackTick(ctx, pool, agent, spawn, t);
  else if (spawn.routine === 'visitor') visitorStep(ctx, pool, agent, spawn);
  else if (spawn.routine === 'hero') heroTick(ctx, pool, agent, spawn, t);
  else wanderTick(ctx, pool, agent, t);
}

// -- builders (M2-29 D) --------------------------------------------------------------------------------------------

/**
 * Whether `agent` may be sent to build: a man of the household on the scene, not building already. Builders always come
 * (owner 2026-11-23): at night too, out of his door.
 */
function free(ctx: AgentContext, agent: Agent): boolean {
  const a = agent.activity;
  return (
    agent.spawn.routine === 'villager' &&
    agent.sprite.startsWith('selianyn') &&
    agent.crew === null &&
    agent.cheer === null &&
    settled(ctx, agent) &&
    a.kind !== 'absent' &&
    !(a.kind === 'walk' && a.then === 'leave')
  );
}

/** The node nearest `site` a villager may stand at (open, within `BUILDERS.reachPx`), or undefined. */
function siteNode(ctx: AgentContext, graph: PathGraph, site: BuildSite): PathNode | undefined {
  let best: PathNode | undefined;
  let bestD: number = BUILDERS.reachPx;
  for (const n of graph.nodes) {
    if (!mayEnter(n, 'villager') || !nodeOpen(ctx, n)) continue;
    const d = Math.hypot(n.x - site.x, n.ground - site.ground);
    if (d <= bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/**
 * Px `agent` walks to stand at `x` by node `to`: back to the node it last reached, then the path `goTo` takes (straight
 * between nodes); Infinity when it cannot get there.
 */
function routePx(ctx: AgentContext, graph: PathGraph, agent: Agent, to: string, x: number): number {
  const path = findPath(graph, agent.at, to, agent.role, (n) => nodeOpen(ctx, n));
  if (!path) return Infinity;
  let px = 0;
  let from = { x: agent.x, ground: agent.y };
  for (const id of path) {
    const n = nodeOf(graph, id);
    px += Math.hypot(n.x - from.x, n.ground - from.ground);
    from = n;
  }
  return px + Math.abs(x - from.x);
}

const NO_BUILDS: readonly BuildSite[] = [];

/** Whether `node` belongs to a building whose scaffold stands now (no work there until it comes down). */
function underScaffold(ctx: AgentContext, node: PathNode): boolean {
  return node.building !== undefined && standing(ctx.builds ?? NO_BUILDS, node.building);
}

/** Whether `building` has a scaffold in `sites` (a plain loop: this runs every frame). */
function standing(sites: readonly BuildSite[], building: NodeBuilding): boolean {
  for (const s of sites) if (s.building === building) return true;
  return false;
}

/**
 * Sends builders to each new scaffold of `ctx.builds` (between steps, so every agent sees the same pool; the driver also
 * calls it on a frame that steps no tick, so a new scaffold never reads `none` for a frame): the free men nearest the
 * site by their route (then id), however far (owner 2026-11-23), one per `BUILDERS.slots[size]`, each to his slot
 * before the posts, facing in. Builders of a scaffold that came down are released (their next tick takes up the day
 * again; one still walking turns back). No scaffold and no crew: nothing to do, nothing allocated.
 */
export function assignCrews(ctx: AgentContext, pool: AgentPool): void {
  const sites = ctx.builds ?? NO_BUILDS;
  if (sites.length === 0 && pool.crews.size === 0) return;
  // Deleting the entry being visited is safe in a Map's iteration.
  for (const building of pool.crews.keys()) if (!standing(sites, building)) pool.crews.delete(building);
  for (const agent of pool.agents) if (agent.crew && !pool.crews.has(agent.crew.building)) agent.crew = null;
  for (const site of sites) {
    if (pool.crews.has(site.building)) continue;
    // Once per scaffold: the allocations below are not per frame.
    const node = siteNode(ctx, pool.graph, site);
    const slots = BUILDERS.slots[site.size];
    const men = node
      ? pool.agents
          .filter((a) => free(ctx, a))
          .map((a) => ({ a, px: routePx(ctx, pool.graph, a, node.id, site.x) }))
          .filter((m) => m.px < Infinity)
          .sort((m, n) => m.px - n.px || m.a.id - n.a.id)
          .slice(0, slots.length)
          .map((m) => m.a)
      : [];
    men.forEach((agent, k) => {
      const offset = slots[k] ?? 0;
      if (node)
        agent.crew = {
          building: site.building,
          at: node.id,
          dx: site.x + offset - node.x,
          facing: offset > 0 ? -1 : 1,
        };
    });
    pool.crews.set(
      site.building,
      men.map((a) => a.id),
    );
  }
}

/**
 * The builders of `building`'s scaffold (M2-29 D): `none` (no scaffold, or no man to come - it starts at once),
 * `coming` (on their way) or `ready` (one of them is hammering: the stages start, art-director).
 */
export function crewState(pool: AgentPool, building: NodeBuilding): 'none' | 'coming' | 'ready' {
  const ids = pool.crews.get(building);
  if (!ids || ids.length === 0) return 'none';
  for (const a of pool.agents) if (a.activity.kind === 'build' && ids.includes(a.id)) return 'ready';
  return 'coming';
}

/**
 * Whether chat spot `node` is among a crew's builders now (within `BUILDERS.clearPx` of a builder's slot): closed while
 * they are there, so passers-by do not stand among them (art-director). Crews change only between steps, so every agent
 * reads the same.
 */
function crowded(pool: AgentPool, node: PathNode): boolean {
  if (pool.crews.size === 0) return false;
  for (const b of pool.agents) {
    if (!b.crew) continue;
    const at = nodeOf(pool.graph, b.crew.at);
    if (Math.hypot(at.x + b.crew.dx - node.x, at.ground - node.ground) <= BUILDERS.clearPx) return true;
  }
  return false;
}

// ── raid squads (M3-14) ─────────────────────────────────────────────────────────────────────────────────────────────

const SQUAD_TICKS = {
  muster: Math.round(RAID_SQUAD.musterS * TICK_HZ),
  halt: Math.round(RAID_SQUAD.haltS * TICK_HZ),
} as const;
const NO_RAIDS: readonly SquadScene[] = [];
const HOME_SCENE: SquadScene = { state: 'idle', live: false };
const MARCH: Activity = { kind: 'march' };
const HALT: Activity = { kind: 'halt' };

/** A polyline through `points` (made once per land). */
function lineOf(points: readonly (readonly [number, number])[]): Line {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const along = [0];
  for (let i = 1; i < xs.length; i++)
    along.push((along[i - 1] ?? 0) + Math.hypot((xs[i] ?? 0) - (xs[i - 1] ?? 0), (ys[i] ?? 0) - (ys[i - 1] ?? 0)));
  return { xs, ys, along };
}

const lineLength = (line: Line): number => line.along[line.along.length - 1] ?? 0;

/** The squads' lines from a land's route (world px from its graph). */
export function squadLines(graph: PathGraph, route: RaidRoute): SquadLines {
  const at = (id: string, dx = 0): [number, number] => {
    const n = nodeOf(graph, id);
    return [n.x + dx, n.ground];
  };
  const muster = at(route.muster);
  const musterAt = (RAID_SQUAD.men + 1) * RAID_SQUAD.gapPx;
  const out = lineOf([[muster[0] - musterAt, muster[1]], muster, at(route.foot), at(route.gate)]);
  const ins = route.chests.map((c) => {
    const chest = at(c.at, c.dx);
    return lineOf([at(route.gate), at(route.foot), chest, [chest[0] + c.facing * RAID_SQUAD.haltRunPx, chest[1]]]);
  });
  return {
    out,
    musterAt,
    ins,
    chestAt: ins.map((l) => l.along[2] ?? 0),
    inFacing: route.chests.map((c) => c.facing),
    route,
  };
}

/** Scratch points (the frame path allocates nothing). */
const P0 = { x: 0, y: 0 };
const P1 = { x: 0, y: 0 };
const BESIDE = { x: 0, y: 0 };

/** The point `d` px along `line` (clamped to it), into `out`. */
function pointAt(line: Line, d: number, out: { x: number; y: number }): void {
  const last = line.xs.length - 1;
  let i = 1;
  while (i < last && (line.along[i] ?? 0) < d) i++;
  const a0 = line.along[i - 1] ?? 0;
  const len = (line.along[i] ?? 0) - a0;
  const k = len > 0 ? Math.min(1, Math.max(0, (d - a0) / len)) : 1;
  const x0 = line.xs[i - 1] ?? 0;
  const y0 = line.ys[i - 1] ?? 0;
  out.x = x0 + k * ((line.xs[i] ?? 0) - x0);
  out.y = y0 + k * ((line.ys[i] ?? 0) - y0);
}

/**
 * The otaman's place off the bearer's at `d` px along `line` (into `BESIDE`): `RAID_SQUAD.otaman.ahead` px along the
 * way and `sidePx` to its side (`sideRows` rows across a level stretch) — turned by `side` (the line's halt facing) so
 * that on the level muster and halt lines he stands toward the viewer, on the trail beside the bearer (art-director
 * M3-14: never a place ahead). The way's direction is taken over ±`otaman.smoothPx`, so it turns smoothly at corners.
 */
function beside(line: Line, d: number, side: 1 | -1): { readonly x: number; readonly y: number } {
  const o = RAID_SQUAD.otaman;
  pointAt(line, d - o.smoothPx, P0);
  pointAt(line, d + o.smoothPx, P1);
  const len = Math.hypot(P1.x - P0.x, P1.y - P0.y) || 1;
  const ux = (P1.x - P0.x) / len;
  const uy = (P1.y - P0.y) / len;
  BESIDE.x = ux * o.ahead - side * uy * o.sidePx;
  BESIDE.y = uy * o.ahead + side * ux * o.sideRows;
  return BESIDE;
}

/**
 * Puts `agent` `d` px along `line` (clamped to it) — the otaman beside the bearer's place when `side` is given (the
 * line's halt facing) — facing along a segment that runs more across than up (the climb up the trail keeps the facing
 * it had).
 */
function onLine(agent: Agent, line: Line, d: number, side: 1 | -1 | null): void {
  const last = line.xs.length - 1;
  let i = 1;
  while (i < last && (line.along[i] ?? 0) < d) i++;
  const a0 = line.along[i - 1] ?? 0;
  const len = (line.along[i] ?? 0) - a0;
  const k = len > 0 ? Math.min(1, Math.max(0, (d - a0) / len)) : 1;
  const x0 = line.xs[i - 1] ?? 0;
  const y0 = line.ys[i - 1] ?? 0;
  const sx = (line.xs[i] ?? 0) - x0;
  const sy = (line.ys[i] ?? 0) - y0;
  if (Math.abs(sx) > Math.abs(sy)) agent.facing = sx > 0 ? 1 : -1;
  agent.x = x0 + k * sx;
  agent.y = y0 + k * sy;
  if (side === null) return;
  const off = beside(line, d, side);
  agent.x += off.x;
  agent.y += off.y;
}

/** Opacity `rem` px short of the gate's passage: whole, then two steps, then gone. */
function fadeAt(rem: number): number {
  if (rem <= 0) return 0;
  if (rem < RAID_SQUAD.fadePx[1]) return RAID_SQUAD.fadeAlpha[1];
  if (rem < RAID_SQUAD.fadePx[0]) return RAID_SQUAD.fadeAlpha[0];
  return 1;
}

/**
 * The squad's `k`-th man, the otaman after them (`k` = the men's count): loop `k` from 0 to `members.length` — a plain
 * loop, since this runs every tick.
 */
const memberAt = (pool: AgentPool, sq: Squad, k: number): Agent | undefined =>
  pool.agents[k < sq.members.length ? (sq.members[k] ?? -1) : sq.otaman];

/**
 * Px behind the bearer of the man at `file` on the way home (the otaman, −1, walks with the bearer): a gap each; the
 * carriers (the last two, one figure) `carry.leadPx` behind the man before them.
 */
function inOffset(sq: Squad, file: number): number {
  const n = sq.members.length;
  if (!sq.carriers || file < n - 2) return Math.max(0, file) * RAID_SQUAD.gapPx;
  return (n - 3) * RAID_SQUAD.gapPx + RAID_SQUAD.carry.leadPx;
}

/** Ticks from the squad's return until the column halts — the carriers on the chest spot (everyone stops at once). */
const haltTicks = (lines: SquadLines, sq: Squad, slot: number): number => {
  const lead = inOffset(sq, sq.members.length - 1) + (sq.carriers ? 0 : RAID_SQUAD.gapPx);
  return Math.ceil((((lines.chestAt[slot] ?? 0) + lead) / RAID_SQUAD.speed) * TICK_HZ);
};

/** Whether `agent` may march with a squad: a rank or free Cossack the army has, in no squad, not leaving the army. */
function recruit(ctx: AgentContext, agent: Agent): boolean {
  const s = agent.spawn;
  const a = agent.activity;
  return (
    s.routine === 'cossack' &&
    (s.duty === 'rank' || s.duty === 'free') &&
    agent.squad < 0 &&
    enlisted(ctx, agent) &&
    a.kind !== 'absent' &&
    !(a.kind === 'walk' && a.then === 'leave')
  );
}

/**
 * Picks a squad from the Cossacks on the scene (never more): the last enlisted first (the drill's rear empties, its
 * front stays), at most `RAID_SQUAD.men` and at most half of those left (plan R3), and the otaman with the first.
 * Once per raid start: the allocations here are not per tick.
 */
function enlistSquad(ctx: AgentContext, pool: AgentPool, sq: Squad, slot: number): void {
  const can: number[] = [];
  for (let i = pool.agents.length - 1; i >= 0; i--) {
    const a = pool.agents[i];
    if (a && recruit(ctx, a)) can.push(i);
  }
  sq.members = can.slice(0, Math.min(RAID_SQUAD.men, Math.floor(can.length / 2)));
  sq.carriers = sq.members.length >= 3;
  sq.otaman =
    slot === 0
      ? pool.agents.findIndex(
          (a) =>
            a.spawn.routine === 'cossack' &&
            a.spawn.duty === 'otaman' &&
            a.squad < 0 &&
            enlisted(ctx, a) &&
            a.activity.kind !== 'absent',
        )
      : -1;
  sq.members.forEach((i, k) => {
    const a = pool.agents[i];
    if (!a) return;
    a.squad = slot;
    a.file = k;
  });
  const o = pool.agents[sq.otaman];
  if (o) {
    o.squad = slot;
    o.file = -1;
  }
}

/**
 * Lets a squad go: each man takes up his duty — straight where the hour wants him if he was out of sight (no parade,
 * or the scene was replaced), else from where he stands (`at`: the route node he is by).
 */
function disband(ctx: AgentContext, pool: AgentPool, sq: Squad, at: string, t: number): void {
  for (let k = 0; k <= sq.members.length; k++) {
    const a = memberAt(pool, sq, k);
    if (!a) continue;
    // Out of sight or fading in the passage: straight to his duty (never popping back to full in the gate).
    const gone = a.activity.kind === 'away' || a.alpha < 1;
    a.squad = -1;
    a.file = -1;
    a.alpha = 1;
    if (a.spawn.routine !== 'cossack') continue;
    if (gone) placeCossack(ctx, pool, a, a.spawn, t);
    else {
      a.at = at;
      rest(a, 0);
    }
  }
  sq.members = [];
  sq.otaman = -1;
  sq.carriers = false;
  sq.phase = 'home';
  sq.t0 = -1;
}

/**
 * The villagers nearest the Sich's threshold by their route (village bodies of the household on the scene, not
 * building), one per `RAID_SQUAD.cheer.spots`, go and greet the squad there (once per live return: the allocations
 * here are not per tick).
 */
function callCheer(ctx: AgentContext, pool: AgentPool, lines: SquadLines): void {
  const node = nodeOf(pool.graph, lines.route.cheer);
  const spots = RAID_SQUAD.cheer.spots;
  pool.agents
    .filter(
      (a) =>
        a.spawn.routine === 'villager' &&
        a.crew === null &&
        a.cheer === null &&
        settled(ctx, a) &&
        a.activity.kind !== 'absent' &&
        a.activity.kind !== 'indoors' &&
        a.activity.kind !== 'night' &&
        !(a.activity.kind === 'walk' && a.activity.then === 'leave'),
    )
    .map((a) => ({ a, px: routePx(ctx, pool.graph, a, node.id, node.x) }))
    .filter((m) => m.px < Infinity)
    .sort((m, n) => m.px - n.px || m.a.id - n.a.id)
    .slice(0, spots.length)
    .forEach((m, k) => {
      const spot = spots[k];
      if (spot) m.a.cheer = spot;
    });
}

/** A villager greeting a squad: to the threshold, cheer (or stand) a while, then back to its day. */
function greet(ctx: AgentContext, pool: AgentPool, agent: Agent, spawn: VillagerSpawn, dx: number, t: number): void {
  const a = agent.activity;
  if (a.kind === 'cheer') {
    if (a.ticksLeft > 0) {
      a.ticksLeft -= 1;
      agent.animTicks += 1;
    } else {
      agent.cheer = null;
      plan(ctx, pool, agent, spawn, t);
    }
  } else if (a.kind === 'walk' && a.then === 'cheer') walk(ctx, pool, agent, t);
  else if (pool.lines) goTo(ctx, pool, agent, pool.lines.route.cheer, 'cheer', dx, t);
  else agent.cheer = null;
}

/**
 * Follows the raid slots of `ctx` (between steps, so every agent sees the same squads): a slot whose state changed
 * since the pool last looked starts its squad's march when the change was live, else puts the squad where the state
 * says at once — away out of sight, home at their duties, the chest on the maidan (Q14). `snap` (the pool's creation)
 * never marches. Nothing is allocated unless a slot changed.
 */
function syncSquads(ctx: AgentContext, pool: AgentPool, t: number, snap: boolean): boolean {
  const lines = pool.lines;
  if (!lines) return false;
  const scenes = ctx.raids ?? NO_RAIDS;
  let changed = false;
  for (let slot = 0; slot < pool.squads.length; slot++) {
    const sq = pool.squads[slot];
    const scene = scenes[slot] ?? HOME_SCENE;
    if (!sq || scene.state === sq.seen) continue;
    changed = true;
    sq.seen = scene.state;
    const live = scene.live && !snap;
    const chestAt = lines.route.chests[slot]?.at ?? lines.route.muster;
    if (scene.state === 'idle') {
      // Claimed: the chest goes; a parade on its way in finishes (and sets no chest down) — unless the state was
      // replaced (a load, a reset: not live), which ends it at once.
      sq.chest = false;
      if (!(live && (sq.phase === 'in' || sq.phase === 'halt')))
        disband(ctx, pool, sq, sq.phase === 'halt' ? chestAt : lines.route.muster, t);
    } else if (scene.state === 'away') {
      sq.chest = false;
      if (sq.phase !== 'home') disband(ctx, pool, sq, sq.phase === 'halt' ? chestAt : lines.route.muster, t);
      enlistSquad(ctx, pool, sq, slot);
      sq.phase = live ? 'muster' : 'away';
      sq.t0 = -1;
      if (!live)
        for (let k = 0; k <= sq.members.length; k++) {
          const a = memberAt(pool, sq, k);
          if (a) setActivity(a, AWAY);
        }
    } else if (live && sq.phase === 'away' && sq.members.length > 0) {
      sq.phase = 'in';
      sq.t0 = t;
      for (let k = 0; k <= sq.members.length; k++) {
        const a = memberAt(pool, sq, k);
        if (!a) continue;
        a.alpha = 0;
        a.facing = lines.inFacing[slot] ?? 1;
        setActivity(a, MARCH);
      }
      callCheer(ctx, pool, lines);
    } else {
      sq.chest = true;
      disband(ctx, pool, sq, lines.route.muster, t);
    }
  }
  return changed;
}

/**
 * Applies a change of the raid slots on a frame that steps no tick (the driver: a frozen clock's later frames — a claim
 * under `?freeze` still takes its chest away); whether anything changed (the poses need writing again).
 */
export const syncRaids = (ctx: AgentContext, pool: AgentPool): boolean => syncSquads(ctx, pool, pool.ticks, false);

/** One tick of a mustering squad: each man to his place in the file (the otaman beside the bearer), then off. */
function musterTick(ctx: AgentContext, pool: AgentPool, lines: SquadLines, sq: Squad, t: number): void {
  let ready = true;
  for (let k = 0; k <= sq.members.length; k++) {
    const a = memberAt(pool, sq, k);
    if (!a) continue;
    const act = a.activity;
    if (act.kind === 'muster') {
      a.animTicks += 1;
      continue;
    }
    ready = false;
    if (act.kind === 'walk' && act.then === 'muster') {
      walk(ctx, pool, a, t);
      continue;
    }
    // Once per man (then he walks): the path is not per tick. The otaman's place is beside the bearer's, where the
    // march will put him at the start.
    const off = a.file < 0 ? beside(lines.out, lines.musterAt, 1) : null;
    const dx = off ? off.x : -a.file * RAID_SQUAD.gapPx;
    const dy = off ? off.y : 0;
    const path = findPath(pool.graph, a.at, lines.route.muster, a.role, (n) => nodeOpen(ctx, n));
    if (!path) {
      // No way there (a closed node between): put in his place at once, rather than searching again every tick.
      atNode(pool.graph, a, lines.route.muster, dx);
      a.y += dy;
      a.facing = 1;
      setActivity(a, { kind: 'muster' });
      continue;
    }
    setActivity(a, {
      kind: 'walk',
      path,
      next: 0,
      then: 'muster',
      dx,
      dy,
      gait: 'march',
    });
    walk(ctx, pool, a, t);
  }
  if (!ready) return;
  if (sq.t0 < 0) sq.t0 = t + SQUAD_TICKS.muster;
  else if (t >= sq.t0) sq.phase = 'out';
}

/** One tick of a squad marching out: each man `speed` px further along, fading in the passage, then away. */
function outTick(pool: AgentPool, lines: SquadLines, sq: Squad, t: number): void {
  const e = t - sq.t0;
  const run = (RAID_SQUAD.speed * e) / TICK_HZ;
  const end = lineLength(lines.out);
  let gone = true;
  for (let k = 0; k <= sq.members.length; k++) {
    const a = memberAt(pool, sq, k);
    if (!a || a.activity.kind === 'away') continue;
    const d = lines.musterAt - Math.max(0, a.file) * RAID_SQUAD.gapPx + run;
    // The otaman walks `ahead` px on of the bearer's place: he is gone that much sooner (never past the passage).
    a.alpha = fadeAt(end - d - (a.file < 0 ? RAID_SQUAD.otaman.ahead : 0));
    if (a.alpha <= 0) {
      setActivity(a, AWAY);
      continue;
    }
    gone = false;
    if (a.activity.kind !== 'march') setActivity(a, MARCH);
    a.animTicks = e;
    onLine(a, lines.out, d, a.file < 0 ? 1 : null);
  }
  if (gone) sq.phase = 'away';
}

/** One tick of a squad marching home: out of the passage in file, the banner first, the carriers last. */
function inTick(pool: AgentPool, lines: SquadLines, sq: Squad, slot: number, t: number): void {
  const line = lines.ins[slot];
  if (!line) return;
  const e = t - sq.t0;
  const run = (RAID_SQUAD.speed * e) / TICK_HZ;
  for (let k = 0; k <= sq.members.length; k++) {
    const a = memberAt(pool, sq, k);
    if (!a) continue;
    const d = run - inOffset(sq, a.file);
    a.alpha = fadeAt(d);
    a.animTicks = e;
    if (a.alpha > 0) onLine(a, line, d, a.file < 0 ? (lines.inFacing[slot] ?? 1) : null);
  }
}

/** The column has halted: the chest is set down, the carriers stand either side of it facing it, the file at rest. */
function halt(pool: AgentPool, lines: SquadLines, sq: Squad, slot: number, t: number): void {
  const line = lines.ins[slot];
  const chestAt = lines.chestAt[slot] ?? 0;
  inTick(pool, lines, sq, slot, t);
  sq.phase = 'halt';
  sq.t0 = t;
  sq.chest = sq.seen === 'back';
  const n = sq.members.length;
  for (let k = 0; k <= n; k++) {
    const a = memberAt(pool, sq, k);
    if (!a) continue;
    a.alpha = 1;
    setActivity(a, HALT);
    if (!line || !sq.carriers || a.file < n - 2) continue;
    const side = a.file === n - 2 ? -1 : 1;
    onLine(a, line, chestAt, null);
    a.x += side * RAID_SQUAD.carry.dx;
    a.facing = side === -1 ? 1 : -1;
  }
}

/** Squads tick together, tick by tick (one clock for each file): mustering, marching out, home, halted. */
function squadsTick(ctx: AgentContext, pool: AgentPool, t: number): void {
  const lines = pool.lines;
  if (!lines) return;
  for (let slot = 0; slot < pool.squads.length; slot++) {
    const sq = pool.squads[slot];
    if (!sq) continue;
    switch (sq.phase) {
      case 'muster':
        musterTick(ctx, pool, lines, sq, t);
        break;
      case 'out':
        outTick(pool, lines, sq, t);
        break;
      case 'in':
        if (t - sq.t0 >= haltTicks(lines, sq, slot)) halt(pool, lines, sq, slot, t);
        else inTick(pool, lines, sq, slot, t);
        break;
      case 'halt':
        if (t - sq.t0 >= SQUAD_TICKS.halt)
          disband(ctx, pool, sq, lines.route.chests[slot]?.at ?? lines.route.muster, t);
        else
          for (let k = 0; k <= sq.members.length; k++) {
            const a = memberAt(pool, sq, k);
            if (a) a.animTicks += 1;
          }
        break;
      default:
    }
  }
}

/** Whether a squad is on the move (else its men are away or at their duties and the squads need no ticks). */
function squadsMoving(pool: AgentPool): boolean {
  for (const sq of pool.squads) if (sq.phase !== 'home' && sq.phase !== 'away') return true;
  return false;
}

/** Where each raid slot's squad is (`__CK__.stats.squads`, tests). */
export const squadPhases = (pool: AgentPool): SquadPhase[] => pool.squads.map((sq) => sq.phase);

/** The pose id of a raid slot's chest: below every agent's and cart driver's. */
export const chestId = (slot: number): number => -1000 - slot;

/**
 * What a squad's man looks like now: the bearer with the корогва (`khorunzhyi`), the front carrier as the two men
 * with the chest (`nosii`) on the way home — the other carrier is inside that figure (`null`: no pose) — else himself.
 */
function squadLook(pool: AgentPool, a: Agent): AgentSprite | null {
  if (a.squad < 0 || a.file < 0) return a.sprite;
  const sq = pool.squads[a.squad];
  if (!sq) return a.sprite;
  if (a.file === 0) return 'khorunzhyi.a';
  const n = sq.members.length;
  if (sq.phase === 'in' && sq.carriers && a.file >= n - 2) return a.file === n - 2 ? 'nosii.a' : null;
  return a.sprite;
}

/** Steps every agent of `pool` by `ticks` fixed steps, in place; `pool.done` then holds that step's finished work. */
export function stepInPlace(pool: AgentPool, ticks: number, ctx: AgentContext): void {
  pool.done.count = 0;
  assignCrews(ctx, pool);
  syncSquads(ctx, pool, pool.ticks, false);
  // People step on their own (each reads only itself and the clock); the carts and a raid squad's men tick together,
  // tick by tick.
  for (const agent of pool.agents) {
    if (agent.spawn.routine === 'cart' || agent.squad >= 0) continue;
    // A visitor is placed from the visit's time alone: one step, whatever the ticks.
    if (agent.spawn.routine === 'visitor') visitorStep(ctx, pool, agent, agent.spawn);
    else for (let i = 0; i < ticks; i++) tick(ctx, pool, agent, pool.ticks + i);
  }
  const carts = cartCount(pool);
  if (carts > 0) for (let i = 0; i < ticks; i++) cartsTick(ctx, pool, carts, pool.ticks + i);
  if (squadsMoving(pool)) for (let i = 0; i < ticks; i++) squadsTick(ctx, pool, pool.ticks + i);
  pool.ticks += ticks;
}

/**
 * Puts an agent where the hour finds it: a villager at its night place, at an open work spot, at a chat spot, or idle
 * at home; a Cossack at his duty (`placeCossack`); a wanderer with a door indoors after hours (else it stays at home).
 */
function place(ctx: AgentContext, pool: AgentPool, agent: Agent): void {
  const spawn = agent.spawn;
  const { graph } = pool;
  const at = (id: string, dx: number): void => {
    atNode(graph, agent, id, dx);
  };
  if (spawn.routine === 'cossack') {
    placeCossack(ctx, pool, agent, spawn, pool.ticks);
    return;
  }
  if (spawn.routine === 'cart') {
    at(spawn.depot.at, spawn.depot.dx);
    setActivity(agent, { kind: 'depot' });
    return;
  }
  if (spawn.routine === 'visitor') {
    visitorStep(ctx, pool, agent, spawn);
    return;
  }
  if (spawn.routine === 'hero') {
    if (heroHere(ctx, spawn.hero)) placeHero(ctx, pool, agent, spawn);
    else setActivity(agent, { kind: 'absent' });
    return;
  }
  if (!settled(ctx, agent)) {
    setActivity(agent, { kind: 'absent' });
    return;
  }
  const night = !workingHours(ctx.minutes);
  if (spawn.routine === 'wander') {
    if (night && spawn.indoors !== undefined) {
      at(spawn.indoors, 0);
      arrive(ctx, pool, agent, 'indoors', pool.ticks);
    }
    return;
  }
  if (night) {
    const n = nightPlace(ctx, graph, spawn);
    at(n.at, n.dx);
    arrive(ctx, pool, agent, n.then, pool.ticks);
    return;
  }
  const fair = fairSpot(ctx, pool, agent);
  if (fair) {
    at(fair.at, fair.dx);
    arrive(ctx, pool, agent, 'fair', pool.ticks);
    return;
  }
  const work = pick(agent, openOf(ctx, graph, spawn.work));
  const talk = work === undefined ? pick(agent, openOf(ctx, graph, spawn.chat)) : undefined;
  if (work !== undefined) {
    at(work, 0);
    arrive(ctx, pool, agent, 'work', pool.ticks);
    // Part way through its spell, so the village does not down tools at once.
    const a = agent.activity;
    if (a.kind === 'work') a.ticksLeft = Math.floor(roll(agent) * a.ticksLeft);
  } else if (talk !== undefined) {
    at(talk, agent.offset);
    arrive(ctx, pool, agent, 'chat', pool.ticks);
  } else {
    rest(agent, span(agent, VILLAGER_DAY.idleS));
  }
}

/** Px beside a shared spot for agent `id`: ±½, ±1½ and ±2½ spacings (six places, three each side). */
const spotOffset = (id: number): number => {
  const half = Math.ceil(VILLAGER_DAY.spacing / 2);
  const far = Math.floor((id % 6) / 2) * VILLAGER_DAY.spacing;
  return (id % 2 === 0 ? -1 : 1) * (half + far);
};

/**
 * The pool for `spawns` on `graph` at the context `ctx` (the hour, the buildings and the army of the first frame):
 * spawns past a role's budget (plan Q11) are left out (the first ones in order are kept); a wanderer starts at its home
 * and keeps only the goals it can reach from there, a villager or a Cossack starts where the hour finds it; each is run
 * `phase` s ahead. `seed` seeds every agent. A spawn whose home is unknown or closed to its role is a content bug: it
 * throws.
 */
export function createAgents(
  graph: PathGraph,
  spawns: readonly AgentSpawn[],
  budget: Readonly<Record<AgentRole, number>>,
  seed: number,
  ctx: AgentContext = NOON,
  raid: RaidRoute | null = null,
  crowd: readonly Spot[] = [],
): AgentPool {
  checkGraph(graph);
  // The fair day's crowd (M8-14): one spot each to the first villagers in household order who do not sell there.
  const fairAt = crowd[0] ? nodeOf(graph, crowd[0].at).building : undefined;
  let goers = 0;
  const used: Record<AgentRole, number> = { villager: 0, cossack: 0, visitor: 0, cart: 0, hero: 0 };
  const pool: AgentPool = {
    graph,
    agents: [],
    done: {
      count: 0,
      slots: Array.from({ length: MAX_WORK_DONE }, () => ({ x: 0, ground: 0, building: 'field' as const })),
    },
    ticks: 0,
    carts: { next: null, turn: 0 },
    crews: new Map(),
    squads: (raid?.chests ?? []).map(() => ({
      seen: 'idle',
      phase: 'home',
      members: [],
      otaman: -1,
      carriers: false,
      t0: -1,
      chest: false,
    })),
    lines: raid ? squadLines(graph, raid) : null,
  };
  let enlist = 0;
  let settle = 0;
  for (const [i, spawn] of spawns.entries()) {
    const home = nodeOf(graph, spawn.home);
    if (!mayEnter(home, spawn.role))
      throw new Error(`agent ${spawn.sprite}: home "${home.id}" closed to ${spawn.role}`);
    // Visitors come one visit at a time (the core timetable), so every kind has its agent; their budget counts poses.
    if (spawn.routine !== 'visitor') {
      if (used[spawn.role] >= budget[spawn.role]) continue;
      used[spawn.role] += 1;
    }
    const goals =
      spawn.routine === 'wander' ? spawn.goals.filter((g) => findPath(graph, home.id, g, spawn.role) !== null) : [];
    const still = spawn.routine === 'wander' && (goals.length === 0 || spawn.speed <= 0);
    const agent: Agent = {
      id: i,
      role: spawn.role,
      sprite: spawn.sprite,
      spawn,
      goals,
      offset: spawn.routine === 'wander' || spawn.routine === 'cart' || spawn.routine === 'visitor' ? 0 : spotOffset(i),
      enlist: spawn.routine === 'cossack' ? enlist++ : -1,
      settle: spawn.role === 'villager' ? settle++ : -1,
      reviewed: -1,
      crew: null,
      squad: -1,
      file: -1,
      alpha: 1,
      cheer: null,
      fair:
        spawn.routine === 'villager' &&
        fairAt !== undefined &&
        !spawn.work.some((w) => nodeOf(graph, w).building === fairAt)
          ? (crowd[goers++] ?? null)
          : null,
      at: home.id,
      goal: -1,
      x: home.x,
      y: home.ground,
      facing: 1,
      activity: still ? { kind: 'stand' } : { kind: 'rest', ticksLeft: 0 },
      animTicks: 0,
      rng: (seed ^ Math.imul(i + 1, 0x9e3779b9)) >>> 0,
      route: null,
      routeSlot: NaN,
    };
    if (!still) place(ctx, pool, agent);
    for (let k = 0; k < Math.round(spawn.phase * TICK_HZ); k++) tick(ctx, pool, agent, k);
    pool.agents.push(agent);
  }
  // The carts run their history before the pool's clock starts (ticks −warm … −1): the first frame finds them on the
  // road.
  const carts = cartCount(pool);
  const warm = Math.round(CART_TRIP.warmS * TICK_HZ);
  if (carts > 0) for (let k = 0; k < warm; k++) cartsTick(ctx, pool, carts, k - warm);
  // The raid squads as the first frame's slots say, without a parade (a load: Q14).
  syncSquads(ctx, pool, pool.ticks, true);
  // Work finished while running agents ahead is not news.
  pool.done.count = 0;
  return pool;
}

/** A deep enough copy that stepping it leaves `pool` untouched. */
export const clonePool = (pool: AgentPool): AgentPool => ({
  graph: pool.graph,
  agents: pool.agents.map((a) => ({ ...a, activity: { ...a.activity } })),
  done: { count: pool.done.count, slots: pool.done.slots.map((s) => ({ ...s })) },
  ticks: pool.ticks,
  carts: { ...pool.carts },
  crews: new Map(pool.crews),
  squads: pool.squads.map((sq) => ({ ...sq, members: [...sq.members] })),
  lines: pool.lines,
});

/** The pool `ticks` fixed steps later (a new pool; the old one is untouched). */
export function stepAgents(pool: AgentPool, ticks: number, ctx: AgentContext = NOON): AgentPool {
  const next = clonePool(pool);
  stepInPlace(next, ticks, ctx);
  return next;
}

const NONE: readonly WorkDone[] = [];

/** The work spells finished in the pool's last step (a fresh array; empty without one). */
export const workDone = (pool: AgentPool): readonly WorkDone[] =>
  pool.done.count === 0 ? NONE : pool.done.slots.slice(0, pool.done.count);

const cycleFrame = (ticks: number, fps: number, frames: number): number => Math.floor((ticks * fps) / TICK_HZ) % frames;

/** The animation an activity shows (`t` = the pool's clock: the drill) and the ticks its frames count from. */
function animOf(a: Activity, animTicks: number, t: number): { readonly anim: PersonAnim; readonly ticks: number } {
  switch (a.kind) {
    case 'walk':
      return { anim: a.gait, ticks: animTicks };
    case 'work':
      return { anim: a.anim, ticks: animTicks };
    case 'build':
      return { anim: 'work-build', ticks: animTicks };
    case 'chat':
      return { anim: 'talk', ticks: animTicks };
    case 'night':
    case 'post':
    case 'visit':
    case 'hero':
      return { anim: a.anim, ticks: animTicks };
    case 'march':
      return { anim: 'march', ticks: animTicks };
    case 'cheer':
      return { anim: a.anim, ticks: animTicks };
    case 'rank':
      return { anim: RANK_ANIM[drillPhase(t)], ticks: drillAt(t, 'ticks') };
    case 'lead':
      return drillPhase(t) === 'speak'
        ? { anim: 'speak', ticks: drillAt(t, 'ticks') }
        : { anim: 'idle', ticks: animTicks };
    default:
      return { anim: 'idle', ticks: animTicks };
  }
}

/** Whether `sprite` has frames for `anim` (each family its own set beyond walk/idle). */
function hasFrames(sprite: AgentSprite, anim: PersonAnim): boolean {
  // The raid's figures (M3-13) only stand and march: no walk frames.
  if (isRaidSprite(sprite)) return anim === 'idle' || isRaidAnim(anim);
  if (anim === 'walk' || anim === 'idle') return true;
  if (isVillagerSprite(sprite)) return isVillagerAnim(anim);
  if (isKozakSprite(sprite)) return isCossackAnim(anim);
  if (isOtamanSprite(sprite)) return isOtamanAnim(anim);
  if (isGuardSprite(sprite)) return isGuardAnim(anim);
  if (isKobzarSprite(sprite)) return isKobzarAnim(anim);
  if (isKharakternykSprite(sprite)) return anim === 'sit-smoke';
  return false;
}

function writePose(a: Agent, sprite: AgentSprite, slot: PoseSlot, t: number): void {
  const { anim, ticks } = animOf(a.activity, a.animTicks, t);
  // Each routine reaches only its sprites' animations (content); a broken pairing is a bug, never a missing frame.
  if (!hasFrames(sprite, anim)) throw new Error(`agent ${String(a.id)}: ${sprite} has no "${anim}" frames`);
  slot.id = a.id;
  slot.x = Math.round(a.x);
  slot.ground = Math.round(a.y);
  slot.facing = a.facing;
  slot.alpha = a.alpha;
  const { frames, fps } = personAnim(anim);
  slot.frame = cycleFrame(ticks, fps, frames);
  slot.sprite = sprite;
  // `hasFrames` above checked the pairing the `Look` union describes.
  slot.anim = anim;
}

/** A cart's driver's pose id: negative, so it never meets an agent's (spawn index) id. */
export const driverId = (cartId: number): number => -1 - cartId;

/**
 * A cart's two poses (M2-20): the cart, drawn in the direction of its load (full east, empty west — `facing` stays 1,
 * never mirrored), and its driver at the oxen's left shoulder (`CART_TRIP.driver`), walking or standing with them.
 */
function writeCart(a: Agent, spawn: CartSpawn, cart: PoseSlot, driver: PoseSlot): void {
  const full = cartFull(a.activity);
  const dir = full ? 1 : -1;
  const anim = a.activity.kind === 'walk' ? 'walk' : 'idle';
  const { frames, fps } = personAnim(anim);
  const frame = cycleFrame(a.animTicks, fps, frames);
  cart.id = a.id;
  cart.x = Math.round(a.x);
  cart.ground = Math.round(a.y) + (full ? 0 : CART_TRIP.lane);
  cart.facing = 1;
  cart.frame = frame;
  cart.sprite = full ? 'viz.full' : 'viz.empty';
  cart.anim = anim;
  cart.alpha = 1;
  driver.alpha = 1;
  driver.id = driverId(a.id);
  driver.x = cart.x + dir * CART_TRIP.driver.ahead;
  driver.ground = cart.ground - dir * CART_TRIP.driver.aside;
  driver.facing = dir;
  driver.frame = frame;
  driver.sprite = spawn.driver;
  driver.anim = anim;
}

/**
 * The чумак and his віз (M2-21): the food cart's sprites — loaded coming in and while he stays, empty (salt sold)
 * going out, on the empty carts' lane — the cart at the agent's place (id `driverId`), the чумак at the oxen's
 * shoulder like a cart's driver (the agent's id).
 */
function writeVisitorCart(a: Agent, spawn: VisitorSpawn, cart: PoseSlot, walker: PoseSlot): void {
  const out = a.activity.kind === 'visit' && a.activity.out;
  const dir = out ? -1 : 1;
  const anim = a.activity.kind === 'visit' && a.activity.anim === 'walk' ? 'walk' : 'idle';
  const { frames, fps } = personAnim(anim);
  const frame = cycleFrame(a.animTicks, fps, frames);
  cart.id = driverId(a.id);
  cart.x = Math.round(a.x);
  cart.ground = Math.round(a.y) + (out ? CART_TRIP.lane : 0);
  cart.facing = 1;
  cart.frame = frame;
  cart.sprite = out ? 'viz.empty' : 'viz.full';
  cart.anim = anim;
  cart.alpha = 1;
  walker.alpha = 1;
  walker.id = a.id;
  walker.x = cart.x + dir * CART_TRIP.driver.ahead;
  walker.ground = cart.ground - dir * CART_TRIP.driver.aside;
  walker.facing = dir;
  walker.frame = frame;
  walker.sprite = spawn.sprite;
  walker.anim = anim;
}

const emptySlot = (): PoseSlot => ({
  id: -1,
  sprite: 'kozak.a',
  x: 0,
  ground: 0,
  facing: 1,
  anim: 'idle',
  frame: 0,
  alpha: 1,
});

/** Whether an agent is out of sight: gone indoors, or a Cossack the army does not have. */
const unseen = (a: Agent): boolean =>
  a.activity.kind === 'indoors' ||
  a.activity.kind === 'absent' ||
  a.activity.kind === 'depot' ||
  a.activity.kind === 'away';

/**
 * Writes whole-px poses into `out` (slots reused) and returns it: one per agent in sight, in pool order — an agent
 * indoors or absent has none (layers drop its sprite by id and make it again when it comes out).
 */
export function writePoses(pool: AgentPool, out: PoseSlot[]): readonly AgentPose[] {
  let n = 0;
  for (const a of pool.agents) {
    if (unseen(a) || a.alpha <= 0) continue;
    const look = squadLook(pool, a);
    if (look === null) continue;
    const slot = out[n] ?? emptySlot();
    out[n] = slot;
    n += 1;
    if (a.spawn.routine === 'cart') {
      const driver = out[n] ?? emptySlot();
      out[n] = driver;
      n += 1;
      writeCart(a, a.spawn, slot, driver);
    } else if (a.spawn.routine === 'visitor' && a.spawn.cart) {
      const walker = out[n] ?? emptySlot();
      out[n] = walker;
      n += 1;
      writeVisitorCart(a, a.spawn, slot, walker);
    } else {
      writePose(a, look, slot, pool.ticks);
    }
  }
  // The chests set down on the maidan (M3-14): one still frame each, until claimed.
  for (let i = 0; i < pool.squads.length; i++) {
    const at = pool.lines?.ins[i];
    const along = pool.lines?.chestAt[i];
    if (!pool.squads[i]?.chest || !at || along === undefined) continue;
    const slot = out[n] ?? emptySlot();
    out[n] = slot;
    n += 1;
    slot.id = chestId(i);
    slot.x = Math.round(at.xs[2] ?? 0);
    slot.ground = Math.round(at.ys[2] ?? 0) + RAID_SQUAD.carry.chestDy;
    slot.facing = 1;
    slot.frame = 0;
    slot.alpha = 1;
    slot.sprite = CHEST_SPRITE;
    slot.anim = 'idle';
  }
  out.length = n;
  return out;
}

/** Whole-px poses, one per agent in sight, in pool order (fresh objects). */
export const agentPoses = (pool: AgentPool): AgentPose[] => writePoses(pool, []).map((p) => ({ ...p }));

/** Villagers at a work spot now (`__CK__.stats.working`). */
export function workingCount(pool: AgentPool): number {
  let n = 0;
  for (const a of pool.agents) if (a.activity.kind === 'work') n += 1;
  return n;
}

/**
 * Agents on the scene by role (`__CK__.stats.agents`): a Cossack the army does not have, a cart in its depot and a
 * visitor between visits are not counted. `visitor` counts visitors in the village (agents: one per visit — the чумак's
 * віз is part of his visit, not a cart); `AGENT_BUDGET.visitor` bounds their poses (tests/unit/render/visitors.test.ts).
 */
export function agentCounts(pool: AgentPool): AgentCounts {
  const counts = { total: 0, villager: 0, cossack: 0, visitor: 0, cart: 0, hero: 0 };
  for (const a of pool.agents) {
    if (a.activity.kind === 'absent' || a.activity.kind === 'depot' || a.activity.kind === 'away') continue;
    counts.total += 1;
    counts[a.role] += 1;
  }
  return counts;
}
