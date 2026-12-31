// Page lifecycle (SPEC §3.8, rules/platform.md «pause → save; resume → applyOffline → return window»; plan M1-18).
// A hidden page is away: browsers only throttle background timers, so the loop is stopped on `visibilitychange`
// hidden and on `pagehide`, and the first tick back counts the gap through `applyOffline` — the return window then
// shows the report. `onPause` is where the save goes (M1-13). In the Android app the WebView fires the same events as the activity stops and starts.
import type { GameStore } from '../core/store.ts';
import { hapticOf, type Haptics } from './haptics.ts';
import { createLoop, type LoopOptions } from './loop.ts';

export interface DriveOptions extends LoopOptions {
  /** Called once each time the game pauses (page hidden or leaving). */
  readonly onPause?: () => void;
  /** Called each time the loop starts again (after the store resumed): the notification plan is redone (M3-16). */
  readonly onResume?: () => void;
}

/** Runs the loop while the page is visible; returns the stop function. */
export function driveGame(store: GameStore, options: DriveOptions = {}): () => void {
  const loop = createLoop(store, options);
  const pause = (): void => {
    if (!loop.running()) return;
    loop.stop();
    options.onPause?.();
  };
  const resume = (): void => {
    if (loop.running()) return;
    loop.start();
    options.onResume?.();
  };
  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') resume();
    else pause();
  };
  // A page restored from the back/forward cache fires pageshow without a visibility change.
  const onPageShow = (): void => {
    if (document.visibilityState === 'visible') resume();
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', onPageShow);
  if (document.visibilityState === 'visible') resume();

  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', pause);
    window.removeEventListener('pageshow', onPageShow);
    loop.stop();
  };
}

/**
 * One vibration per batch of events the player's action made (SPEC §6.7 Q10): never a tick's — «Господар» buys there
 * (M5-18) — nor a return's or a replaced state's. Returns the stop function.
 */
export function startHaptics(store: Pick<GameStore, 'onEvents'>, haptics: Haptics): () => void {
  return store.onEvents((events, byPlayer) => {
    const kind = byPlayer ? hapticOf(events) : null;
    if (kind) haptics.pulse(kind);
  });
}
