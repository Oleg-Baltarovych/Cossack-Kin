// The start side of the audio (ADR 025, SPEC §7.4, plan M7-03): no AudioContext and no `audio` chunk before the first
// user gesture (`pointerdown`/`keydown`); after one, the chunk loads once — if a slider is above 0 (0/0 loads nothing
// until a slider is raised). The chunk then follows the prefs and the page itself. Start code with a byte budget (M7:
// Δ start ≤ 400 B): keep it tiny. A failed load is tried again on the next gesture, silently (the game plays on).
import type { PrefsStore } from './prefs.ts';

interface AudioChunk {
  startAudio(deps: { readonly prefs: PrefsStore }): unknown;
}

const GESTURES = ['pointerdown', 'keydown'] as const;

/** Returns the stop function (App unmount). */
export function installAudio(
  prefs: PrefsStore,
  load: () => Promise<AudioChunk> = () => import('../audio/audio.ts'),
): () => void {
  let gestured = false;
  let busy = false;
  let live = true;
  const go = (): void => {
    const p = prefs.get();
    if (!gestured || busy || p.music + p.sfx === 0) return;
    busy = true;
    load().then(
      // Loaded: `busy` stays true, so the listeners left are no-ops. Stopped meanwhile (unmount, HMR): never start.
      (m) => {
        if (live) m.startAudio({ prefs });
      },
      () => {
        busy = false;
      },
    );
  };
  const gesture = (): void => {
    gestured = true;
    go();
  };
  for (const g of GESTURES) addEventListener(g, gesture, true);
  const unsubscribe = prefs.subscribe(go);
  return () => {
    live = false;
    for (const g of GESTURES) removeEventListener(g, gesture, true);
    unsubscribe();
  };
}
