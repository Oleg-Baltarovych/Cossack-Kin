// The stork's timetable (SPEC §3.3, Q4; plan M6 §0, M6-03; ADR 026): 10-min slots, one flight per slot, wholly
// inside the slot's first `spanSec`. A pure function of (seed, time); nothing stored but the last caught slot (save
// v9). Split from `meta-time.ts` (M6-07): the start reads the weather, the deal and the holidays, never the stork —
// the gate (`storkSlot`) and the stork's actions (M6-08) do, so `STORK` stays in the lazy `content/meta.ts`.
import { STORK } from '../../content/meta.ts';
import { hash32, hashUnit } from '../rng.ts';

const MS_PER_SEC = 1000;

/** A stork's flight: its slot, from `start` (inclusive) to `end` (exclusive), ms. */
export interface StorkFlight {
  readonly slot: number;
  readonly start: number;
  readonly end: number;
}

const STORK_SLOT_MS = STORK.slotSec * MS_PER_SEC;

/** The stork slot time `t` falls in. */
export const storkSlot = (t: number): number => Math.floor(t / STORK_SLOT_MS);

/** The flight of slot `slot`: it starts on a whole second and ends within the slot's first `spanSec`. */
export function storkFlight(seed: number, slot: number): StorkFlight {
  const leeway = STORK.spanSec - STORK.flightSec;
  const offsetSec = Math.floor(hashUnit(hash32(seed, STORK.salt), slot) * (leeway + 1));
  const start = slot * STORK_SLOT_MS + offsetSec * MS_PER_SEC;
  return { slot, start, end: start + STORK.flightSec * MS_PER_SEC };
}

/** The stork in the air at `t`, or null between flights. */
export function storkAt(seed: number, t: number): StorkFlight | null {
  const f = storkFlight(seed, storkSlot(t));
  return t >= f.start && t < f.end ? f : null;
}
