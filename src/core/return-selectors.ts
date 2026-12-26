// The return window's «Що далі» block (plan M4.5 UI-13, SPEC §14 M4.5 DoD, UX audit H6): where the player goes next and
// the offline limit as a plain fact. In the start chunk (the return window is): only modules start code already has.
import { NOTIFY } from '../content/meta-time.ts';
import { steadyModifiers } from './modifiers.ts';
import { raidClaimable } from './raid-selectors.ts';
import type { GameState } from './state.ts';

export interface ReturnNextView {
  /** The window's one way on: «До Січі» while a squad is back with its chest unopened; null — nothing waits. */
  readonly lead: 'sich' | null;
  /** The offline limit the game counts now, seconds (the sources window's number). */
  readonly limitSec: number;
}

/** What comes after the return, at the state's clock. */
export function returnNextView(state: GameState): ReturnNextView {
  return {
    lead: raidClaimable(state, state.time.lastSeen) ? 'sich' : null,
    limitSec: steadyModifiers(state).offlineCapSec,
  };
}

/**
 * «Комора майже повна» (SPEC §3.9, ADR 027): `NOTIFY.storeShare` of the player's own offline limit after the state's last
 * moment — true once the player is away, so the timer is read again when the game pauses.
 */
export function storageAlerts(state: GameState): readonly { readonly at: number }[] {
  return [{ at: state.time.lastSeen + steadyModifiers(state).offlineCapSec * NOTIFY.storeShare * 1000 }];
}
