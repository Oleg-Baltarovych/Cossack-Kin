// The lazy `audio` chunk's entry (ADR 025, plan M7-03): `ui/audioHost.ts` imports it after the first user gesture.
// Makes the one live AudioContext and its manager, follows the device-pref sliders live and the page's lifecycle
// (fade → suspend in the background, resume → fade in back), and on later gestures resumes a context the browser kept
// suspended. Then plays the theme of the land on screen, by day or by night (M7-05…08): the director (`director.ts`)
// loads its song chunk, waits for the note cache to make the opening's plucked buffers in idle slices, and crossfades
// to another theme or variant on a bar line when the scene changes (`scene.ts`: the land and the phase). Reads only;
// writes nothing anywhere. Called once per page: its listeners, timer and observer live as long as the page does.
import type { PrefsStore } from '../ui/prefs.ts';
import { NOTE_CACHE, SCHEDULER, SONG_LOAD, THEME } from './config.ts';
import { createDirector } from './director.ts';
import { createAudio, followPage } from './manager.ts';
import { moodOf } from './mood.ts';
import { createNoteCache, residentCaches, type NoteCache } from './noteCache.ts';
import { domScene } from './scene.ts';
import type { Song } from './song.ts';
import { SONGS, type SongId } from './songs/index.ts';
import { themeOf } from './theme.ts';
import { createMusic, createRoom, pcmBuffer } from './voices.ts';

/**
 * Gestures that may carry user activation: on touch it comes with pointerup/touchend/click, not pointerdown — and the
 * context was made after an async import, outside the gesture that loaded it, so it may have started suspended.
 */
const WAKE = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

type Prefs = Pick<PrefsStore, 'get' | 'subscribe'>;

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

/** The live audio and what a later gesture does: wake the context, ask again for a song that failed to load. */
function begin(prefs: Prefs): { readonly wake: () => void } {
  const ctx = new AudioContext();
  const audio = createAudio(ctx, prefs.get());
  prefs.subscribe(() => {
    audio.setVolumes(prefs.get());
  });
  followPage(audio, document, window);
  if (document.visibilityState === 'hidden') audio.pause();

  const bus = audio.bus('music');
  const room = createRoom(ctx, bus);
  // Songs: each chunk loaded once, on the first ask; a failed one is asked again on a later gesture (`wake`).
  const songs = new Map<SongId, Song>();
  const loaders = new Map<SongId, () => void>();
  const load = (id: SongId): Song | undefined => {
    const known = songs.get(id);
    if (known) return known;
    if (!loaders.has(id)) {
      const loader = songLoader(SONGS[id], (song) => songs.set(id, song));
      loaders.set(id, loader);
      loader();
    }
    return undefined;
  };
  // The playing theme's cache is never dropped; a dropped one stops making buffers.
  const caches = residentCaches<NoteCache<AudioBuffer>>(THEME.residentSongs, (c) => {
    c.cancel();
  });
  const cacheOf = (id: SongId, song: Song): NoteCache<AudioBuffer> =>
    caches.get(
      id,
      () => {
        const c = createNoteCache({ wrap: pcmBuffer(ctx) });
        c.prepare(song);
        return c;
      },
      director.state().theme?.song,
    );
  // The temporary DOM sources of the land and the phase (M7-09: `WorldApp.soundScene()`).
  const scene = domScene(() => document.getElementById('world'));
  const director = createDirector({
    clock: ctx,
    active: () => audio.active('music'),
    want: () => {
      const { land, phase } = scene.read();
      return themeOf(land, phase);
    },
    load,
    ready: (id, song) => cacheOf(id, song).ready(song, NOTE_CACHE.openingSec),
    start: (song, id, variant, level) =>
      createMusic(ctx, bus, room, cacheOf(id, song), { mood: moodOf(song, variant), level }),
  });
  setInterval(director.tick, SCHEDULER.intervalMs);
  if (__CK_DEBUG__)
    void import('./debug.ts').then((m) => {
      m.installAudioDebug(() => {
        const { theme, playing } = director.state();
        const resident = [...caches.values()];
        return {
          state: ctx.state,
          song: theme?.song ?? null,
          variant: theme?.variant ?? null,
          bytes: resident.reduce((sum, c) => sum + c.bytes(), 0),
          pending: resident.length === 0 ? -1 : resident.reduce((sum, c) => sum + c.pending(), 0),
          playing,
        };
      });
    });
  return {
    wake: () => {
      audio.wake();
      for (const loader of loaders.values()) loader();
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
