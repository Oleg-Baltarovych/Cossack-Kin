// @vitest-environment jsdom
// M7-07: the music plays the theme of the land whose world is on screen — the land the world keeps on its host
// (`#world[data-land]`, render/index.ts); before the world is up it waits for it, and a land with no theme yet plays
// none.
import { describe, expect, it } from 'vitest';
import { worldSong } from '../../../src/audio/audio.ts';

const settled = async <T>(p: Promise<T>): Promise<T | 'pending'> =>
  Promise.race([
    p,
    new Promise<'pending'>((done) =>
      setTimeout(() => {
        done('pending');
      }, 20),
    ),
  ]);

describe('worldSong', () => {
  it('picks the theme of the land already on the host', async () => {
    const host = document.createElement('div');
    host.dataset['land'] = 'velykyi-luh';
    expect(await worldSong(host)).toBe('velykyi-luh');
    host.dataset['land'] = 'khortytsia';
    expect(await worldSong(host)).toBe('khortytsia');
  });

  it('waits for the world: the land written later picks the theme', async () => {
    const host = document.createElement('div');
    const song = worldSong(host);
    expect(await settled(song)).toBe('pending');
    host.dataset['land'] = 'velykyi-luh';
    expect(await song).toBe('velykyi-luh');
  });

  it('a land with no theme picks none (waits on)', async () => {
    const host = document.createElement('div');
    host.dataset['land'] = 'bazavluk';
    const song = worldSong(host);
    expect(await settled(song)).toBe('pending');
    host.dataset['land'] = 'khortytsia';
    expect(await song).toBe('khortytsia');
  });
});
