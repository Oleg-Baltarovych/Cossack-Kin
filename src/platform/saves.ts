// Loading the game and the saver (SPEC §9.5, rules/save.md; plan M1-13). Boot reads both slots and lets the core pick
// (core/save/load.ts); the saver then writes each save over the slot that was NOT just loaded or written, so the last
// good copy is never the one being replaced, and numbers its writes (`seq`) so a later save wins even with the same
// `lastSeen`. Saving stays off when it could destroy something: a storage that cannot be read. A save from a newer game boots no
// game either (`newer`). Damaged saves are copied aside before a game writes over them. A save the game refuses (whole checksum, but a
// migration or the gate said no — most likely our bug, ADR 024) is never replaced: beside a readable slot its text is
// kept before the saver may write over it; alone it boots no game at all (`unreadable`: the screen, nothing written).
// The code that reads a save (decode, the gate, the migrations) is not in the start scripts (ADR 023): boot imports the
// `save-gate` chunk only when a slot holds something, and the `save-migrations` chunk only for an older save. If that
// code cannot be loaded there is no game at all (`null`): never a fresh game, never a write, over a save it could not read.
import type { LoadChoice, Slot } from '../core/save/load.ts';
import type { Migration } from '../core/save/migrate.ts';
import { encodeSave } from '../core/save/encode.ts';
import type { GameState } from '../core/state.ts';
import type { StorageService } from './storage.ts';

/** What the UI tells the player after loading. */
export type BootNotice =
  | 'none'
  /** One slot was damaged; the other was loaded. */
  | 'restored'
  /** Both slots were damaged: a new game (the damaged copies are kept aside). */
  | 'corrupt'
  /** The storage cannot be read (blocked, private mode): this session is not saved. */
  | 'unavailable';

export interface Saver {
  /** false when saving could destroy something (a storage that cannot be read, a refused save not kept aside): saves are dropped. */
  readonly enabled: boolean;
  save(state: GameState): void;
  /**
   * Writes `state` now and resolves whether it is in its slot (false: saving off, or the write failed). The state the
   * last write already holds (in flight or done) is not written again — its result is shared: an import is written
   * once though autosave and the import both ask (UI-05). After a failed write the same state is written again.
   */
  writeNow(state: GameState): Promise<boolean>;
  /** Removes both slots and the damaged copies (a reset, UI-05); false when saving is off or the storage refused. */
  erase(): Promise<boolean>;
  /** Writes that failed in a row (quota, storage gone); 0 after a success. */
  failures(): number;
}

export interface Boot {
  readonly state: GameState;
  readonly notice: BootNotice;
  readonly saver: Saver;
}

/**
 * No game, no saver — the raw slots for the screen's copy and restart (ADR 024): no readable slot and a refused one
 * (`unreadable`), or a save from a newer game, which only an update can open (`newer`, M9-03).
 */
export interface RefusedBoot {
  readonly kind: 'unreadable' | 'newer';
  /** The slot the screen exports: the refused one with the later write, or the newer game's. */
  readonly slot: Slot;
  readonly raw: { readonly a: string | null; readonly b: string | null };
}

const other = (slot: Slot): Slot => (slot === 'a' ? 'b' : 'a');

export function createSaver(storage: StorageService, lastSlot: Slot | null, lastSeq = 0, enabled = true): Saver {
  let next: Slot = lastSlot === null ? 'a' : other(lastSlot);
  let seq = lastSeq;
  let failed = 0;
  /** The last write: its state and outcome (`ok` null while in flight). */
  let last: { state: GameState; done: Promise<boolean>; ok: boolean | null } | null = null;
  const writeNow = (state: GameState): Promise<boolean> => {
    if (!enabled) return Promise.resolve(false);
    if (last?.state === state && last.ok !== false) return last.done;
    const slot = next;
    next = other(slot);
    seq += 1;
    // A failed write (quota) leaves the other slot as the good copy; the next save tries again.
    const write: { state: GameState; done: Promise<boolean>; ok: boolean | null } = {
      state,
      ok: null,
      done: storage.save(slot, encodeSave(state, seq)).then(
        () => {
          failed = 0;
          write.ok = true;
          return true;
        },
        (error: unknown) => {
          failed += 1;
          write.ok = false;
          console.warn('save to slot %s failed', slot, error);
          return false;
        },
      ),
    };
    last = write;
    return write.done;
  };
  return {
    enabled,
    failures: () => failed,
    writeNow,
    save(state) {
      void writeNow(state);
    },
    async erase() {
      if (!enabled) return false;
      try {
        await storage.erase();
      } catch (error) {
        console.warn('erasing the save failed', error);
        return false;
      }
      // The slots are empty: the next write (whatever its state) is a new one, in slot a.
      last = null;
      next = 'a';
      return true;
    },
  };
}

