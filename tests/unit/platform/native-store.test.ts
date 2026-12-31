// The phone's storage (plan M9-03, ADR 034): Capacitor Preferences read whole at boot, then a synchronous store in memory
// whose every write goes to the plugin at once. The disk here answers late and in the order it was asked, as the
// Capacitor bridge does; what a write promises is what the disk holds, never what the memory holds.
import { describe, expect, it } from 'vitest';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { openStore, type PreferencesLike } from '../../../src/platform/nativeStore.ts';
import { startAnew } from '../../../src/platform/refusedSave.ts';
import { DEFAULT_PREFS, webPrefs } from '../../../src/platform/prefs.ts';
import { bootGame } from '../../../src/platform/saves.ts';
import { webStorage } from '../../../src/platform/storage.ts';

const T0 = 1_763_400_000_000;
const game = (seen = T0): GameState => createInitialState({ seed: 7, now: seen });

/** A phone's disk: calls are sent at once, done one by one when `answer` lets them. */
function phone(init: Readonly<Record<string, string>> = {}) {
  const disk = new Map(Object.entries(init));
  const waiting: (() => void)[] = [];
  let held = false;
  let refuse: (key: string) => boolean = () => false;
  const call = <T>(key: string, run: () => T): Promise<T> =>
    new Promise((resolve, reject) => {
      const job = (): void => {
        if (refuse(key)) reject(new Error(`the disk refuses ${key}`));
        else resolve(run());
      };
      if (held) waiting.push(job);
      else job();
    });
  const plugin: PreferencesLike = {
    keys: () => call('', () => ({ keys: [...disk.keys()] })),
    get: ({ key }) => call(key, () => ({ value: disk.get(key) ?? null })),
    set: ({ key, value }) =>
      call(key, () => {
        disk.set(key, value);
      }),
    remove: ({ key }) =>
      call(key, () => {
        disk.delete(key);
      }),
  };
  return {
    plugin,
    disk,
    waiting,
    hold: () => {
      held = true;
    },
    answer: (n = waiting.length) => {
      for (const job of waiting.splice(0, n)) job();
    },
    refuse: (which: (key: string) => boolean) => {
      refuse = which;
    },
  };
}
const settled = async (p: Promise<unknown>): Promise<boolean> => {
  let done = false;
  void p.then(
    () => (done = true),
    () => (done = true),
  );
  await new Promise((r) => setTimeout(r, 0));
  return done;
};

describe('the phone’s storage (M9-03)', () => {
  it('a saved game comes back after the app is started again', async () => {
    const p = phone();
    const first = await bootGame(webStorage(await opened(p.plugin)), () => game());
    if (!first || 'kind' in first) throw new Error('a game expected');
    const played = { ...first.state, seed: 99 };
    expect(await first.saver.writeNow(played)).toBe(true);
    const again = await bootGame(webStorage(await opened(p.plugin)), () => game());
    if (!again || 'kind' in again) throw new Error('a game expected');
    expect(again.state.seed).toBe(99);
    expect(again.notice).toBe('none');
  });

  it('a write is sent before the page can freeze, and counts only when the disk has it', async () => {
    const p = phone();
    const storage = webStorage(await opened(p.plugin));
    p.hold();
    const a = storage.save('a', 'one');
    const b = storage.save('b', 'two');
    // Both left in the same turn (a page being left may never get the first answer), in their order.
    expect(p.waiting).toHaveLength(2);
    p.answer(1);
    expect([p.disk.get('ck.save_a'), p.disk.get('ck.save_b')]).toEqual(['one', undefined]);
    expect([await settled(a), await settled(b)]).toEqual([true, false]);
    p.answer();
    await b;
    expect(p.disk.get('ck.save_b')).toBe('two');
  });

  it('a write the disk refuses is a failed save; the next one tries again', async () => {
    const p = phone();
    const boot = await bootGame(webStorage(await opened(p.plugin)), () => game());
    if (!boot || 'kind' in boot) throw new Error('a game expected');
    p.refuse((key) => key.startsWith('ck.save'));
    expect(await boot.saver.writeNow(boot.state)).toBe(false);
    expect(boot.saver.failures()).toBe(1);
    p.refuse(() => false);
    expect(await boot.saver.writeNow(boot.state)).toBe(true);
    expect(boot.saver.failures()).toBe(0);
  });

  it('a reset while a save is still being written leaves no game behind, and touches nothing else', async () => {
    const p = phone({ 'ck.save_a': 'old', 'ck.save_damaged_b': 'x', 'ck.prefs': '{}', other: 'kept' });
    const storage = webStorage(await opened(p.plugin));
    p.hold();
    const write = storage.save('b', 'late');
    const erased = storage.erase();
    expect(await settled(erased)).toBe(false);
    p.answer();
    await Promise.all([write, erased]);
    expect([...p.disk.keys()].sort()).toEqual(['ck.prefs', 'other']);
  });

  it('a disk that cannot be read is no empty disk: nothing is written over it', async () => {
    const p = phone({ 'ck.save_a': 'a game' });
    p.refuse(() => true);
    const boot = await bootGame(webStorage(await opened(p.plugin)), () => game());
    if (!boot || 'kind' in boot) throw new Error('a game expected');
    expect(boot.notice).toBe('unavailable');
    p.refuse(() => false);
    expect(await boot.saver.writeNow(boot.state)).toBe(false);
    expect([...p.disk]).toEqual([['ck.save_a', 'a game']]);
  });

  it('«Почати заново»: a copy the disk refuses keeps the slots', async () => {
    const p = phone({ 'ck.save_a': 'refused' });
    const open = await opened(p.plugin);
    p.refuse((key) => key.startsWith('ck.save_refused'));
    expect(await startAnew({ a: 'refused', b: null }, false, open)).toBe('copyFailed');
    expect([...p.disk]).toEqual([['ck.save_a', 'refused']]);
    p.refuse(() => false);
    expect(await startAnew({ a: 'refused', b: null }, false, open)).toBe('done');
    expect([...p.disk]).toEqual([['ck.save_refused_a', 'refused']]);
  });

  it('«Почати заново»: slots the disk will not remove are named, not taken for removed', async () => {
    const p = phone({ 'ck.save_a': 'refused' });
    const open = await opened(p.plugin);
    p.refuse((key) => key === 'ck.save_a');
    expect(await startAnew({ a: 'refused', b: null }, false, open)).toBe('storage');
  });

  it('the settings: read before the first frame, written through; a refused write is no error', async () => {
    const p = phone();
    const prefs = webPrefs(await opened(p.plugin));
    prefs.load();
    prefs.save({ ...DEFAULT_PREFS, music: 3 });
    await settled(Promise.resolve());
    expect(webPrefs(await opened(p.plugin)).load().music).toBe(3);
    p.refuse(() => true);
    // An unhandled rejection fails the run.
    prefs.save({ ...DEFAULT_PREFS, music: 4 });
    await settled(Promise.resolve());
  });
});

async function opened(plugin: PreferencesLike): Promise<() => Awaited<ReturnType<typeof openStore>>> {
  const store = await openStore(plugin);
  return () => store;
}
