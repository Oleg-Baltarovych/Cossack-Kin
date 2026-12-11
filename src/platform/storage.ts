// Save storage (SPEC §9.4–9.5, rules/platform.md; plan M1-13). Two slots that the saver writes in turn; the web build
// keeps them in localStorage (Capacitor Preferences in M9, plan Q9). A storage that throws (quota, private mode,
// blocked — even touching `localStorage` can throw) never crashes the game: a failed read rejects, so the boot can
// tell «cannot read» from «no save» and refuse to write over what it could not read; a failed write rejects too.
import type { Slot } from '../core/save/load.ts';

export interface StorageService {
  /** The slot's text, `null` = empty; rejects when the storage cannot be read. */
  load(slot: Slot): Promise<string | null>;
  save(slot: Slot, data: string): Promise<void>;
  /**
   * Keeps a copy of a slot next to the slots before a game writes over it: a damaged one (`ck.save_damaged_*`), or with
   * `refused` one the game refused (ADR 024: whole checksum, but the gate or a migration said no — `ck.save_refused_*`).
   * A kept copy is never dropped for a different one: it turns `<key>_prev` (one level — an older `_prev` goes, the
   * accepted loss); the same text again moves nothing (`keepCopy`). Rejects when the storage will not write.
   */
  backup(slot: Slot, data: string, refused?: boolean): Promise<void>;
  /**
   * «Скинути прогрес» (UI-05): removes the game's own keys — the slots, the damaged and refused copies with their `_prev`
   * — and nothing else
   * (`ck.prefs`, ADR 016, and every other key stay). Never a whole-storage clear. Not atomic: one key at a time, so a
   * storage that fails midway leaves some keys. The reset is then refused and the game kept in memory; the next
   * autosave (≤ 10 s, or the pause) writes it again with the next `seq`, which the boot loads (ADR 017); until then a
   * boot may find only the older slot — it heals itself.
   */
  erase(): Promise<void>;
}

export const KEY: Readonly<Record<Slot, string>> = { a: 'ck.save_a', b: 'ck.save_b' };
/** A slot's kept copy: `ck.save_damaged_<slot>`, or a refused save's `ck.save_refused_<slot>` (ADR 024, Settings). */
export const copyKey = (refused: boolean | undefined, slot: Slot): string =>
  `ck.save_${refused ? 'refused' : 'damaged'}_${slot}`;

/** The key a kept copy moves to when a different copy takes its place (ADR 024). */
export const PREV = '_prev';

/** Every key a game writes (the slots, the copies and their previous ones): what a reset removes. */
const GAME_KEYS: readonly string[] = [
  ...Object.values(KEY),
  ...[false, true].flatMap((refused) =>
    (['a', 'b'] as const).flatMap((slot) => [copyKey(refused, slot), copyKey(refused, slot) + PREV]),
  ),
];

export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Writes the copy `data` under `key`; a different copy there first turns `key + PREV` (one level). */
export function keepCopy(s: KeyValue, key: string, data: string): void {
  const kept = s.getItem(key);
  if (kept === data) return;
  if (kept !== null) s.setItem(key + PREV, kept);
  s.setItem(key, data);
}

export function webStorage(open: () => KeyValue = () => localStorage): StorageService {
  const attempt = <T>(run: (store: KeyValue) => T): Promise<T> => {
    try {
      return Promise.resolve(run(open()));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
  return {
    load: (slot) => attempt((s) => s.getItem(KEY[slot])),
    // Synchronous on the web: a save on `pagehide` lands before unload.
    save: (slot, data) =>
      attempt((s) => {
        s.setItem(KEY[slot], data);
      }),
    backup: (slot, data, refused) =>
      attempt((s) => {
        keepCopy(s, copyKey(refused, slot), data);
      }),
    erase: () =>
      attempt((s) => {
        for (const key of GAME_KEYS) s.removeItem(key);
      }),
  };
}

/**
 * Whether the web slots hold anything (synchronous, never throws: blocked storage = false). main.tsx asks it before
 * anything else, to start fetching the `save-gate` chunk in parallel with the rest of the start (ADR 023).
 */
export function hasWebSave(open: () => Pick<Storage, 'getItem'> = () => localStorage): boolean {
  try {
    const s = open();
    return s.getItem(KEY.a) !== null || s.getItem(KEY.b) !== null;
  } catch {
    return false;
  }
}

/** In memory: debug presets (a screenshot state must not be saved over the player's game) and tests. */
export function memoryStorage(): StorageService & { readonly keys: ReadonlyMap<string, string> } {
  const keys = new Map<string, string>();
  const kv: KeyValue = {
    getItem: (key) => keys.get(key) ?? null,
    setItem: (key, value) => {
      keys.set(key, value);
    },
    removeItem: (key) => {
      keys.delete(key);
    },
  };
  return { ...webStorage(() => kv), keys };
}
