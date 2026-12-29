// The lazy `audio` chunk's entry (ADR 025, plan M7-03): `ui/audioHost.ts` imports it after the first user gesture.
// Makes the one live AudioContext and its manager, follows the device-pref sliders live and the page's lifecycle (fade
// → suspend in the background, resume → fade in back; hushed while a rewarded ad shows, M7-11), and on later gestures
// resumes a context the browser kept suspended. Then plays the theme of the land on screen, by day or by night
// (M7-05…08): the director (`director.ts`) loads its song chunk, waits for the note cache to make the opening's plucked
// buffers in idle slices, and crossfades to another theme or variant on a bar line when the scene changes, and plays
// the ambience of what the camera sees (M7-09) — both read the world on screen through `WorldApp.soundScene()`
// (`render/onScreen.ts`, a lazy import of the render entry) — and plays the SFX (M7-10): the store's batches (`cues.ts`
// `cuesOf`), the knocks, the bird and the thunder of the world on screen (`listenCues`), `ui_click` on an enabled
// button with no sound of its own (Q6) and on the «Звуки» slider's release, at its new level.
// Reads only; writes nothing anywhere. Called once per page: its listeners and timer live as long as the page does.
import type { GameStore } from '../core/store.ts';
import type { PrefsStore } from '../ui/prefs.ts';
import { AMBIENCE, NOTE_CACHE, SCHEDULER, SFX, SONG_LOAD, THEME, type SfxId } from './config.ts';
import { createSfx, type Sfx } from './sfxVoices.ts';
import { wireSfx } from './sfxWiring.ts';
import { createDirector } from './director.ts';
import { createAudio, followAds, followPage } from './manager.ts';
import { moodOf } from './mood.ts';
import { createNoteCache, residentCaches, type NoteCache } from './noteCache.ts';
import type { SoundScene } from '../render/scene.ts';
import type { Song } from './song.ts';
import { SONGS, type SongId } from './songs/index.ts';
import type { Variant } from './song.ts';
import { themeOf, variantAt } from './theme.ts';
import { ambienceTarget } from './ambience.ts';
import { createAmbience } from './ambienceVoices.ts';
import { createMusic, createRoom, pcmBuffer } from './voices.ts';

/**
 * Gestures that may carry user activation: on touch it comes with pointerup/touchend/click, not pointerdown — and the
 * context was made after an async import, outside the gesture that loaded it, so it may have started suspended.
 */
const WAKE = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

type Prefs = Pick<PrefsStore, 'get' | 'subscribe'>;
type Store = Pick<GameStore, 'onEvents'>;

