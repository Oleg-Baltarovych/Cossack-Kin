// Export / import / reset (plan M4.5 UI-05; SPEC §9.5, Q3/Q12/Q13). An imported string is untrusted: it takes the same
// decode as a stored slot (size → version → envelope → checksum → migrations → validateState), and every refusal is a
// typed reason that leaves the game and the slots exactly as they were. A success replaces the state (`StateReplaced`)
// and writes it once, through the normal saver, into the slot that is not the newest. Reset removes only the game's own
// keys and keeps the settings (Q12). Device prefs (`ck.prefs`, ADR 016) are never touched by either.
import { START } from '../../../src/content/economy.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { fnv1a32 } from '../../../src/core/save/checksum.ts';
import { encodeSave, SAVE_VERSION } from '../../../src/core/save/encode.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { questDay } from '../../../src/core/systems/quests.ts';
import { createInitialState, STATE_VERSION, type GameState, type Lang } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { startAutosave } from '../../../src/platform/autosave.ts';
import { PREFS_KEY, webPrefs } from '../../../src/platform/prefs.ts';
import { bootGame as bootOrNull } from '../../../src/platform/saves.ts';
import { webStorage } from '../../../src/platform/storage.ts';
import { createTransfer, exportText, type TransferRefusal } from '../../../src/platform/transfer.ts';
import { levelOf } from '../../../src/core/levels.ts';
import type { VillageId } from '../../../src/content/lands.ts';
import { withOwnLevels } from '../core/land1.ts';

/** These boots load their save code (null = it failed to load, tested on its own) and a game (not a refused save). */
async function bootGame(...args: Parameters<typeof bootOrNull>) {
  const boot = await bootOrNull(...args);
  if (boot === null) throw new Error('the save code did not load');
  if ('kind' in boot) throw new Error('the save was refused');
  return boot;
}

const T0 = 1_800_000_000_000;
const PREFS_TEXT = '{"v":1,"motion":"less","text":"large","vibration":false,"music":3,"sfx":9}';

/** A localStorage stand-in that records every write and removal. */
function keyValue(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    data,
    writes,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      writes.push(k);
      data.set(k, v);
    },
    removeItem: (k: string) => {
      writes.push(`-${k}`);
      data.delete(k);
    },
  };
}

function played(field: number, at = T0): GameState {
  const s = createInitialState({ seed: 11, now: at - 60_000 });
  return {
    ...s,
    time: { ...s.time, lastSeen: at, maxSeen: at },
    currencies: { ...s.currencies, ducats: Big.from(12_345) },
    village: withOwnLevels(s.village, { field }),
  };
}

const b64 = (text: string): string => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/** A running game on `kv`: the current game saved once to slot a, the boot, the store, autosave and the transfer. */
async function setup(
  current: GameState,
  opts: {
    kv?: ReturnType<typeof keyValue>;
    loadLang?: (lang: Lang) => Promise<void>;
    loadLand?: (id: VillageId) => Promise<void>;
    seed?: number;
  } = {},
) {
  const kv = opts.kv ?? keyValue({ [PREFS_KEY]: PREFS_TEXT, 'ck.save_a': encodeSave(current, 1), other: 'keep' });
  const storage = webStorage(() => kv);
  const boot = await bootGame(storage, () => createInitialState({ seed: 1, now: T0 }));
  const store: GameStore = createStore(boot.state);
  const events: GameEvent[][] = [];
  store.onEvents((e) => events.push([...e]));
  // Prefs as the app holds them: read at boot (UI-03); the transfer never gets them.
  webPrefs(() => kv).load();
  const stopAutosave = startAutosave(store, boot.saver);
  const loadLang = vi.fn(opts.loadLang ?? (() => Promise.resolve()));
  const loadLand = vi.fn(opts.loadLand ?? (() => Promise.resolve()));
  const clock = { t: T0 };
  const real = createTransfer({
    store,
    saver: boot.saver,
    loadLang,
    loadLand,
    newSeed: () => opts.seed ?? 77,
    now: () => clock.t,
  });
  // Calls at a given device time (the clock the transfer reads after its awaits).
  const transfer = {
    ...real,
    importGame: (text: string, at: number) => {
      clock.t = at;
      return real.importGame(text);
    },
    resetGame: (at: number) => {
      clock.t = at;
      return real.resetGame();
    },
  };
  kv.writes.length = 0;
  return { kv, boot, store, events, transfer, real, clock, loadLang, loadLand, stopAutosave };
}

