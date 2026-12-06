// The nets — land 2's mechanic (SPEC §3.7 «Повінь і рибні тоні»; plan §0, Q2; ADR 019). M5-06: the state a save v6
// holds and the step the catch has reached (the gate reads it); the water, `setNets`/`haulNets` and the breakpoints of
// `advance` come with M5-07. Times are milliseconds (epoch), like `now` everywhere in the core.
import type { NetsMechanic, NetsStep, ToneId } from '../../../content/villages/velykyi-luh.ts';
import type { Big } from '../../big.ts';

/** A net in the water: its тоня, when it was set and is due, and the catch and ducats fixed at the start (M5-07). */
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

/** The step of the mechanic at `catchTotal`: the last one whose `fromCatch` it has reached (step 1 from 0). */
export function netsStepAt(nets: NetsMechanic['nets'], catchTotal: number): NetsStep {
  let at: NetsStep = nets.steps[0];
  for (const s of nets.steps) if (catchTotal >= s.fromCatch) at = s;
  return at;
}