/** The two lazy save chunks (ADR 023), one `import()` loader each (ui.md: `__vite__mapDeps`). */
export interface SaveCode {
  readonly gate: () => Promise<{
    readonly chooseSave: (a: string | null, b: string | null, chain: readonly Migration[] | null) => LoadChoice;
  }>;
  readonly migrations: () => Promise<{ readonly MIGRATIONS: readonly Migration[] }>;
}

let gateLoad: ReturnType<SaveCode['gate']> | null = null;
/** The `save-gate` chunk, imported once: main.tsx starts it first thing when a slot exists, bootGame awaits it. */
export const loadSaveGate: SaveCode['gate'] = () => (gateLoad ??= import('../core/save/load.ts'));
const browserCode: SaveCode = {
  gate: loadSaveGate,
  migrations: () => import('../core/save/migrations/index.ts'),
};

/**
 * The game from the slots; `unreadable` when the game refuses the save (ADR 024); `null` when the save code could not
 * be loaded (boot state `unavailable`, ADR 023). In both of the latter the page offers a retry and nothing is written.
 */
export async function bootGame(
  storage: StorageService,
  fresh: () => GameState,
  code: SaveCode = browserCode,
): Promise<Boot | RefusedBoot | null> {
  let raw: [string | null, string | null];
  try {
    raw = await Promise.all([storage.load('a'), storage.load('b')]);
  } catch {
    // Cannot read ≠ nothing saved: play, but never write over slots we could not see.
    return { state: fresh(), notice: 'unavailable', saver: createSaver(storage, null, 0, false) };
  }
  const [a, b] = raw;
  // Nothing saved: a new game, no save code loaded.
  if (a === null && b === null) return { state: fresh(), notice: 'none', saver: createSaver(storage, null) };
  let choice: LoadChoice;
  try {
    const { chooseSave } = await code.gate();
    choice = chooseSave(a, b, null);
    if (choice.kind === 'needsChain') choice = chooseSave(a, b, (await code.migrations()).MIGRATIONS);
  } catch (error) {
    console.error('the save code failed to load', error);
    return null;
  }
  const texts = { a, b };
  /**
   * Keeps a slot's text aside before a game may write over it: whether it may be written. A damaged copy is best effort
   * (review M8-04); a refused one that cannot be kept (ADR 024) keeps saving off, so it is never written over.
   */
  const keep = (slot: Slot, refused?: boolean): Promise<boolean> | boolean => {
    const text = texts[slot];
    return (
      text === null ||
      storage.backup(slot, text, refused).then(
        () => true,
        () => !refused,
      )
    );
  };
  switch (choice.kind) {
    case 'loaded': {
      // The other slot is the saver's next write.
      const kept = !choice.fallback || (await keep(other(choice.slot), choice.refused !== null));
      return {
        state: choice.state,
        notice: kept ? (choice.fallback ? 'restored' : 'none') : 'unavailable',
        saver: createSaver(storage, choice.slot, choice.seq, kept),
      };
    }
    case 'unreadable':
    case 'newer':
      return { ...choice, raw: texts };
    case 'fresh':
      if (choice.reason === 'corrupt') {
        // Keep the damaged text (often only the checksum is off) for an import or a bug report (M9).
        await Promise.all([keep('a'), keep('b')]);
      }
      return {
        state: fresh(),
        notice: choice.reason === 'corrupt' ? 'corrupt' : 'none',
        saver: createSaver(storage, null),
      };
    case 'needsChain':
      // Unreachable: the chain was given (a step missing from it is a `migration` refusal, a corrupt slot). Never fresh.
      return null;
  }
}
