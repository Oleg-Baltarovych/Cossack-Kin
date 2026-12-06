// The nets — land 2's mechanic (SPEC §3.7 «Сіті й вода»; plan §0, M5-07, Q2; ADR 019). The water is a pure function of
// (seed, slot, step) like the wind of land 1: each `WATER.slotSec` slot picks a level by `hashUnit` over every level's
// weight; a level the step has not opened (the flood before step 3) falls back to the open level before it, so opening
// the flood turns some high water into a flood and moves nothing else. Equal neighbours merge (`waterChanges`).
// `setNets` rolls nothing: the catch (∫ water × catchPerHour) and the ducats (the тоня's loot seconds of the steady
// income × the water's mean ducat mult) are fixed at the set — the preview is the grant. `until` is a breakpoint of
// `advance` for the state only (`readyNets`, like a raid's return); the haul is an action, so the catch, the steps and
// the beats on them move only on an action. Times are milliseconds (epoch), like `now` everywhere in the core.
import { landOf } from '../../../content/lands.ts';
import {
  NETS,
  WATER,
  type NetsMechanic,
  type NetsStep,
  type Tone,
  type ToneId,
  type WaterLevel,
  type WaterLook,
} from '../../../content/villages/velykyi-luh.ts';
import { Big } from '../../big.ts';
import type { GameEvent } from '../../events.ts';
import { hashUnit } from '../../rng.ts';
import type { GameState, VillageState } from '../../state.ts';
import { rewardAmount, rewardRates } from '../reward.ts';

const MS_PER_SEC = 1000;
const MS_PER_HOUR = 3_600_000;
const SEC_PER_MIN = 60;
const SLOT_MS = WATER.slotSec * MS_PER_SEC;
const TOTAL_WEIGHT = WATER.levels.reduce((s, l) => s + l.weight, 0);

/** The richest water's numbers (the save gate's bounds on a stored net), once at module load. */
export const WATER_TOP = {
  catchPerHour: Math.max(...WATER.levels.map((l) => l.catchPerHour)),
  ducatMult: Math.max(...WATER.levels.map((l) => l.ducatMult)),
} as const;

/** The тоня of `id`; undefined for a stale or forged id (the action refuses it, the gate fails it). */
export const toneOf = (id: unknown): Tone | undefined => NETS.tones.find((t) => t.id === id);

/** The тоня of a typed id (every `ToneId` is in `NETS.tones`: content test). */
function tone(id: ToneId): Tone {
  const t = toneOf(id);
  if (!t) throw new Error(`nets: no тоня ${id}`);
  return t;
}

/** A net in the water: its тоня, when it was set and is due, and the catch and ducats fixed at the set. */
export interface SetNet {
  readonly tone: ToneId;
  readonly setAt: number;
  readonly until: number;
  readonly catch: number;
  readonly ducats: Big;
}

/** A net slot: empty, a net standing until `until`, or one back and waiting to be hauled. */
export type NetSlot =
  | { readonly kind: 'idle' }
  | { readonly kind: 'set'; readonly net: SetNet }
  | { readonly kind: 'ready'; readonly net: SetNet };

/** The village mechanic state of a land of the nets (save v6). */
export interface NetsState {
  readonly kind: 'nets';
  /** Length `V6_NET_SLOTS` (frozen in the save shape); slots past the step's `nets` stay idle. */
  readonly slots: readonly NetSlot[];
  /** Catch hauled in this land, all told (the steps and the Bloom goal derive from it). */
  readonly catchTotal: number;
}

type NetsVillage = Extract<VillageState, { readonly mechanic: NetsState }>;

const isNetsVillage = (v: VillageState): v is NetsVillage => v.mechanic.kind === 'nets';

/** The step of the mechanic at `catchTotal`: the last one whose `fromCatch` it has reached (step 1 from 0). */
export function netsStepAt(nets: NetsMechanic['nets'], catchTotal: number): NetsStep {
  let at: NetsStep = nets.steps[0];
  for (const s of nets.steps) if (catchTotal >= s.fromCatch) at = s;
  return at;
}

