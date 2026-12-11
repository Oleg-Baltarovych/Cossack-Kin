// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { encodeSave, SAVE_VERSION } from '../../../src/core/save/encode.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { startAutosave, SAVE_EVERY_MS } from '../../../src/platform/autosave.ts';
import { readFileSync } from 'node:fs';
import { bootGame as bootOrNull, type SaveCode } from '../../../src/platform/saves.ts';
import { memoryStorage, webStorage, type StorageService } from '../../../src/platform/storage.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { withOwnLevels } from '../core/land1.ts';

/** These boots load their save code (null = it failed to load) and a game (unreadable: tested on its own). */
async function bootGame(...args: Parameters<typeof bootOrNull>) {
  const boot = await bootOrNull(...args);
  if (boot === null) throw new Error('the save code did not load');
  if ('kind' in boot) throw new Error('the save was refused');
  return boot;
}

const T0 = 1_763_400_000_000;

function game(field = 5, lastSeen = T0): GameState {
  const s = createInitialState({ seed: 8, now: T0 });
  return {
    ...s,
    time: { ...s.time, lastSeen, maxSeen: lastSeen },
    currencies: { ...s.currencies, ducats: Big.from(1e9) },
    village: withOwnLevels(s.village, { field }),
  };
}

const fresh = (): GameState => game(0);

async function slots(storage: StorageService): Promise<[string | null, string | null]> {
  return [await storage.load('a'), await storage.load('b')];
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('bootGame + saver: two rotating slots (M1-13)', () => {
  it('no save: a fresh game; saves then alternate a, b, a — the last good copy is never the one overwritten', async () => {
    const storage = memoryStorage();
    const boot = await bootGame(storage, fresh);
    expect(boot.notice).toBe('none');
    boot.saver.save(game(1));
    boot.saver.save(game(2));
    let [a, b] = await slots(storage);
    expect([a && decodeSave(a, MIGRATIONS).ok, b && decodeSave(b, MIGRATIONS).ok]).toEqual([true, true]);
    boot.saver.save(game(3));
    [a, b] = await slots(storage);
    const field = (raw: string | null): number | null => {
      const r = raw === null ? null : decodeSave(raw, MIGRATIONS);
      return r?.ok ? levelOf(r.state.village, 'field') : null;
    };
    expect([field(a), field(b)]).toEqual([3, 2]);
  });

  it('loads the later slot and writes the next save over the other one', async () => {
    const storage = memoryStorage();
    await storage.save('a', encodeSave(game(7, T0 + 1000)));
    await storage.save('b', encodeSave(game(6, T0)));
    const boot = await bootGame(storage, fresh);
    expect(levelOf(boot.state.village, 'field')).toBe(7);
    boot.saver.save(game(8, T0 + 2000));
    const [a, b] = await slots(storage);
    expect(a).toBe(encodeSave(game(7, T0 + 1000)));
    expect(b).toBe(encodeSave(game(8, T0 + 2000), 1));
  });

  it('a corrupted save_a → save_b, with the «restored» notice', async () => {
    const storage = memoryStorage();
    await storage.save('a', encodeSave(game(9, T0 + 5000)).replace(/"checksum":"\w+"/, '"checksum":"deadbeef"'));
    await storage.save('b', encodeSave(game(4)));
    const boot = await bootGame(storage, fresh);
    expect([boot.notice, levelOf(boot.state.village, 'field')]).toEqual(['restored', 4]);
  });

  it('both corrupted → a fresh game with the «corrupt» notice; the damaged text is kept aside first', async () => {
    const storage = memoryStorage();
    await storage.save('a', '{');
    await storage.save('b', 'garbage');
    const boot = await bootGame(storage, fresh);
    expect([boot.notice, levelOf(boot.state.village, 'field')]).toEqual(['corrupt', 0]);
    expect([storage.keys.get('ck.save_damaged_a'), storage.keys.get('ck.save_damaged_b')]).toEqual(['{', 'garbage']);
  });

  it('a storage that cannot be read: play on, but never write over the slots we could not see', async () => {
    const inner = memoryStorage();
    const storage = { ...inner, load: () => Promise.reject(new Error('SecurityError')) };
    const boot = await bootGame(storage, fresh);
    expect([boot.notice, boot.saver.enabled]).toEqual(['unavailable', false]);
    boot.saver.save(game(3));
    expect(await slots(inner)).toEqual([null, null]);
  });

  it('the write counter continues after a load, so the next save wins a tie on lastSeen', async () => {
    const storage = memoryStorage();
    await storage.save('a', encodeSave(game(4), 41));
    const boot = await bootGame(storage, fresh);
    boot.saver.save(game(5));
    const b = await storage.load('b');
    expect(b && (JSON.parse(b) as { seq: number }).seq).toBe(42);
  });

  it('a save from a newer game: «newer», play goes on in memory, nothing is ever written', async () => {
    const storage = memoryStorage();
    const future = JSON.stringify({ ...(JSON.parse(encodeSave(game(9))) as object), version: SAVE_VERSION + 1 });
    await storage.save('a', future);
    const boot = await bootGame(storage, fresh);
    expect(boot.notice).toBe('newer');
    expect(boot.saver.enabled).toBe(false);
    boot.saver.save(game(1));
    expect(await slots(storage)).toEqual([future, null]);
  });
});

describe('webStorage (M1-13)', () => {
  it('keeps the slots in localStorage under ck.save_a / ck.save_b', async () => {
    const storage = webStorage(() => localStorage);
    await storage.save('a', 'x');
    expect(localStorage.getItem('ck.save_a')).toBe('x');
    expect(await storage.load('b')).toBeNull();
  });

  it('a storage that throws (quota, private mode, even opening it) rejects instead of crashing', async () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const storage = webStorage(() => broken);
    await expect(storage.load('a')).rejects.toThrow();
    await expect(storage.save('a', 'x')).rejects.toThrow();
    await expect(storage.erase()).rejects.toThrow();
    const blocked = webStorage(() => {
      throw new Error('SecurityError');
    });
    await expect(blocked.load('a')).rejects.toThrow();
  });
});

