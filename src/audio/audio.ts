// The lazy `audio` chunk's entry (ADR 025, plan M7-03): `ui/audioHost.ts` imports it after the first user gesture.
// Makes the one live AudioContext and its manager, follows the device-pref sliders live and the page's lifecycle
// (fade → suspend in the background, resume → fade in back), and on later gestures resumes a context the browser kept
// suspended. Reads only; writes nothing anywhere. Called once per page: its listeners and subscription live as long as
// the page does (the manager is the page's one owner of the context).
import type { PrefsStore } from '../ui/prefs.ts';
import { createAudio, followPage, type Audio } from './manager.ts';

/**
 * Gestures that may carry user activation: on touch it comes with pointerup/touchend/click, not pointerdown — and the
 * context was made after an async import, outside the gesture that loaded it, so it may have started suspended.
 */
const WAKE = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

type Prefs = Pick<PrefsStore, 'get' | 'subscribe'>;

function begin(prefs: Prefs): Audio {
  const audio = createAudio(new AudioContext(), prefs.get());
  prefs.subscribe(() => {
    audio.setVolumes(prefs.get());
  });
  followPage(audio, document, window);
  if (document.visibilityState === 'hidden') audio.pause();
  return audio;
}

/** Starts the sound now, or — if the device refused a context — on a later gesture. No Web Audio: silent. */
export function startAudio({ prefs }: { readonly prefs: Prefs }): void {
  if (typeof AudioContext === 'undefined') return;
  let audio: Audio | null = null;
  const gesture = (): void => {
    if (audio) {
      audio.wake();
      return;
    }
    try {
      audio = begin(prefs);
    } catch (error) {
      // `new AudioContext()` can throw (too many contexts, no output device): the next gesture tries again.
      console.error('audio failed to start', error);
    }
  };
  gesture();
  for (const g of WAKE) addEventListener(g, gesture, true);
}
