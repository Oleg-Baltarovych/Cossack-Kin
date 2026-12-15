// The lazy `audio` chunk's entry (ADR 025, plan M7-03): `ui/audioHost.ts` imports it after the first user gesture.
// Makes the one live AudioContext and its manager, follows the device-pref sliders live and the page's lifecycle
// (fade → suspend in the background, resume → fade in back), and resumes on a later gesture a context the browser kept
// suspended. Reads only; writes nothing anywhere.
import type { PrefsStore } from '../ui/prefs.ts';
import { createAudio, followPage, type Audio } from './manager.ts';

/** null: no Web Audio on this device — the game runs silent. */
export function startAudio({ prefs }: { readonly prefs: Pick<PrefsStore, 'get' | 'subscribe'> }): Audio | null {
  if (typeof AudioContext === 'undefined') return null;
  const audio = createAudio(new AudioContext(), prefs.get());
  prefs.subscribe(() => {
    audio.setVolumes(prefs.get());
  });
  followPage(audio, document, window);
  if (document.visibilityState === 'hidden') audio.pause();
  const wake = (): void => {
    audio.wake();
  };
  for (const g of ['pointerdown', 'keydown'] as const) window.addEventListener(g, wake, true);
  return audio;
}
