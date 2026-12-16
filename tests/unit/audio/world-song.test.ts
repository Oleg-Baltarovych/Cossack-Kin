// @vitest-environment jsdom
// M7-07: the music plays the theme of the land whose world is on screen — the land the world keeps on its host
// (`#world[data-world-land]`, render/index.ts); before the world is up it waits for it, and a land with no theme yet plays
// none.
import { describe, expect, it, vi } from 'vitest';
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
    host.dataset['worldLand'] = 'velykyi-luh';
    expect(await worldSong(host)).toBe('velykyi-luh');
    host.dataset['worldLand'] = 'khortytsia';
    expect(await worldSong(host)).toBe('khortytsia');
  });

  it('waits for the world: the land written later picks the theme', async () => {
    const host = document.createElement('div');
    const song = worldSong(host);
    expect(await settled(song)).toBe('pending');
    host.dataset['worldLand'] = 'velykyi-luh';
    expect(await song).toBe('velykyi-luh');
  });

  it('a land with no theme picks none (waits on)', async () => {
    const host = document.createElement('div');
    host.dataset['worldLand'] = 'bazavluk';
    const song = worldSong(host);
    expect(await settled(song)).toBe('pending');
    host.dataset['worldLand'] = 'khortytsia';
    expect(await song).toBe('khortytsia');
  });

  // A world that failed to start (`body[data-ready="error"]`) never writes its land: the wait ends in a rejection, so
  // the song loader's retry path asks again on a later gesture (after the world's own retry) instead of staying busy.
  it('a world that failed to start rejects the wait, and stops watching', async () => {
    const host = document.createElement('div');
    const page = document.createElement('body');
    const song = worldSong(host, page);
    expect(await settled(song)).toBe('pending');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    page.dataset['ready'] = 'error';
    await expect(song).rejects.toThrow(/world failed/);
    expect(disconnect).toHaveBeenCalledTimes(1);
    disconnect.mockRestore();
    // The next wait (the loader's retry, after the world's own retry) answers the land written then.
    page.dataset['ready'] = '1';
    host.dataset['worldLand'] = 'velykyi-luh';
    expect(await worldSong(host, page)).toBe('velykyi-luh');
  });

  it('a world already failed rejects at once; a land on the host wins over a stale error', async () => {
    const host = document.createElement('div');
    const page = document.createElement('body');
    page.dataset['ready'] = 'error';
    await expect(worldSong(host, page)).rejects.toThrow(/world failed/);
    host.dataset['worldLand'] = 'khortytsia';
    expect(await worldSong(host, page)).toBe('khortytsia');
  });

  it('a land with no theme keeps waiting while the world is up', async () => {
    const host = document.createElement('div');
    const page = document.createElement('body');
    host.dataset['worldLand'] = 'bazavluk';
    const song = worldSong(host, page);
    page.dataset['ready'] = '1';
    expect(await settled(song)).toBe('pending');
  });
});
