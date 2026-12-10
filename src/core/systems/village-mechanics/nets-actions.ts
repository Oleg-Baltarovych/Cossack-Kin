// The nets' actions — a lazy action group (ADR 020, M5-08b): `applyNets` reduces `setNets` / `haulNets` / `haulAllNets`
// (M5-21) through the one action skeleton (`applyWith`), and `netPreview` (the preview is the grant) lives with them.
// The water, readiness and the gate's parts stay in `nets.ts` (start chunk: `advance` and the save gate read them);
// nothing in the start chunk imports this module (import-guard test).
import type { ToneId } from '../../../content/villages/velykyi-luh.ts';
import { applyWith, type ActionResult, type NetsAction } from '../../actions.ts';
import type { GameEvent } from '../../events.ts';
import type { GameState } from '../../state.ts';
import {
  isNetsVillage,
  netBaseDucats,
  slotLook,
  SLOT_MS,
  stepOf,
  tone as toneById,
  toneOf,
  waterAt,
  WATER_TOP,
  withNets,
  type NetSlot,
  type NetsState,
  type SetNet,
} from './nets.ts';
import type { Big } from '../../big.ts';

const MS_PER_SEC = 1000;
const MS_PER_HOUR = 3_600_000;

/** What a net of `tone` set now would bring: fixed at the set and stored (`SetNet`), paid on the haul. */
export interface NetPreview {
  readonly durationMs: number;
  readonly catch: number;
  /** The water's ducat mult, the time-weighted mean over the тоня. */
  readonly waterMult: number;
  readonly ducats: Big;
}

/**
 * The net of `tone` set at `lastSeen` (the state advanced to the moment shown). The catch integrates the water slot by
 * slot over [setAt, until] at the step of the moment (the step moves only on a haul); the ducats take the water's mean
 * ducat mult. A land without nets reads as step 1.
 */
export function netPreview(state: GameState, id: ToneId): NetPreview {
  const t = toneById(id);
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

const withSlot = (slots: readonly NetSlot[], i: number, slot: NetSlot): NetSlot[] =>
  slots.map((x, j) => (j === i ? slot : x));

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

/**
 * «Витягти все» (M5-21, the mirror of the raids' «Забрати все»): every ready net hauled in slot order, as many `haulNets`
 * at the one moment. Refusals: `locked` — no nets in this land; `notReady` — no net is back.
 */
export function haulAllNets(state: GameState): { state: GameState; events: GameEvent[] } | 'locked' | 'notReady' {
  const v = state.village;
  if (!isNetsVillage(v)) return 'locked';
  let s = state;
  const events: GameEvent[] = [];
  for (const [slot, x] of v.mechanic.slots.entries()) {
    if (x.kind !== 'ready') continue;
    const r = haulNets(s, slot);
    // Unreachable: a ready slot of a land of the nets is always hauled (haulNets refuses only a land, slot or state
    // this loop already checked) — the type, not the game, needs the branch.
    if (typeof r === 'string') continue;
    s = r.state;
    events.push(...r.events);
  }
  return events.length === 0 ? 'notReady' : { state: s, events };
}

/** Applies a nets action at `now` through the one action skeleton (`applyWith`). */
export function applyNets(state: GameState, a: NetsAction, now: number): ActionResult {
  return applyWith(state, now, a.type, (s) => {
    switch (a.type) {
      case 'setNets':
        return setNets(s, a.slot, a.tone);
      case 'haulNets':
        return haulNets(s, a.slot);
      case 'haulAllNets':
        return haulAllNets(s);
    }
  });
}
