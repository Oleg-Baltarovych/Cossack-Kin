// The music director (M7-08, SPEC §7.1, AC 1): plays the theme the scene wants (`theme.ts` `themeOf`: the land on
// screen — a land on view too, Q7 — by day or by night) and switches it with a crossfade of two playbacks on a bar line:
// the new theme or variant starts on its own scheduler at the old one's hand-over bar (`Scheduler.handover`: a clean bar
// line not placed yet), the old one places only its carried drone from there and fades out over `THEME.crossfadeMs`,
// then its nodes are released. A day ↔ night switch goes on from the same place in the song; a land's theme starts from
// its beginning. The variant has a hysteresis (`nightGate`); a land change switches at the next bar. One crossfade at a
// time (a change during one waits for its end: at most two playbacks, two note caches). A wanted theme whose song or
// opening buffers are not ready yet waits — the music playing goes on, never cut. Places notes and switches only while
// the music bus sounds and the context runs; a fade that ends while the bus is silent still releases the old playback. Clock, song loading and voices are injected: the live page (`audio.ts`), the offline render
// (`debug.ts`) and the unit tests drive the same logic.
import type { EnvPoint } from './dsp/envelope.ts';
import { moodOf } from './mood.ts';
import { createScheduler, type Scheduler } from './scheduler.ts';
import type { Song, TimedNote, Variant } from './song.ts';
import type { SongId } from './songs/index.ts';
import { crossfadePlan, nightGate, sameTheme, type Crossfade, type Theme } from './theme.ts';

/** One playback's graph (`voices.ts` `Music`). */
export interface Voices {
  readonly play: (note: TimedNote, when: number) => void;
  readonly fade: (points: readonly EnvPoint[]) => void;
  readonly release: (t: number) => void;
}

export interface DirectorOptions {
  /** The audio clock (s) and whether it runs. */
  readonly clock: { readonly currentTime: number; readonly state: string };
  /** The music bus sounds (`Audio.active('music')`). */
  readonly active: () => boolean;
  /** The theme the scene wants now (none: keep what plays). */
  readonly want: () => Theme | undefined;
  /** The song, if its chunk is loaded (else asks for it). */
  readonly load: (id: SongId) => Song | undefined;
  /** Its note cache made the opening's buffers (prepares the cache on the first ask). */
  readonly ready: (id: SongId, song: Song) => boolean;
  /** A playback's graph, its level preset at `level`. */
  readonly start: (song: Song, id: SongId, variant: Variant, level: number) => Voices;
}

export interface DirectorState {
  /** The theme playing (or about to start); null before the first. */
  readonly theme: Theme | null;
  /** Its scheduler has placed its start. */
  readonly playing: boolean;
  /** The last crossfade (null before the first switch). */
  readonly crossfade: Crossfade | null;
}

export interface Director {
  /** One timer tick (`SCHEDULER.intervalMs`). */
  readonly tick: () => void;
  readonly state: () => DirectorState;
}

interface Playback {
  readonly theme: Theme;
  /** Its level once any crossfade into it is over (its mood's gain). */
  readonly level: number;
  readonly scheduler: Scheduler;
  readonly voices: Voices;
}

export function createDirector(o: DirectorOptions): Director {
  let current: Playback | null = null;
  let fading: { readonly playback: Playback; readonly plan: Crossfade } | null = null;
  let last: Crossfade | null = null;
  let gate: ((raw: Variant, now: number) => Variant) | null = null;

  const begin = (theme: Theme, song: Song, start: number, from?: { when: number; step: number }): Playback => {
    const voices = o.start(song, theme.song, theme.variant, start);
    const scheduler = createScheduler({
      ctx: o.clock,
      song,
      variant: theme.variant,
      play: voices.play,
      ...(from ? { from } : {}),
    });
    return { theme, level: moodOf(song, theme.variant).gain, scheduler, voices };
  };

  /** The wanted theme, its variant through the night boundary's hysteresis. */
  const wanted = (now: number): Theme | undefined => {
    const raw = o.want();
    if (!raw) return undefined;
    gate ??= nightGate(raw.variant);
    return { song: raw.song, variant: gate(raw.variant, now) };
  };

  const switchTo = (next: Theme, now: number): void => {
    const song = o.load(next.song);
    if (!song || !o.ready(next.song, song)) return;
    const old = current;
    if (!old) {
      current = begin(next, song, moodOf(song, next.variant).gain);
      return;
    }
    const bar = old.scheduler.handover();
    if (!bar) return;
    const plan = crossfadePlan(now, bar.when, { from: old.level, to: moodOf(song, next.variant).gain });
    old.voices.fade(plan.out);
    old.scheduler.end(plan.at, plan.end);
    fading = { playback: old, plan };
    last = plan;
    // The same song goes on from the hand-over bar; another land's theme starts from its beginning.
    current = begin(next, song, old.level, { when: plan.at, step: next.song === old.theme.song ? bar.step : 0 });
    current.voices.fade(plan.in);
  };

  return {
    tick: () => {
      if (o.clock.state !== 'running') return;
      const now = o.clock.currentTime;
      // The fade runs on the audio clock whether the bus sounds or not: a crossfade that ended while the music bus is
      // silent (slider 0, hushed) still releases the old playback's nodes — its drone would run on, unheard.
      if (fading && now >= fading.plan.end) {
        fading.playback.voices.release(Math.max(now, fading.plan.release));
        fading = null;
      }
      if (!o.active()) return;
      const next = wanted(now);
      if (next && !fading && !(current && sameTheme(current.theme, next))) switchTo(next, now);
      fading?.playback.scheduler.tick();
      current?.scheduler.tick();
    },
    state: () => ({ theme: current?.theme ?? null, playing: current?.scheduler.started() ?? false, crossfade: last }),
  };
}
