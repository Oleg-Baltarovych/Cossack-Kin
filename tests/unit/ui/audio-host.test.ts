// @vitest-environment jsdom
// M7-03 (ADR 025, SPEC §7.4): the start-side audio loader — no chunk before the first gesture, none while both sliders
// are 0, one load at most; a slider raised after a gesture loads it; a failed load is tried again on the next gesture.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, memoryPrefs } from '../../../src/platform/prefs.ts';
import { installAudio } from '../../../src/ui/audioHost.ts';
import { parseGameDebug } from '../../../src/ui/debug/gameDebug.ts';
import { createPrefsStore } from '../../../src/ui/prefs.ts';

const stops: (() => void)[] = [];
/** The store's batches the chunk listens to (M7-10): handed over as is. */
const store = { onEvents: () => () => undefined };
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function setup(volumes = { music: 7, sfx: 7 }) {
  const prefs = createPrefsStore(memoryPrefs({ ...DEFAULT_PREFS, ...volumes }));
  const startAudio = vi.fn();
  const load = vi.fn(() => Promise.resolve({ startAudio }));
  const stop = installAudio(prefs, store, load);
  stops.push(stop);
  const gesture = async (type = 'pointerdown') => {
    window.dispatchEvent(new Event(type));
    await Promise.resolve();
    await Promise.resolve();
  };
  return { prefs, load, startAudio, gesture, stop };
}

describe('installAudio: the gesture loader', () => {
  it('nothing loads before a gesture; the first pointerdown loads and starts once', async () => {
    const { load, startAudio, gesture, prefs } = setup();
    expect(load).not.toHaveBeenCalled();
    await gesture();
    await gesture('keydown');
    expect(load).toHaveBeenCalledTimes(1);
    expect(startAudio).toHaveBeenCalledTimes(1);
    expect(startAudio).toHaveBeenCalledWith(prefs, store);
  });

  it('a keydown is a gesture too', async () => {
    const { load, gesture } = setup();
    await gesture('keydown');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('both sliders 0: a gesture loads nothing; a slider raised later loads it', async () => {
    const { load, startAudio, gesture, prefs } = setup({ music: 0, sfx: 0 });
    await gesture();
    expect(load).not.toHaveBeenCalled();
    prefs.set({ sfx: 3 });
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(startAudio).toHaveBeenCalledTimes(1);
  });

  it('a slider raised before any gesture loads nothing yet (autoplay policy)', async () => {
    const { load, prefs } = setup({ music: 0, sfx: 0 });
    prefs.set({ music: 5 });
    await Promise.resolve();
    expect(load).not.toHaveBeenCalled();
  });

  it('a failed load is tried again on the next gesture', async () => {
    const { load, startAudio, gesture } = setup();
    load.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await gesture();
    expect(startAudio).not.toHaveBeenCalled();
    await gesture();
    expect(load).toHaveBeenCalledTimes(2);
    expect(startAudio).toHaveBeenCalledTimes(1);
  });

  it('stopped (unmount, HMR) while the chunk is on its way: it never starts (no second AudioContext)', async () => {
    const prefs = createPrefsStore(memoryPrefs(DEFAULT_PREFS));
    const startAudio = vi.fn();
    let arrive: (m: { startAudio: typeof startAudio }) => void = () => undefined;
    const load = vi.fn(
      () =>
        new Promise<{ startAudio: typeof startAudio }>((done) => {
          arrive = done;
        }),
    );
    const stop = installAudio(prefs, store, load);
    window.dispatchEvent(new Event('pointerdown'));
    expect(load).toHaveBeenCalledTimes(1);
    stop();
    arrive({ startAudio });
    await Promise.resolve();
    await Promise.resolve();
    expect(startAudio).not.toHaveBeenCalled();
  });

  it('stopped (unmounted) before a gesture: nothing ever loads', async () => {
    const { load, gesture, stop } = setup();
    stop();
    await gesture();
    expect(load).not.toHaveBeenCalled();
  });
});

describe('?audio= (dev/test, Q12)', () => {
  it('the test build is silent unless a spec asks; development plays unless told off; production reads nothing', () => {
    expect(parseGameDebug('?seed=1', 'test').audio).toBe(false);
    expect(parseGameDebug('?audio=on', 'test').audio).toBe(true);
    expect(parseGameDebug('?seed=1', 'development').audio).toBe(true);
    expect(parseGameDebug('?audio=off', 'development').audio).toBe(false);
    expect(parseGameDebug('?audio=off', 'production').audio).toBe(true);
  });
});
