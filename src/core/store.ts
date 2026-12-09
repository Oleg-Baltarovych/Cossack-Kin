// The game store (SPEC §9.2; plan §0, M1-12). It holds the one GameState, applies actions and ticks through the pure
// core, and tells the outside world: `subscribe` for the UI (`useSyncExternalStore`: a stable snapshot, a new object
// only on change) and `onEvent` for render and audio, which react but never write state. The clock and the 10 Hz loop
// live in src/platform; the store only takes `now`.
// Every change goes through `tick` first, so the first click after a long absence counts that absence through
// `applyOffline` (with its caps) — an action can never integrate an uncapped gap.
import { applyAction, type ActionResult, type CoreAction } from './actions.ts';
import { autoBuyEveryMs, autoBuyStep } from './auto-buy.ts';
import type { GameEvent } from './events.ts';
import { resume as resumeCore, tick as tickCore } from './offline.ts';
import type { GameState } from './state.ts';

/**
 * Where a batch of events came from (M5-18): a player's action (`dispatch`/`run`), the loop's tick (incl. «Господар»),
 * a return (`resume`) or a replaced state. Feedback meant for the player's own actions (vibration, SPEC §6.7) reads it.
 */
export type EventOrigin = 'action' | 'tick' | 'resume' | 'replace';

export interface GameStore {
  /** The current state; the same object until something changes. */
  getState(): GameState;
  /** Applies a start-chunk player action at `now` (ms); returns its events (also delivered to `onEvent`). */
  dispatch(action: CoreAction, now: number): readonly GameEvent[];
  /**
   * Ticks to `now`, then applies `apply` (a reducer of a lazy action group, ADR 020: e.g.
   * `(s, n) => applyPrestige(s, a, n)`) and commits; `dispatch` is `run` with `applyAction`.
   */
  run(apply: (state: GameState, now: number) => ActionResult, now: number): readonly GameEvent[];
  /** Moves time to `now` (the platform loop calls it at 10 Hz). */
  tick(now: number): readonly GameEvent[];
  /** The first tick after the page comes back or a save loads: also reports a clock set back (`clockBack`). */
  resume(now: number): readonly GameEvent[];
  /** Replaces the whole state (a loaded save or a reset); emits StateReplaced. */
  replace(state: GameState): void;
  /** Called after every state change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Called with every event, in order; returns the unsubscribe function. */
  onEvent(listener: (event: GameEvent) => void): () => void;
  /**
   * Called once per change that has events, with all of them, after every `onEvent` listener saw them (one action's
   * claims open one window — M3-12); returns the unsubscribe function.
   */
  onEvents(listener: (events: readonly GameEvent[], origin: EventOrigin) => void): () => void;
}

export function createStore(initial: GameState): GameStore {
  let state = initial;
  const listeners = new Set<() => void>();
  const eventListeners = new Set<(event: GameEvent) => void>();
  const batchListeners = new Set<(events: readonly GameEvent[], origin: EventOrigin) => void>();

  const commit = (next: GameState, events: readonly GameEvent[], origin: EventOrigin): readonly GameEvent[] => {
    const changed = next !== state;
    state = next;
    for (const e of events) for (const l of [...eventListeners]) l(e);
    if (events.length > 0) for (const l of [...batchListeners]) l(events, origin);
    if (changed) for (const l of [...listeners]) l();
    return events;
  };

  // «Господар» (M5-08, Q5): the store's own cadence, in memory only — the first tick, a reload or a return starts it
  // again, so an absence never buys. `null` = not running.
  let autoFrom: number | null = null;
  const autoBuy = (now: number): readonly GameEvent[] => {
    const every = autoBuyEveryMs(state);
    if (every === null) autoFrom = null;
    else if (autoFrom === null || now < autoFrom) autoFrom = now;
    else if (now - autoFrom >= every) {
      autoFrom = now;
      const r = autoBuyStep(state, now);
      if (r) return commit(r.state, r.events, 'tick');
    }
    return [];
  };

  const tick = (now: number): readonly GameEvent[] => {
    const r = tickCore(state, now);
    const events = commit(r.state, r.events, 'tick');
    const auto = autoBuy(now);
    return auto.length === 0 ? events : [...events, ...auto];
  };

  const run = (apply: (s: GameState, now: number) => ActionResult, now: number): readonly GameEvent[] => {
    const moved = tickCore(state, now);
    const r = apply(moved.state, now);
    return commit(r.state, [...moved.events, ...r.events], 'action');
  };

  return {
    getState: () => state,
    tick,
    resume(now) {
      const r = resumeCore(state, now);
      // Back from an absence: the cadence starts again now (nothing bought for the gap).
      autoFrom = now;
      return commit(r.state, r.events, 'resume');
    },
    run,
    dispatch: (action, now) => run((s, n) => applyAction(s, action, n), now),
    replace(next) {
      // A load or a reset: «Господар» starts its cadence again from the next tick.
      autoFrom = null;
      commit(next, [{ type: 'StateReplaced' }], 'replace');
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    onEvents(listener) {
      batchListeners.add(listener);
      return () => batchListeners.delete(listener);
    },
  };
}
