// The lazy `audio` chunk's entry (ADR 025, plan M7-03): `ui/audioHost.ts` imports it after the first user gesture.
// Makes the one live AudioContext and its manager, follows the device-pref sliders live and the page's lifecycle
// (fade → suspend in the background, resume → fade in back), and on later gestures resumes a context the browser kept
// suspended. Then loads the song chunk of the land on screen and plays it (M7-05…07): the note cache makes the plucked
// buffers in idle slices, the look-ahead scheduler places the notes on the music bus, by day or by night. Reads only; writes
// nothing anywhere. Called once per page: its listeners and subscription live as long as the page does.
import type { PrefsStore } from '../ui/prefs.ts';
import { NOTE_CACHE, SONG_LOAD } from './config.ts';
import { createAudio, followPage, type Audio } from './manager.ts';
import { moodOf } from './mood.ts';
import { createNoteCache, type NoteCache } from './noteCache.ts';
import { startScheduler } from './scheduler.ts';
import type { Song, Variant } from './song.ts';
import { SONGS, songOf, type SongId } from './songs/index.ts';
import { createMusic, pcmBuffer } from './voices.ts';

/**
 * Gestures that may carry user activation: on touch it comes with pointerup/touchend/click, not pointerdown — and the
 * context was made after an async import, outside the gesture that loaded it, so it may have started suspended.
 */
const WAKE = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

type Prefs = Pick<PrefsStore, 'get' | 'subscribe'>;

/**
 * Day or night of the music (M7-06): the phase the DOM UI already keeps on `<html data-phase>` (the game clock in its
 * zone, `?time=` pinned — `ui/components/DocumentPhase.tsx`), read, never written; dusk plays the day. Temporary
 * (start budget): M7-09 removes this read — the phase comes from `WorldApp.soundScene()`.
 */
const variant = (): Variant => (document.documentElement.dataset['phase'] === 'night' ? 'night' : 'day');

/** An element whose `data-*` the audio reads. */
type Watched = Pick<HTMLElement, 'dataset'> & Node;

/**
 * The theme of the land whose world is on screen (M7-07): the land the world keeps on its host, `#world[data-world-land]`
 * (`render/landClaim.ts`; a land on view counts — SPEC §7.1 Q7, the sound follows the world on screen), read, never
 * written. Before the world is up, waits for it; a land with no theme yet keeps it waiting (no music, by design). A
 * world that failed to start (`page[data-ready="error"]`, `render/index.ts`) ends the wait with a rejection: the song
 * loader then asks again on a later gesture (`SONG_LOAD.tries`), after the world's own retry, instead of staying busy
 * behind an observer that would never answer. Temporary, like `variant` (start budget): M7-08 switches themes off this
 * same source; M7-09 removes it (and the render's `data-world-land` write) — the land comes from `WorldApp.soundScene()`.
 */
export function worldSong(host: Watched, page: Watched = document.body): Promise<SongId> {
  return new Promise((done, fail) => {
    const settled = (): boolean => {
      const id = songOf(host.dataset['worldLand']);
      if (id !== undefined) done(id);
      else if (page.dataset['ready'] === 'error') fail(new Error('the world failed to start: no land for the theme'));
      else return false;
      return true;
    };
    if (settled()) return;
    const watch = new MutationObserver(() => {
      if (settled()) watch.disconnect();
    });
    watch.observe(host, { attributes: true, attributeFilter: ['data-world-land'] });
    watch.observe(page, { attributes: true, attributeFilter: ['data-ready'] });
  });
}

/**
 * The song plays once its bus sounds and the note buffers of its opening (`NOTE_CACHE.openingSec`) are made: the
 * scheduler starts the song at its first bar then, so the opening plucks are never skipped; the rest of the cache is
 * made meanwhile, in order of first use (the master's 3 s fade-in covers the wait).
 */
export const musicActive =
  <S>(audio: Pick<Audio, 'active'>, cache: { ready(song: S, sec: number): boolean }, song: S) =>
  (): boolean =>
    audio.active('music') && cache.ready(song, NOTE_CACHE.openingSec);

/**
 * Loads a song chunk and hands it to `use` once; returns the call for each gesture: it starts a load if none is
 * running and none succeeded, at most `SONG_LOAD.tries` times (a chunk that failed — offline — is asked again on a
 * later gesture, never twice at a time).
 */
export function songLoader<T>(load: () => Promise<T>, use: (song: T) => void): () => void {
  let tries = 0;
  let busy = false;
  let done = false;
  return () => {
    if (busy || done || tries >= SONG_LOAD.tries) return;
    busy = true;
    tries += 1;
    load().then(
      (song) => {
        done = true;
        use(song);
      },
      (error: unknown) => {
        busy = false;
        console.error('song failed to load', error);
      },
    );
  };
}

/** The playing song: its note cache, and whether the scheduler places notes now (the start gate). */
interface Playing {
  readonly cache: NoteCache<AudioBuffer>;
  readonly active: () => boolean;
}

function playSong(ctx: AudioContext, audio: Audio<GainNode>, song: Song): Playing {
  const cache = createNoteCache({ wrap: pcmBuffer(ctx) });
  cache.prepare(song);
  const music = createMusic(ctx, audio.bus('music'), cache, { mood: moodOf(song, variant()) });
  const active = musicActive(audio, cache, song);
  startScheduler({
    ctx,
    song,
    variant,
    onTick: (v) => {
      music.follow(moodOf(song, v));
    },
    active,
    play: music.play,
  });
  return { cache, active };
}

/** The live audio and what a later gesture does: wake the context, ask again for a song that failed to load. */
function begin(prefs: Prefs): { readonly wake: () => void } {
  const ctx = new AudioContext();
  const audio = createAudio(ctx, prefs.get());
  prefs.subscribe(() => {
    audio.setVolumes(prefs.get());
  });
  followPage(audio, document, window);
  if (document.visibilityState === 'hidden') audio.pause();
  // The theme of the land on screen (`worldSong`; M7-08 switches it when the land changes).
  let playing: Playing | null = null;
  let id: SongId | null = null;
  const song = songLoader(
    async () => {
      // App renders `#world` before any gesture can load this chunk: none is a broken page, a load error to retry.
      const host = document.getElementById('world');
      if (!host) throw new Error('no #world host for the theme');
      id = await worldSong(host);
      return SONGS[id]();
    },
    (s) => {
      playing = playSong(ctx, audio, s);
    },
  );
  song();
  if (__CK_DEBUG__)
    void import('./debug.ts').then((m) => {
      m.installAudioDebug(() => ({
        state: ctx.state,
        song: id,
        bytes: playing?.cache.bytes() ?? 0,
        pending: playing?.cache.pending() ?? -1,
        playing: playing?.active() ?? false,
      }));
    });
  return {
    wake: () => {
      audio.wake();
      song();
    },
  };
}

/** Starts the sound now, or — if the device refused a context — on a later gesture. No Web Audio: silent. */
export function startAudio({ prefs }: { readonly prefs: Prefs }): void {
  if (typeof AudioContext === 'undefined') return;
  let audio: { readonly wake: () => void } | null = null;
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