describe('startAutosave (M1-13, SPEC §9.5)', () => {
  it(`saves every ${String(SAVE_EVERY_MS / 1000)} s and right after a new tier or a hired Cossack`, async () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const boot = await bootGame(storage, fresh);
    const spy = vi.spyOn(boot.saver, 'save');
    const store = createStore(game(9));
    const stop = startAutosave(store, boot.saver);
    vi.advanceTimersByTime(SAVE_EVERY_MS);
    expect(spy).toHaveBeenCalledTimes(1);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 100);
    expect(spy).toHaveBeenCalledTimes(2);
    const last = spy.mock.lastCall?.[0];
    expect(last && levelOf(last.village, 'field')).toBe(10);
    store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0 + 200);
    expect(spy).toHaveBeenCalledTimes(2);
    store.dispatch({ type: 'hire', n: 1 }, T0 + 300);
    expect(spy).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(SAVE_EVERY_MS * 3);
    expect(spy).toHaveBeenCalledTimes(3);
  });
});

describe('saver.writeNow / erase (UI-05)', () => {
  it('writeNow resolves true once the save is in its slot; the same state again is the same write, not a second one', async () => {
    const storage = memoryStorage();
    const boot = await bootGame(storage, fresh);
    const s = game(4);
    boot.saver.save(s);
    expect(await boot.saver.writeNow(s)).toBe(true);
    const [a, b] = await slots(storage);
    expect(a && (JSON.parse(a) as { seq: number }).seq).toBe(1);
    expect(b).toBeNull();
    // A changed state is a new write, into the other slot.
    expect(await boot.saver.writeNow(game(5))).toBe(true);
    expect((await slots(storage))[1]).not.toBeNull();
  });

  it('a failed write resolves false and the same state is written again on the next call', async () => {
    const inner = memoryStorage();
    let fail = true;
    const storage: StorageService = {
      ...inner,
      save: (slot, data) => (fail ? Promise.reject(new Error('quota')) : inner.save(slot, data)),
    };
    const boot = await bootGame(storage, fresh);
    const s = game(4);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await boot.saver.writeNow(s)).toBe(false);
    expect(boot.saver.failures()).toBe(1);
    fail = false;
    expect(await boot.saver.writeNow(s)).toBe(true);
    expect(boot.saver.failures()).toBe(0);
    warn.mockRestore();
  });

  it('saving off: writeNow and erase touch nothing and resolve false', async () => {
    const storage = memoryStorage();
    const future = JSON.stringify({ ...(JSON.parse(encodeSave(game(9))) as object), version: SAVE_VERSION + 1 });
    await storage.save('a', future);
    const boot = await bootGame(storage, fresh);
    expect(await boot.saver.writeNow(game(1))).toBe(false);
    expect(await boot.saver.erase()).toBe(false);
    expect(await slots(storage)).toEqual([future, null]);
  });

  it('erase removes both slots, the damaged and the refused copies and their previous ones — only those keys', async () => {
    localStorage.setItem('ck.prefs', '{"v":1}');
    for (const copy of ['damaged', 'refused'])
      for (const slot of ['a', 'b'])
        for (const prev of ['', '_prev']) localStorage.setItem(`ck.save_${copy}_${slot}${prev}`, 'x');
    localStorage.setItem('other', 'z');
    const storage = webStorage(() => localStorage);
    await storage.save('a', encodeSave(game(3)));
    const boot = await bootGame(storage, fresh);
    boot.saver.save(game(4));
    expect(await boot.saver.erase()).toBe(true);
    expect(Object.keys(localStorage).sort()).toEqual(['ck.prefs', 'other']);
    expect(localStorage.getItem('ck.prefs')).toBe('{"v":1}');
    // The next write starts the slots over, and a state written before the erase is written again.
    const s = game(6);
    expect(await boot.saver.writeNow(s)).toBe(true);
    expect(await boot.saver.erase()).toBe(true);
    expect(await boot.saver.writeNow(s)).toBe(true);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('ck.save_'))).toHaveLength(1);
  });

  it('an erase that fails resolves false and keeps the rotation: the same state is not rewritten, the next goes on', async () => {
    const inner = memoryStorage();
    const storage: StorageService = { ...inner, erase: () => Promise.reject(new Error('denied')) };
    const boot = await bootGame(storage, fresh);
    const s = game(4);
    expect(await boot.saver.writeNow(s)).toBe(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await boot.saver.erase()).toBe(false);
    warn.mockRestore();
    const save = vi.spyOn(storage, 'save');
    // `last` kept: the state already in slot a is not written again.
    expect(await boot.saver.writeNow(s)).toBe(true);
    expect(save).not.toHaveBeenCalled();
    // `next` kept: the next state goes into b, never over a (the newest good copy).
    expect(await boot.saver.writeNow(game(5))).toBe(true);
    expect(save.mock.calls.map((c) => c[0])).toEqual(['b']);
  });

  it('autosave alone writes a replaced state at once (no transfer involved)', async () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const boot = await bootGame(storage, fresh);
    const store = createStore(game(1));
    const stop = startAutosave(store, boot.saver);
    store.replace(game(6));
    await vi.advanceTimersByTimeAsync(0);
    const a = await storage.load('a');
    const r = a === null ? null : decodeSave(a, MIGRATIONS);
    expect(r?.ok && levelOf(r.state.village, 'field')).toBe(6);
    stop();
  });
});

