// @vitest-environment jsdom
// M7-08: the music's land and phase come through one adapter over the temporary DOM sources (until M7-09's
// `soundScene()`): the land the world keeps on its host (`#world[data-world-land]`, render/landClaim.ts — a land on view
// too) and `<html data-phase>`; it follows their changes (a land change, a land view, day ↔ night), and a world not up
// yet or gone between two worlds reads as no land.
import { describe, expect, it } from 'vitest';
import { domScene } from '../../../src/audio/scene.ts';

/** MutationObserver records are delivered in a microtask. */
const flush = async (): Promise<void> => {
  await Promise.resolve();
};

describe('domScene', () => {
  it('reads the land on the host and the phase on the root as they are at the start', () => {
    const host = document.createElement('div');
    const root = document.createElement('html');
    host.dataset['worldLand'] = 'khortytsia';
    root.dataset['phase'] = 'night';
    expect(domScene(() => host, root).read()).toEqual({ land: 'khortytsia', phase: 'night' });
  });

  it('follows a land change (a new world, a land on view) and a phase change', async () => {
    const host = document.createElement('div');
    const root = document.createElement('html');
    host.dataset['worldLand'] = 'khortytsia';
    root.dataset['phase'] = 'day';
    const scene = domScene(() => host, root);
    host.dataset['worldLand'] = 'velykyi-luh';
    await flush();
    expect(scene.read()).toEqual({ land: 'velykyi-luh', phase: 'day' });
    root.dataset['phase'] = 'night';
    await flush();
    expect(scene.read()).toEqual({ land: 'velykyi-luh', phase: 'night' });
    // Between two worlds: the old one released its land before the new one claimed it.
    delete host.dataset['worldLand'];
    await flush();
    expect(scene.read().land).toBeUndefined();
    host.dataset['worldLand'] = 'khortytsia';
    await flush();
    expect(scene.read().land).toBe('khortytsia');
  });

  it('a host not in the page yet reads as no land, then is found and followed', async () => {
    let host: HTMLElement | null = null;
    const root = document.createElement('html');
    const scene = domScene(() => host, root);
    expect(scene.read()).toEqual({ land: undefined, phase: undefined });
    host = document.createElement('div');
    host.dataset['worldLand'] = 'velykyi-luh';
    expect(scene.read().land).toBe('velykyi-luh');
    host.dataset['worldLand'] = 'khortytsia';
    await flush();
    expect(scene.read().land).toBe('khortytsia');
  });

  it('stop ends the observer: later changes are not seen', async () => {
    const host = document.createElement('div');
    const root = document.createElement('html');
    host.dataset['worldLand'] = 'khortytsia';
    const scene = domScene(() => host, root);
    scene.stop();
    host.dataset['worldLand'] = 'velykyi-luh';
    await flush();
    expect(scene.read().land).toBe('khortytsia');
  });
});