const replaced = (events: GameEvent[][]): number =>
  events.filter((b) => b.some((e) => e.type === 'StateReplaced')).length;
const slotText = (kv: ReturnType<typeof keyValue>) => [kv.data.get('ck.save_a'), kv.data.get('ck.save_b')];

let stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
});

describe('importGame (UI-05)', () => {
  it('export → another game → import: the exported game is back, written once to the slot that is not the newest', async () => {
    const exported = exportText(played(7));
    const g = await setup(played(2, T0 + 5_000));
    stops.push(g.stopAutosave);
    const result = await g.transfer.importGame(exported, T0 + 10_000);
    expect(result).toEqual({ ok: true, saved: true });
    const s = g.store.getState();
    expect([levelOf(s.village, 'field'), s.seed]).toEqual([7, 11]);
    // Resumed to `now` (the existing gates): the newer clock wins the next boot.
    expect(s.time.lastSeen).toBe(T0 + 10_000);
    expect(replaced(g.events)).toBe(1);
    // One write, into b — a held the newest good copy (the game it replaced) and still does.
    expect(g.kv.writes).toEqual(['ck.save_b']);
    expect(g.kv.data.get('ck.save_a')).toBe(encodeSave(played(2, T0 + 5_000), 1));
    const b = decodeSave(g.kv.data.get('ck.save_b') ?? '', MIGRATIONS);
    expect(b.ok && [levelOf(b.state.village, 'field'), b.seq]).toEqual([7, 2]);
    expect(g.kv.data.get(PREFS_KEY)).toBe(PREFS_TEXT);
    expect(g.kv.data.get('other')).toBe('keep');
  });

  it('checkImport shows what the import would bring (land, ducats, when played) and changes nothing', async () => {
    const g = await setup(played(2));
    stops.push(g.stopAutosave);
    const before = g.store.getState();
    const check = g.transfer.checkImport(exportText(played(7, T0 - 3_600_000)));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.summary.land).toBe('khortytsia');
    expect(check.summary.ducats.eq(12_345)).toBe(true);
    expect(check.summary.lastSeen).toBe(T0 - 3_600_000);
    expect(g.store.getState()).toBe(before);
    expect(g.kv.writes).toEqual([]);
  });

  const ok = (state: GameState) => encodeSave(state, 3);
  const refusals: readonly [TransferRefusal, () => string][] = [
    ['tooLarge', () => 'A'.repeat(2_000_000)],
    ['json', () => '%%% not base64 %%%'],
    ['json', () => b64('{ not json')],
    ['envelope', () => b64(JSON.stringify({ version: SAVE_VERSION, seq: 0, checksum: 'x' }))],
    ['checksum', () => b64(ok(played(3)).replace(/"checksum":"\w+"/, '"checksum":"deadbeef"'))],
    ['newer', () => b64(JSON.stringify({ ...(JSON.parse(ok(played(3))) as object), version: SAVE_VERSION + 1 }))],
    [
      'migration',
      () => {
        const payload = JSON.stringify(played(3));
        return b64(JSON.stringify({ version: 0, seq: 0, checksum: fnv1a32(payload), payload }));
      },
    ],
    [
      'invalid',
      () => {
        const payload = JSON.stringify({ ...played(3), seed: 'x' });
        return b64(JSON.stringify({ version: SAVE_VERSION, seq: 0, checksum: fnv1a32(payload), payload }));
      },
    ],
  ];
  for (const [reason, text] of refusals) {
    it(`refuses «${reason}»: no replace, no write, the slots and prefs byte for byte the same`, async () => {
      const g = await setup(played(2));
      stops.push(g.stopAutosave);
      const before = g.store.getState();
      const slots = slotText(g.kv);
      expect(g.transfer.checkImport(text())).toEqual({ ok: false, reason });
      expect(await g.transfer.importGame(text(), T0 + 1_000)).toEqual({ ok: false, reason });
      expect(g.store.getState()).toBe(before);
      expect(replaced(g.events)).toBe(0);
      expect(g.kv.writes).toEqual([]);
      expect(slotText(g.kv)).toEqual(slots);
      expect(g.kv.data.get(PREFS_KEY)).toBe(PREFS_TEXT);
      expect(g.loadLang).not.toHaveBeenCalled();
    });
  }

  it('never throws on hostile input', async () => {
    const g = await setup(played(2));
    stops.push(g.stopAutosave);
    for (const text of ['', ' ', b64('null'), b64('[]'), b64('{"__proto__":{}}'), b64('"x"'), '\u{1F600}']) {
      const r = await g.transfer.importGame(text, T0);
      expect(r.ok).toBe(false);
    }
    expect(g.kv.writes).toEqual([]);
  });

  const DIR = 'tests/fixtures/saves';
  for (const file of readdirSync(DIR).filter((f) => /^v\d+\.json$/.test(f))) {
    it(`imports the ${file} fixture as an export (base64): it migrates to v${String(STATE_VERSION)}`, async () => {
      const g = await setup(played(2));
      stops.push(g.stopAutosave);
      const raw = readFileSync(join(DIR, file), 'utf8').trim();
      const result = await g.transfer.importGame(b64(raw), T0 + 1_000);
      expect(result).toEqual({ ok: true, saved: true });
      expect(g.store.getState().version).toBe(STATE_VERSION);
      const fixture = decodeSave(raw, MIGRATIONS);
      expect(fixture.ok && g.store.getState().seed).toBe(fixture.ok && fixture.state.seed);
    });
  }

  it('a save in another language: its table is loaded before the state is replaced', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const g = await setup(played(2), { loadLang: () => gate });
    stops.push(g.stopAutosave);
    const en = played(7);
    const pending = g.transfer.importGame(exportText({ ...en, settings: { ...en.settings, lang: 'en' } }), T0 + 1_000);
    await Promise.resolve();
    expect(g.loadLang).toHaveBeenCalledWith('en');
    expect(replaced(g.events)).toBe(0);
    release();
    expect(await pending).toEqual({ ok: true, saved: true });
    expect(g.store.getState().settings.lang).toBe('en');
  });

  it('a save in land 2: its land strings are loaded before the state is replaced (M5-15)', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const g = await setup(played(2), { loadLand: () => gate });
    stops.push(g.stopAutosave);
    const raw = readFileSync(join(DIR, 'v6-land2.json'), 'utf8').trim();
    const pending = g.transfer.importGame(b64(raw), T0 + 1_000);
    await Promise.resolve();
    expect(g.loadLand).toHaveBeenCalledWith('velykyi-luh');
    expect(replaced(g.events)).toBe(0);
    release();
    expect(await pending).toEqual({ ok: true, saved: true });
    expect(g.store.getState().village.id).toBe('velykyi-luh');
  });

  it('land strings that fail to load do not block the import (the world start retries them)', async () => {
    const g = await setup(played(2), { loadLand: () => Promise.reject(new Error('offline')) });
    stops.push(g.stopAutosave);
    const raw = readFileSync(join(DIR, 'v6-land2.json'), 'utf8').trim();
    expect(await g.transfer.importGame(b64(raw), T0 + 1_000)).toEqual({ ok: true, saved: true });
    expect(g.store.getState().village.id).toBe('velykyi-luh');
  });

  it('a language table that fails to load does not block the import (the UI shows uk meanwhile)', async () => {
    const g = await setup(played(2), { loadLang: () => Promise.reject(new Error('offline')) });
    stops.push(g.stopAutosave);
    const en = played(7);
    const r = await g.transfer.importGame(exportText({ ...en, settings: { ...en.settings, lang: 'en' } }), T0 + 1_000);
    expect(r).toEqual({ ok: true, saved: true });
    expect(g.store.getState().settings.lang).toBe('en');
  });

  it('a save from the future goes through the clock gate: nothing counted, lastSeen never moved back', async () => {
    const g = await setup(played(2));
    stops.push(g.stopAutosave);
    const future = T0 + 86_400_000;
    expect((await g.transfer.importGame(exportText(played(7, future)), T0 + 1_000)).ok).toBe(true);
    const s = g.store.getState();
    expect(s.time.lastSeen).toBe(future);
    expect(s.returnReport?.reason).toBe('clockBack');
  });

  it('the device clock behind the replaced game: the import still wins the next boot, with no further write (ADR 017)', async () => {
    const g = await setup(played(2, T0 + 3_600_000));
    stops.push(g.stopAutosave);
    expect(await g.transfer.importGame(exportText(played(7, T0 - 1_000)), T0)).toEqual({ ok: true, saved: true });
    expect(g.store.getState().time.lastSeen).toBeLessThan(T0 + 3_600_000);
    // A hard kill now: the old game (later lastSeen) is still in slot a.
    const again = await bootGame(
      webStorage(() => g.kv),
      () => createInitialState({ seed: 1, now: T0 }),
    );
    expect(levelOf(again.state.village, 'field')).toBe(7);
  });

  it('the quest day never goes back across an import: a save from a later day keeps its day', async () => {
    const g = await setup(played(2));
    stops.push(g.stopAutosave);
    const later = played(7, T0 + 3 * 86_400_000);
    expect((await g.transfer.importGame(exportText(later), T0)).ok).toBe(true);
    expect(questDay(g.store.getState())).toBe(questDay(later));
    expect(questDay(g.store.getState())).toBeGreaterThan(questDay(played(2)));
  });

  it('one at a time: a second import or a reset while one awaits is refused «busy»; the clock is read after the await', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const g = await setup(played(2), { loadLang: () => gate });
    stops.push(g.stopAutosave);
    g.clock.t = T0 + 1_000;
    const first = g.real.importGame(exportText(played(7)));
    expect(await g.real.importGame(exportText(played(8)))).toEqual({ ok: false, reason: 'busy' });
    expect(await g.real.resetGame()).toEqual({ ok: false, reason: 'busy' });
    g.clock.t = T0 + 9_000;
    release();
    expect(await first).toEqual({ ok: true, saved: true });
    expect(g.store.getState().time.lastSeen).toBe(T0 + 9_000);
    expect(levelOf(g.store.getState().village, 'field')).toBe(7);
    // Free again once done, also after a refusal.
    expect(await g.real.importGame('x')).toEqual({ ok: false, reason: 'json' });
    expect((await g.real.resetGame()).ok).toBe(true);
  });

  it('a long-ago save: the absence is counted with the offline caps and reported', async () => {
    const g = await setup(played(2));
    stops.push(g.stopAutosave);
    expect((await g.transfer.importGame(exportText(played(7, T0 - 30 * 86_400_000)), T0)).ok).toBe(true);
    const report = g.store.getState().returnReport;
    expect(report?.capped).toBe(true);
  });

  it('a write that fails still replaces the game, and says it is not saved yet', async () => {
    const kv = keyValue({ [PREFS_KEY]: PREFS_TEXT });
    const g = await setup(played(2), { kv });
    stops.push(g.stopAutosave);
    kv.setItem = () => {
      throw new Error('quota');
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await g.transfer.importGame(exportText(played(7)), T0 + 1_000)).toEqual({ ok: true, saved: false });
    expect(levelOf(g.store.getState().village, 'field')).toBe(7);
    warn.mockRestore();
  });
});

