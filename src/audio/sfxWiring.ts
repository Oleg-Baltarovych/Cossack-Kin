// What plays the SFX (M7-10, SPEC §7.3, Q6): the store's batches (`cuesOf`), the raid chest's lid (`CHEST_OPEN_EVENT`),
// the world on screen (the builders' knocks; the slot's bird and the thunder, M6-16), and `ui_click` — on an enabled
// button whose action made no sound of its own, and on the release of the «Звуки» slider at its new level.
// Reads only. Written against narrow types (a document, the prefs, the store, a clock and a player), so the unit tests
// drive it with jsdom and fakes.
import type { GameStore } from '../core/store.ts';
import type { PrefsStore } from '../ui/prefs.ts';
import type { WorldCue } from '../render/scene.ts';
import { CHEST_OPEN_EVENT, CUE_SFX, MIX, SFX, SFX_VOICE, type SfxId } from './config.ts';
import { cuesOf, knockMix, thunderMix } from './cues.ts';
import type { PlayOptions } from './sfxVoices.ts';

export interface SfxWiring {
  /**
   * A moment of the world on screen: a knock or a bird's cry placed in `view`; a strike's thunder after its delay, if
   * then it still rains there, the bus sounds and the page has not been away — one at a time.
   */
  readonly world: (cue: WorldCue, view: { readonly camX: number; readonly viewW: number } | undefined) => void;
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
  /** Rain falls in the world on screen now. */
  readonly raining: () => boolean;
  /** Runs `f` after the event being dispatched now (a macrotask), or `ms` later. Default `setTimeout`. */
  readonly later?: (f: () => void, ms?: number) => void;
}

/** How long the thunder's buffer rolls at rate 1 (ms). */
const THUNDER_MS = Math.max(...SFX_VOICE.layers.thunder.map((l) => l.at + l.ms));

const enabled = (b: Element): boolean => !b.matches(':disabled') && b.getAttribute('aria-disabled') !== 'true';

export function wireSfx(d: SfxWiringDeps): SfxWiring {
  const later =
    d.later ??
    ((f: () => void, ms?: number): void => {
      setTimeout(f, ms);
    });
  const cue = (id: SfxId, delayMs = 0, mix?: Omit<PlayOptions, 'when'>): void => {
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

  /** The flight of the last cry: a world built anew (another land and back) meets the same bird again. */
  let cried: number | null = null;
  // The thunder waits on a timer, not on the audio clock: what is placed ahead cannot be taken back.
  let waiting = 0;
  /** Audio time the last thunder is over. */
  let rollsUntil = Number.NEGATIVE_INFINITY;
  d.doc.addEventListener('visibilitychange', () => {
    waiting += 1;
  });
  const thunder = (far: number): void => {
    const t = d.clock.currentTime;
    if (!d.active() || t < rollsUntil) return;
    const { delayMs, ...mix } = thunderMix(far);
    rollsUntil = t + (delayMs + THUNDER_MS / mix.rate) / 1000;
    const mine = ++waiting;
    later(() => {
      if (mine === waiting && d.raining()) cue('thunder', 0, mix);
    }, delayMs);
  };

  return {
    world: (c, view) => {
      if (c.kind === 'thunder') {
        thunder(c.far);
        return;
      }
      if (c.kind !== 'knock') {
        if (c.slot === cried) return;
        cried = c.slot;
      }
      const mix = view ? knockMix(c.x, view) : null;
      if (mix) cue(CUE_SFX[c.kind], 0, mix);
    },
  };
}