describe('bootGame loads the save code only when a slot needs it (ADR 023)', () => {
  const fixture = (name: string): string => readFileSync(`tests/fixtures/saves/${name}.json`, 'utf8').trim();

  function counted(gateFails = false) {
    const calls = { gate: 0, migrations: 0 };
    const code: SaveCode = {
      gate: async () => {
        calls.gate += 1;
        if (gateFails) throw new TypeError('Failed to fetch dynamically imported module');
        return import('../../../src/core/save/load.ts');
      },
      migrations: async () => {
        calls.migrations += 1;
        return import('../../../src/core/save/migrations/index.ts');
      },
    };
    return { calls, code };
  }

  /** A storage that records every write, backup and erase. */
  function watched(a: string | null, b: string | null = null) {
    const inner = memoryStorage();
    const writes: string[] = [];
    if (a !== null) void inner.save('a', a);
    if (b !== null) void inner.save('b', b);
    const storage: StorageService = {
      load: (slot) => inner.load(slot),
      save: (slot, data) => {
        writes.push(`save ${slot}`);
        return inner.save(slot, data);
      },
      backup: (slot, data, refused) => {
        writes.push(`${refused === true ? 'refused' : 'backup'} ${slot}`);
        return inner.backup(slot, data, refused);
      },
      erase: () => {
        writes.push('erase');
        return inner.erase();
      },
    };
    return { storage, writes, inner };
  }

  it('no save: a fresh game without any save chunk', async () => {
    const { calls, code } = counted();
    const boot = await bootGame(watched(null).storage, fresh, code);
    expect(boot.notice).toBe('none');
    expect(calls).toEqual({ gate: 0, migrations: 0 });
  });

  it('a save of this version: the gate only', async () => {
    const { calls, code } = counted();
    const boot = await bootGame(watched(encodeSave(game(4), 2)).storage, fresh, code);
    expect(levelOf(boot.state.village, 'field')).toBe(4);
    expect(calls).toEqual({ gate: 1, migrations: 0 });
  });

  it('an older save: the gate, then the migrations, and it loads', async () => {
    const { calls, code } = counted();
    const boot = await bootGame(watched(fixture('v6')).storage, fresh, code);
    expect(boot.state.version).toBe(SAVE_VERSION);
    expect(boot.notice).toBe('none');
    expect(calls).toEqual({ gate: 1, migrations: 1 });
  });

  it('slots of two versions: the current save (higher seq) in a, a v5 save in b — a loads, the saver writes b next', async () => {
    const { calls, code } = counted();
    const current = encodeSave(game(4), 9);
    const { storage } = watched(current, fixture('v5'));
    const boot = await bootGame(storage, fresh, code);
    expect([levelOf(boot.state.village, 'field'), boot.notice]).toEqual([4, 'none']);
    // The v5 slot needs the chain, so both chunks load; the choice is still the later write (ADR 017).
    expect(calls).toEqual({ gate: 1, migrations: 1 });
    boot.saver.save(game(5));
    await vi.waitFor(async () => {
      expect((await slots(storage))[1]).not.toBe(fixture('v5'));
    });
    const [a, b] = await slots(storage);
    expect(a).toBe(current);
    const next = b === null ? null : decodeSave(b, null);
    expect(next?.ok && [levelOf(next.state.village, 'field'), next.seq]).toEqual([5, 10]);
  });

  it('the same with the older slot damaged: a loads as a fallback, no migrations; the damaged b is copied aside before the next save goes over it (review M8-04)', async () => {
    const { calls, code } = counted();
    const current = encodeSave(game(4), 9);
    const damaged = fixture('v5').replace(/"checksum":"[0-9a-f]+"/, '"checksum":"00000000"');
    const { storage, writes, inner } = watched(current, damaged);
    const boot = await bootGame(storage, fresh, code);
    expect([levelOf(boot.state.village, 'field'), boot.notice]).toEqual([4, 'restored']);
    expect(calls).toEqual({ gate: 1, migrations: 0 });
    expect(writes).toEqual(['backup b']);
    expect(inner.keys.get('ck.save_damaged_b')).toBe(damaged);
    boot.saver.save(game(5));
    await vi.waitFor(() => {
      expect(writes).toEqual(['backup b', 'save b']);
    });
    expect((await slots(storage))[0]).toBe(current);
    expect(inner.keys.get('ck.save_damaged_b')).toBe(damaged);
  });

  /** A v7 save the gate refuses (pysanky held ≠ earned − spent): the checksum is whole (ADR 024). */
  const refused = (seq: number): string => {
    const s = game(6);
    return encodeSave({ ...s, currencies: { ...s.currencies, pysanky: 2 } }, seq);
  };

  it('both slots refused → unreadable: no saver, nothing written, the slots byte-identical after 3 boots (ADR 024 AC 4)', async () => {
    const ra = refused(4);
    const rb = refused(5);
    const { storage, writes } = watched(ra, rb);
    for (let i = 0; i < 3; i += 1) {
      const boot = await bootOrNull(storage, fresh, counted().code);
      expect(boot).toEqual({ kind: 'unreadable', slot: 'b', raw: { a: ra, b: rb } });
    }
    expect(writes).toEqual([]);
    expect(await slots(storage)).toEqual([ra, rb]);
  });

  it('a refused slot beside an empty or damaged one → unreadable too', async () => {
    const r = refused(4);
    expect(await bootOrNull(watched(null, r).storage, fresh, counted().code)).toMatchObject({
      kind: 'unreadable',
      slot: 'b',
    });
    const { storage, writes } = watched('{', r);
    expect(await bootOrNull(storage, fresh, counted().code)).toMatchObject({ kind: 'unreadable', slot: 'b' });
    expect(writes).toEqual([]);
  });

  it('refused beside readable: the readable loads «restored», the refused text is kept before any write (AC 5)', async () => {
    const first = refused(10);
    const { storage, writes, inner } = watched(first, encodeSave(game(4), 9));
    const boot = await bootGame(storage, fresh, counted().code);
    expect([levelOf(boot.state.village, 'field'), boot.notice, boot.saver.enabled]).toEqual([4, 'restored', true]);
    expect(writes).toEqual(['refused a']);
    expect(inner.keys.get('ck.save_refused_a')).toBe(first);
    boot.saver.save(game(5));
    await vi.waitFor(() => {
      expect(writes).toEqual(['refused a', 'save a']);
    });
    expect(inner.keys.has('ck.save_damaged_a')).toBe(false);
    // The same refusal again: nothing moves. Another one: the kept copy turns `_prev`, never dropped.
    await inner.save('a', first);
    await bootGame(inner, fresh, counted().code);
    expect(inner.keys.has('ck.save_refused_a_prev')).toBe(false);
    const second = refused(12);
    await inner.save('a', second);
    await inner.save('b', encodeSave(game(4), 11));
    await bootGame(inner, fresh, counted().code);
    expect([inner.keys.get('ck.save_refused_a'), inner.keys.get('ck.save_refused_a_prev')]).toEqual([second, first]);
  });

  it('the refused copy cannot be kept (quota): the game loads but saving is off — the refused slot is never overwritten', async () => {
    const r = refused(10);
    const { storage, inner } = watched(r, encodeSave(game(4), 9));
    const boot = await bootGame(
      { ...storage, backup: () => Promise.reject(new Error('quota')) },
      fresh,
      counted().code,
    );
    expect([levelOf(boot.state.village, 'field'), boot.notice, boot.saver.enabled]).toEqual([4, 'unavailable', false]);
    boot.saver.save(game(5));
    expect(await slots(inner)).toEqual([r, encodeSave(game(4), 9)]);
  });

  it('a damaged copy that cannot be kept stays best-effort: «restored», saving on', async () => {
    const damaged = encodeSave(game(4), 12).replace(/"checksum":"[0-9a-f]{8}"/, '"checksum":"00000000"');
    const { storage } = watched(damaged, encodeSave(game(4), 9));
    const boot = await bootGame(
      { ...storage, backup: () => Promise.reject(new Error('quota')) },
      fresh,
      counted().code,
    );
    expect([boot.notice, boot.saver.enabled]).toEqual(['restored', true]);
  });

  it('the gate chunk fails with a save in a slot: no game, nothing written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { code } = counted(true);
    const saved = encodeSave(game(4), 2);
    const { storage, writes } = watched(saved);
    expect(await bootOrNull(storage, fresh, code)).toBeNull();
    expect(writes).toEqual([]);
    expect(await slots(storage)).toEqual([saved, null]);
  });

  it('the migrations chunk fails: no game, the old save untouched', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { code } = counted();
    const failing: SaveCode = { ...code, migrations: () => Promise.reject(new TypeError('offline')) };
    const { storage, writes } = watched(fixture('v6'));
    expect(await bootOrNull(storage, fresh, failing)).toBeNull();
    expect(writes).toEqual([]);
  });
});

describe('webStorage copies rotate one level, never drop a different copy (ADR 024)', () => {
  it.each([
    [true, 'ck.save_refused_b'],
    [false, 'ck.save_damaged_b'],
  ])(
    'refused %s → %s: the same text again moves nothing; a different one turns the kept copy `_prev`',
    async (refused, key) => {
      const storage = webStorage(() => localStorage);
      await storage.backup('b', 'one', refused);
      await storage.backup('b', 'one', refused);
      expect([localStorage.getItem(key), localStorage.getItem(`${key}_prev`)]).toEqual(['one', null]);
      await storage.backup('b', 'two', refused);
      expect([localStorage.getItem(key), localStorage.getItem(`${key}_prev`)]).toEqual(['two', 'one']);
      // One level: the oldest goes (the accepted loss, ADR 024).
      await storage.backup('b', 'three', refused);
      expect([localStorage.getItem(key), localStorage.getItem(`${key}_prev`)]).toEqual(['three', 'two']);
      expect(localStorage.getItem('ck.save_refused_a')).toBeNull();
    },
  );
});
