// @vitest-environment jsdom
// «Почати заново» on the refused-save screen and the kept copy in Settings (ADR 024, plan M8-04b AC 6).
import { afterEach, describe, expect, it } from 'vitest';
import { refusedCopy, startAnew } from '../../../src/platform/refusedSave.ts';

const env = (seq: number, tag: string): string =>
  JSON.stringify({ version: 7, seq, checksum: '00000000', payload: tag });

afterEach(() => {
  localStorage.clear();
});

function seed(): void {
  localStorage.setItem('ck.prefs', '{"v":1}');
  localStorage.setItem('ck.save_damaged_a', 'old damage');
  localStorage.setItem('ck.save_a', env(4, 'a'));
  localStorage.setItem('ck.save_b', env(5, 'b'));
}

describe('startAnew (ADR 024)', () => {
  it('copies both slots aside (replacing older copies), reads them back, then removes only the slots', async () => {
    seed();
    localStorage.setItem('ck.save_refused_a', 'an older copy');
    const raw = { a: env(4, 'a'), b: env(5, 'b') };
    expect(await startAnew(raw, false, () => localStorage)).toBe('done');
    expect([localStorage.getItem('ck.save_refused_a'), localStorage.getItem('ck.save_refused_b')]).toEqual([
      raw.a,
      raw.b,
    ]);
    expect([localStorage.getItem('ck.save_a'), localStorage.getItem('ck.save_b')]).toEqual([null, null]);
    expect(localStorage.getItem('ck.prefs')).toBe('{"v":1}');
    expect(localStorage.getItem('ck.save_damaged_a')).toBe('old damage');
  });

  it('an empty slot leaves no stale copy of its own beside the new one', async () => {
    localStorage.setItem('ck.save_refused_a', 'an older copy');
    localStorage.setItem('ck.save_b', env(5, 'b'));
    expect(await startAnew({ a: null, b: env(5, 'b') }, false, () => localStorage)).toBe('done');
    expect(localStorage.getItem('ck.save_refused_a')).toBeNull();
    expect(localStorage.getItem('ck.save_refused_b')).toBe(env(5, 'b'));
  });

  it('a copy the storage refuses (quota) → copyFailed, the slots untouched', async () => {
    seed();
    const quota: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k) => {
        throw new DOMException(`quota for ${k}`, 'QuotaExceededError');
      },
      removeItem: (k) => {
        localStorage.removeItem(k);
      },
    };
    expect(await startAnew({ a: env(4, 'a'), b: env(5, 'b') }, false, () => quota)).toBe('copyFailed');
    expect([localStorage.getItem('ck.save_a'), localStorage.getItem('ck.save_b')]).toEqual([env(4, 'a'), env(5, 'b')]);
  });

  it('a copy that does not read back equal → copyFailed, the slots untouched', async () => {
    seed();
    const lossy: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => {
        localStorage.setItem(k, v.slice(1));
      },
      removeItem: (k) => {
        localStorage.removeItem(k);
      },
    };
    expect(await startAnew({ a: env(4, 'a'), b: env(5, 'b') }, false, () => lossy)).toBe('copyFailed');
    expect(localStorage.getItem('ck.save_b')).toBe(env(5, 'b'));
  });

  it('force («Почати без копії»): the slots go without a copy', async () => {
    seed();
    expect(await startAnew({ a: env(4, 'a'), b: env(5, 'b') }, true, () => localStorage)).toBe('done');
    expect([localStorage.getItem('ck.save_a'), localStorage.getItem('ck.save_refused_b')]).toEqual([null, null]);
  });

  it('a storage that cannot remove the slots → storage', async () => {
    seed();
    const stuck: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => {
        localStorage.setItem(k, v);
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(await startAnew({ a: env(4, 'a'), b: env(5, 'b') }, false, () => stuck)).toBe('storage');
  });
});

describe('refusedCopy (ADR 024: Settings «Відкладене збереження»)', () => {
  it('none kept → null; else the copy with the later write (envelope seq)', async () => {
    expect(await refusedCopy(() => localStorage)).toBeNull();
    localStorage.setItem('ck.save_refused_a', env(9, 'a'));
    expect(await refusedCopy(() => localStorage)).toBe(env(9, 'a'));
    localStorage.setItem('ck.save_refused_b', env(8, 'b'));
    expect(await refusedCopy(() => localStorage)).toBe(env(9, 'a'));
    localStorage.setItem('ck.save_refused_b', env(10, 'b'));
    expect(await refusedCopy(() => localStorage)).toBe(env(10, 'b'));
  });

  it('a blocked storage → null, never a throw', async () => {
    expect(
      await refusedCopy(() => {
        throw new Error('SecurityError');
      }),
    ).toBeNull();
  });
});