/** The water look of slot `index` at mechanic step `step`. */
function slotLook(seed: number, index: number, step: number): WaterLook {
  const levels: readonly WaterLook[] = WATER.levels;
  let x = hashUnit(seed, index) * TOTAL_WEIGHT;
  let open: WaterLook = WATER.levels[0];
  for (const l of levels) {
    if (l.fromStep <= step) open = l;
    if (x < l.weight) return open;
    x -= l.weight;
  }
  // Float rounding can leave x a hair above the last band: it belongs to the last open level.
  return open;
}

/** The water level at time `t` (ms) at mechanic step `step`. */
export function waterAt(seed: number, t: number, step: number): WaterLevel {
  return slotLook(seed, Math.floor(t / SLOT_MS), step).id;
}

/** A change of the water at a slot boundary. */
export interface WaterChange {
  readonly at: number;
  readonly from: WaterLevel;
  readonly to: WaterLevel;
}

/** Every slot boundary in (from, to] where the water differs from the slot before, in order. */
export function waterChanges(seed: number, from: number, to: number, step: number): WaterChange[] {
  const out: WaterChange[] = [];
  let index = Math.floor(from / SLOT_MS) + 1;
  let before = slotLook(seed, index - 1, step).id;
  for (let b = index * SLOT_MS; b <= to; b += SLOT_MS, index += 1) {
    const after = slotLook(seed, index, step).id;
    if (after !== before) out.push({ at: b, from: before, to: after });
    before = after;
  }
  return out;
}

/** The mechanic step of a village of the nets (from its catch). */
const stepOf = (nets: NetsState): NetsStep => netsStepAt(NETS, nets.catchTotal);

/** What a net of `tone` set now would bring: fixed at the set and stored (`SetNet`), paid on the haul. */
export interface NetPreview {
  readonly durationMs: number;
  readonly catch: number;
  /** The water's ducat mult, the time-weighted mean over the тоня. */
  readonly waterMult: number;
  readonly ducats: Big;
}

/** The tone's ducats before the water: its loot seconds of the steady income (with the reward floor, like a raid's). */
export function netBaseDucats(state: GameState, id: ToneId): Big {
  const minutes = tone(id).lootSec / SEC_PER_MIN;
  const g = rewardAmount({ kind: 'incomeMinutes', minutes }, rewardRates(state), landOf(state.village.id));
  return g.currency === 'pysanky' ? Big.ZERO : g.amount;
}

/**
 * The net of `tone` set at `lastSeen` (the state advanced to the moment shown). The catch integrates the water slot by
 * slot over [setAt, until] at the step of the moment (the step moves only on a haul); the ducats take the water's mean
 * ducat mult. A land without nets reads as step 1.
 */
export function netPreview(state: GameState, id: ToneId): NetPreview {
  const t = tone(id);
  const step = isNetsVillage(state.village) ? stepOf(state.village.mechanic).step : 1;
  const durationMs = t.durationSec * MS_PER_SEC;
  const from = state.time.lastSeen;
  const until = from + durationMs;
  let catchSum = 0;
  let multSum = 0;
  for (let a = from; a < until;) {
    const b = Math.min(until, (Math.floor(a / SLOT_MS) + 1) * SLOT_MS);
    const look = slotLook(state.seed, Math.floor(a / SLOT_MS), step);
    catchSum += ((b - a) / MS_PER_HOUR) * look.catchPerHour;
    multSum += (b - a) * look.ducatMult;
    a = b;
  }
  // A mean never exceeds the richest water; the min only absorbs float rounding (the save gate bounds by WATER_TOP).
  const waterMult = Math.min(WATER_TOP.ducatMult, multSum / durationMs);
  return { durationMs, catch: catchSum, waterMult, ducats: netBaseDucats(state, id).mul(waterMult) };
}

const withSlot = (slots: readonly NetSlot[], i: number, slot: NetSlot): NetSlot[] =>
  slots.map((x, j) => (j === i ? slot : x));

const withNets = (state: GameState, village: NetsVillage, mechanic: NetsState): GameState => ({
  ...state,
  village: { ...village, mechanic },
});

/**
 * Sets a net of `tone` in `slot` at `lastSeen` (the action's effective time). Refusals: `locked` — no nets in this land,
 * or the slot / тоня not open at the step; `range` — no such slot or тоня; `slotBusy` — a net stands or waits there.
 */
