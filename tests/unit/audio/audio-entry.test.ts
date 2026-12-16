// M7-05/06 review: the audio chunk's entry — the song waits for the note buffers of its opening (no plucks dropped in
// the opening bars; the rest is made meanwhile, in order of first use), and
// a song chunk that failed to load is asked for again once, on a later gesture, never twice at a time.
import { describe, expect, it } from 'vitest';
import { musicActive, songLoader } from '../../../src/audio/audio.ts';
import { NOTE_CACHE, SONG_LOAD } from '../../../src/audio/config.ts';
import type { Song } from '../../../src/audio/song.ts';
import { TINY } from './songs.ts';

describe('musicActive', () => {
  it('the scheduler starts only once the bus sounds and the opening note buffers are made', () => {
    let bus = true;
    let opening = false;
    const asked: number[] = [];
    const active = musicActive(
      { active: () => bus },
      {
        ready: (_song: Song, sec: number) => {
          asked.push(sec);
          return opening;
        },
      },
      TINY,
    );
    expect(active()).toBe(false);
    opening = true;
    expect(active()).toBe(true);
    expect(new Set(asked)).toEqual(new Set([NOTE_CACHE.openingSec]));
    bus = false;
    expect(active()).toBe(false);
  });
});

/** A load whose answers the test gives: `settle(i, ok)` settles call i. */
function loads() {
  const calls: { ok: (v: string) => void; fail: (e: Error) => void }[] = [];
  const load = (): Promise<string> =>
    new Promise((ok, fail) => {
      calls.push({ ok, fail });
    });
  return { calls, load };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('songLoader', () => {
  it('loads once; a call while it is loading or after it loaded asks nothing more', async () => {
    const { calls, load } = loads();
    const got: string[] = [];
    const want = songLoader(load, (s) => got.push(s));
    want();
    want();
    expect(calls).toHaveLength(1);
    calls[0]?.ok('khortytsia');
    await flush();
    want();
    expect(calls).toHaveLength(1);
    expect(got).toEqual(['khortytsia']);
  });

  it(`a failed load is tried again on the next call, at most SONG_LOAD.tries (${String(SONG_LOAD.tries)}) times`, async () => {
    const { calls, load } = loads();
    const got: string[] = [];
    const want = songLoader(load, (s) => got.push(s));
    for (let i = 0; i < SONG_LOAD.tries; i++) {
      want();
      expect(calls).toHaveLength(i + 1);
      calls[i]?.fail(new Error('offline'));
      await flush();
    }
    want();
    expect(calls).toHaveLength(SONG_LOAD.tries);
    expect(got).toEqual([]);
  });
});