describe('saving off (Q13): import and reset are refused with a reason', () => {
  it('a newer save in a slot: «saveOff» before anything is read, nothing replaced or written', async () => {
    const future = JSON.stringify({ ...(JSON.parse(encodeSave(played(9))) as object), version: SAVE_VERSION + 1 });
    const kv = keyValue({ [PREFS_KEY]: PREFS_TEXT, 'ck.save_a': future });
    const g = await setup(played(2), { kv });
    stops.push(g.stopAutosave);
    expect(g.transfer.saving).toBe(false);
    const text = exportText(played(7));
    expect(g.transfer.checkImport(text)).toEqual({ ok: false, reason: 'saveOff' });
    expect(await g.transfer.importGame(text, T0)).toEqual({ ok: false, reason: 'saveOff' });
    expect(await g.transfer.resetGame(T0)).toEqual({ ok: false, reason: 'saveOff' });
    expect(replaced(g.events)).toBe(0);
    expect(kv.writes).toEqual([]);
    expect(kv.data.get('ck.save_a')).toBe(future);
  });
});

describe('resetGame (UI-05, Q12)', () => {
  it('a new game with onboarding; language, number format and zone kept; only the game keys go; prefs untouched', async () => {
    const mine = played(9);
    const kv = keyValue({
      [PREFS_KEY]: PREFS_TEXT,
      'ck.save_a': encodeSave(mine, 4),
      'ck.save_b': encodeSave(played(8, T0 - 1_000), 3),
      'ck.save_damaged_a': 'old',
      'ck.save_damaged_b': 'older',
      'ck.save_refused_b': 'kept',
      other: 'keep',
    });
    const g = await setup(mine, { kv, seed: 4242 });
    stops.push(g.stopAutosave);
    g.store.dispatch({ type: 'setSettings', lang: 'en', numberFormat: 'short', tzOffsetMin: 120 }, T0);
    const result = await g.transfer.resetGame(T0 + 1_000);
    expect(result).toEqual({ ok: true, saved: true });
    const s = g.store.getState();
    expect(s.settings).toEqual({ lang: 'en', numberFormat: 'short', tzOffsetMin: 120, autoBuy: START.autoBuy });
    const fresh = createInitialState({ seed: 4242, now: T0 + 1_000 });
    expect(JSON.stringify(s)).toBe(JSON.stringify({ ...fresh, settings: s.settings }));
    expect(s.story.seen).toEqual([]);
    expect(replaced(g.events)).toBe(1);
    // Removed: both slots and both damaged copies; then the one write of the new game. Nothing else touched.
    expect(kv.writes.filter((w) => w.startsWith('-')).sort()).toEqual([
      '-ck.save_a',
      '-ck.save_b',
      '-ck.save_damaged_a',
      '-ck.save_damaged_a_prev',
      '-ck.save_damaged_b',
      '-ck.save_damaged_b_prev',
      '-ck.save_refused_a',
      '-ck.save_refused_a_prev',
      '-ck.save_refused_b',
      '-ck.save_refused_b_prev',
    ]);
    expect(kv.writes.filter((w) => !w.startsWith('-'))).toHaveLength(1);
    expect([...kv.data.keys()].filter((k) => k.startsWith('ck.save'))).toEqual(['ck.save_a']);
    // The slots start over: the new game in a, the next save into b.
    g.store.tick(T0 + 2_000);
    g.boot.saver.save(g.store.getState());
    expect(decodeSave(kv.data.get('ck.save_b') ?? '', MIGRATIONS).ok).toBe(true);
    expect(kv.data.get(PREFS_KEY)).toBe(PREFS_TEXT);
    expect(kv.data.get('other')).toBe('keep');
    // The next boot loads the new game, whatever the old saves' clocks said.
    const again = await bootGame(
      webStorage(() => kv),
      () => createInitialState({ seed: 1, now: T0 }),
    );
    expect(again.state.seed).toBe(4242);
  });

  it('storage that cannot remove the slots: «storage», the game is not replaced', async () => {
    const kv = keyValue({ [PREFS_KEY]: PREFS_TEXT });
    const g = await setup(played(2), { kv });
    stops.push(g.stopAutosave);
    kv.removeItem = () => {
      throw new Error('denied');
    };
    const before = g.store.getState();
    expect(await g.transfer.resetGame(T0 + 1_000)).toEqual({ ok: false, reason: 'storage' });
    expect(g.store.getState()).toBe(before);
    expect(kv.data.get(PREFS_KEY)).toBe(PREFS_TEXT);
  });
});