export function setNets(
  state: GameState,
  slot: number,
  tone: ToneId,
): { state: GameState; events: GameEvent[] } | 'locked' | 'range' | 'slotBusy' {
  const v = state.village;
  if (!isNetsVillage(v)) return 'locked';
  const m = v.mechanic;
  const current = m.slots[slot];
  // A stale or forged тоня id is refused, never a throw.
  const def = toneOf(tone);
  if (!Number.isInteger(slot) || current === undefined || def === undefined) return 'range';
  const step = stepOf(m);
  if (slot >= step.nets || def.fromStep > step.step) return 'locked';
  if (current.kind !== 'idle') return 'slotBusy';
  const pre = netPreview(state, tone);
  const setAt = state.time.lastSeen;
  const net: SetNet = { tone, setAt, until: setAt + pre.durationMs, catch: pre.catch, ducats: pre.ducats };
  return {
    state: {
      ...withNets(state, v, { ...m, slots: withSlot(m.slots, slot, { kind: 'set', net }) }),
      stats: { ...state.stats, netsSet: state.stats.netsSet + 1 },
    },
    events: [{ type: 'NetsSet', slot, tone, until: net.until, catch: net.catch, ducats: net.ducats }],
  };
}

/** A net back by `upTo`, with its time (advance merges it into the time order of its events). */
export interface NetReady {
  readonly at: number;
  readonly event: Extract<GameEvent, { type: 'NetsReady' }>;
}

/**
 * Every set net with `until ≤ upTo` (ms) becomes ready — the `until` breakpoint of `advance` (no rate changes: only the
 * state and the event), like `returnRaids`. In slot order (the callers merge by `at`); the same state when none is due.
 */
export function readyNets(state: GameState, upTo: number): { state: GameState; readies: readonly NetReady[] } {
  const v = state.village;
  if (!isNetsVillage(v)) return { state, readies: [] };
  const readies: NetReady[] = [];
  const slots = v.mechanic.slots.map((x, slot): NetSlot => {
    if (x.kind !== 'set' || x.net.until > upTo) return x;
    readies.push({ at: x.net.until, event: { type: 'NetsReady', slot } });
    return { kind: 'ready', net: x.net };
  });
  if (readies.length === 0) return { state, readies };
  return { state: withNets(state, v, { ...v.mechanic, slots }), readies };
}

/**
 * Hauls the ready net in `slot`: its catch to `catchTotal`, its ducats to the purse (and the land's lifetime). A haul
 * that opens step 3 brings the flood into the water of the moment: `WaterChanged` when the level at `lastSeen` turns.
 * Refusals: `locked` — no nets in this land; `range` — no such slot; `notReady` — idle or still in the water.
 */
export function haulNets(
  state: GameState,
  slot: number,
): { state: GameState; events: GameEvent[] } | 'locked' | 'range' | 'notReady' {
  const v = state.village;
  if (!isNetsVillage(v)) return 'locked';
  const m = v.mechanic;
  const current = m.slots[slot];
  if (!Number.isInteger(slot) || current === undefined) return 'range';
  if (current.kind !== 'ready') return 'notReady';
  const { net } = current;
  const mechanic: NetsState = {
    ...m,
    slots: withSlot(m.slots, slot, { kind: 'idle' }),
    catchTotal: m.catchTotal + net.catch,
  };
  const at = state.time.lastSeen;
  const from = waterAt(state.seed, at, stepOf(m).step);
  const to = waterAt(state.seed, at, stepOf(mechanic).step);
  const c = state.currencies;
  const events: GameEvent[] = [{ type: 'NetsHauled', slot, tone: net.tone, catch: net.catch, ducats: net.ducats }];
  if (from !== to) events.push({ type: 'WaterChanged', at, from, to });
  return {
    state: {
      ...state,
      currencies: { ...c, ducats: c.ducats.add(net.ducats) },
      village: { ...v, mechanic, lifetimeDucats: v.lifetimeDucats.add(net.ducats) },
      stats: { ...state.stats, netsHauled: state.stats.netsHauled + 1 },
    },
    events,
  };
}

/** The water changes in (from, to] of a land of the nets (render only); none elsewhere. */
export function netsWaterChanges(state: GameState, to: number): WaterChange[] {
  const v = state.village;
  if (!isNetsVillage(v)) return [];
  return waterChanges(state.seed, state.time.lastSeen, to, stepOf(v.mechanic).step);
}