/** Dev/test: tick durations kept for the p95 (`__CK_AUDIO__.live().tickMs`). */
const TICK_SAMPLES = 2_000;
const PLAYED_KEPT = 50;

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
function begin(prefs: Prefs, store: Store): { readonly wake: () => void } {
  const ctx = new AudioContext();
  const audio = createAudio(ctx, prefs.get());
  prefs.subscribe(() => {
    audio.setVolumes(prefs.get());
  });
  followPage(audio, document, window);
  followAds(audio, document);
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
  /** Dev/test (`__CK_AUDIO__.pin`): scene fields pinned over the world's (the perf spec's day → night). */
  let pinned: Partial<SoundScene> | null = null;
  /** The scene, read every `AMBIENCE.sceneEveryMs` (SPEC §7.1: 4 Hz) — the music, the ambience and the knocks share it. */
  let scene: SoundScene | undefined;
  // The SFX (M7-10): the bank is made once the sfx bus first sounds and the song's opening is made (`tick`); cues before
  // it are silent. What plays them: `sfxWiring.ts`.
  let sfx: Sfx | null = null;
  /** Dev/test (`?sfx=idle`, the perf spec's control): no SFX bank is made and no cue plays; the other buses sound. */
  const sfxIdle = __CK_DEBUG__ && new URLSearchParams(location.search).get('sfx') === 'idle';
  /** Dev/test: the last sounds played (`__CK_AUDIO__.live().sfx.played`). */
  const playedIds: SfxId[] = [];
  const sfxCues = wireSfx({
    clock: ctx,
    active: () => audio.active('sfx'),
    play: (id, o) => {
      const played = sfx?.play(id, o);
      if (__CK_DEBUG__ && played && playedIds.push(id) > PLAYED_KEPT) playedIds.shift();
    },
    doc: document,
    prefs,
    store,
    raining: () => sceneOf()?.weather === 'rain',
  });
  // The world on screen (M7-09: `WorldApp.soundScene()`), through a lazy import of the render entry — loaded already
  // when a world is up, so it costs no start bytes and no fetch; a failed import is asked again on a later gesture.
  let sceneOf: () => SoundScene | undefined = () => undefined;
  const world = songLoader(
    () => import('../render/index.ts'),
    (m) => {
      sceneOf = m.soundSceneOnScreen;
      // Its moments (the builders' knocks, the bird, the lightning), placed in the view of their own frame.
      m.listenCues((c) => {
        sfxCues.world(c, sceneOf());
      });
    },
  );
  world();
  const read = (): void => {
    const s = sceneOf();
    scene = __CK_DEBUG__ && s && pinned ? { ...s, ...pinned } : s;
  };
  /** The music's variant, held through the night band (`variantAt`). */
  let variant: Variant | undefined;
  const director = createDirector({
    clock: ctx,
    active: () => audio.active('music'),
    want: () => {
      if (!scene) return undefined;
      variant = variantAt(scene.minutes, scene.sky, variant);
      return themeOf(scene.land, variant);
    },
    load,
    ready: (id, song) => cacheOf(id, song).ready(song, NOTE_CACHE.openingSec),
    start: (song, id, variant, level) =>
      createMusic(ctx, bus, room, cacheOf(id, song), { mood: moodOf(song, variant), level }),
  });
  // The ambience (M7-09): its layers follow the scene while the ambience bus sounds; silent (slider 0, away, hushed) —
  // every layer glides to 0, its chains stop and no grain is placed.
  const ambience = createAmbience(ctx, audio.bus('ambience'));
  const every = Math.max(1, Math.round(AMBIENCE.sceneEveryMs / SCHEDULER.intervalMs));
  let ticks = 0;
  /** Dev/test: the ticks' main-thread ms since the start or the last `resetTicks()` (the last `TICK_SAMPLES` kept). */
  const tickMs = { sum: 0, n: 0, max: 0, samples: [] as number[] };
  const startedAt = ctx.currentTime;
  const run = (): void => {
    if (ticks++ % every === 0) {
      read();
      const gains = ambienceTarget(audio.active('ambience'), scene);
      if (gains) ambience.set(gains, scene);
    }
    director.tick();
    if (ctx.state === 'running') ambience.tick();
    // The SFX bank: on the first sounding sfx bus, after the music's opening (its buffers first), or without music.
    if (
      !sfx &&
      !sfxIdle &&
      audio.active('sfx') &&
      (director.state().playing || !audio.active('music') || ctx.currentTime - startedAt > SFX.bankWaitSec)
    )
      sfx = createSfx(ctx, audio.bus('sfx'));
  };
  const tick = __CK_DEBUG__
    ? (): void => {
        const t0 = performance.now();
        run();
        const ms = performance.now() - t0;
        tickMs.sum += ms;
        tickMs.n += 1;
        tickMs.max = Math.max(tickMs.max, ms);
        if (tickMs.samples.push(ms) > TICK_SAMPLES) tickMs.samples.shift();
      }
    : run;
  setInterval(tick, SCHEDULER.intervalMs);
  if (__CK_DEBUG__)
    void import('./debug.ts').then((m) => {
      m.installAudioDebug(
        () => {
          const { theme, playing } = director.state();
          const resident = [...caches.values()];
          return {
            state: ctx.state,
            song: theme?.song ?? null,
            variant: theme?.variant ?? null,
            bytes: resident.reduce((sum, c) => sum + c.bytes(), 0),
            pending: resident.length === 0 ? -1 : resident.reduce((sum, c) => sum + c.pending(), 0),
            playing,
            scene: scene ? { land: scene.land, minutes: scene.minutes, weather: scene.weather } : null,
            ambience: ambience.live(),
            tickMs: {
              mean: tickMs.n > 0 ? tickMs.sum / tickMs.n : 0,
              max: tickMs.max,
              p95: [...tickMs.samples].sort((a, b) => a - b)[Math.floor(tickMs.samples.length * 0.95)] ?? 0,
            },
            bankSliceMs: ambience.longestSliceMs(),
            sfx: {
              ready: sfx?.ready() ?? false,
              bytes: sfx?.bytes() ?? 0,
              sliceMs: sfx?.longestSliceMs() ?? 0,
              played: [...playedIds],
            },
          };
        },
        (p) => {
          pinned = p;
        },
        () => {
          Object.assign(tickMs, { sum: 0, n: 0, max: 0, samples: [] });
        },
      );
    });
  return {
    wake: () => {
      audio.wake();
      world();
      for (const loader of loaders.values()) loader();
    },
  };
}

/** `startAudio` ran: the page has its one context (a second call — a remount — changes nothing). */
let started = false;

/**
 * Starts the sound now, or — if the device refused a context — on a later gesture. No Web Audio: silent. Once per page:
 * App's game is made once (`main.tsx`), but a remount (StrictMode, HMR) must never make a second context.
 */
export function startAudio(prefs: Prefs, store: Store): void {
  if (started || typeof AudioContext === 'undefined') return;
  started = true;
  let audio: { readonly wake: () => void } | null = null;
  const gesture = (): void => {
    if (audio) {
      audio.wake();
      return;
    }
    try {
      audio = begin(prefs, store);
    } catch (error) {
      // `new AudioContext()` can throw (too many contexts, no output device): the next gesture tries again.
      console.error('audio failed to start', error);
    }
  };
  gesture();
  for (const g of WAKE) addEventListener(g, gesture, true);
}
