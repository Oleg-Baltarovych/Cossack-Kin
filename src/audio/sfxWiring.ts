// What plays the SFX (M7-10, SPEC §7.3, Q6): the store's batches (`cuesOf`), the raid chest's lid (`CHEST_OPEN_EVENT`),
// the builders' knocks of the world on screen, and `ui_click` — on an enabled button whose action made no sound of its
// own, and on the release of the «Звуки» slider at its new level. Reads only. Written against narrow types (a document,
// the prefs, the store, a clock and a player), so the unit tests drive it with jsdom and fakes.
import type { GameStore } from '../core/store.ts';
import type { PrefsStore } from '../ui/prefs.ts';
import { CHEST_OPEN_EVENT, MIX, SFX, type SfxId } from './config.ts';
import { cuesOf, knockMix } from './cues.ts';
import type { PlayOptions } from './sfxVoices.ts';

export interface SfxWiring {
  /** A builders' knock at world x, placed in `view` (the scene the sound last read: 4 Hz, so up to 250 ms stale). */
  readonly knock: (x: number, view: { readonly camX: number; readonly viewW: number } | undefined) => void;
}

export interface SfxWiringDeps {
  readonly clock: { readonly currentTime: number };
  /** The sfx bus sounds (slider above 0, on the page, not hushed). */
  readonly active: () => boolean;
  /** Plays a sound (the bank may not be made yet: then nothing). */
  readonly play: (id: SfxId, o: PlayOptions) => void;
  readonly doc: Pick<Document, 'addEventListener'>;
  readonly prefs: Pick<PrefsStore, 'get' | 'subscribe'>;
  readonly store: Pick<GameStore, 'onEvents'>;
  /** Runs `f` after the event being dispatched now (a macrotask). Default `setTimeout`. */
  readonly later?: (f: () => void) => void;
}

const enabled = (b: Element): boolean => !b.matches(':disabled') && b.getAttribute('aria-disabled') !== 'true';

export function wireSfx(d: SfxWiringDeps): SfxWiring {
  const later =
    d.later ??
    ((f: () => void): void => {
      setTimeout(f);
    });
  const cue = (id: SfxId, delayMs = 0, mix?: { readonly pan: number; readonly gain: number }): void => {
    if (d.active()) d.play(id, { when: d.clock.currentTime + (SFX.leadMs + delayMs) / 1000, ...mix });
  };

  // The player's batch with a sound of its own in this event's dispatch: its button needs no `ui_click`. A lazy action
  // group not loaded yet dispatches later (its chunk first): that button clicks, then its own sound follows.
  let sounded = false;
  d.store.onEvents((events, byPlayer) => {
    const cues = cuesOf(events, byPlayer);
    for (const c of cues) if (!c.ui) cue(c.id);
    if (cues.length > 0 && byPlayer && !sounded) {
      sounded = true;
      // Cleared after the whole dispatch (React's root listener runs before the document's).
      later(() => {
        sounded = false;
      });
    }
  });

  let clickAt = Number.NEGATIVE_INFINITY;
  const click = (delayMs = 0): void => {
    const t = d.clock.currentTime;
    if (t - clickAt < SFX.clickGapMs / 1000) return;
    clickAt = t;
    cue('ui_click', delayMs);
  };
  d.doc.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    if (b && enabled(b) && !sounded) click();
  });

  // The «Звуки» slider: the range input whose own `input` moved the sfx pref (a pref set by code clicks nothing). Its
  // `change` comes on the release: the click sounds once its bus has glided to the new level.
  let input: EventTarget | null = null;
  let moved: EventTarget | null = null;
  let sfx = d.prefs.get().sfx;
  d.doc.addEventListener(
    'input',
    (e) => {
      input = e.target;
      later(() => {
        input = null;
      });
    },
    true,
  );
  d.prefs.subscribe(() => {
    const now = d.prefs.get().sfx;
    if (now !== sfx && input) moved = input;
    sfx = now;
  });
  d.doc.addEventListener('change', (e) => {
    if (moved === null || e.target !== moved) return;
    moved = null;
    click(MIX.volumeRampMs);
  });

  // The chest's lid (its window's moment, not the claim's).
  d.doc.addEventListener(CHEST_OPEN_EVENT, () => {
    cue('chest_open');
  });

  return {
    knock: (x, view) => {
      const mix = view ? knockMix(x, view) : null;
      if (mix) cue('build_hammer', 0, mix);
    },
  };
}
