// Save storage (SPEC §9.4–9.5, rules/platform.md; plan M1-13). Two slots that the saver writes in turn; the web build
// keeps them in localStorage (Capacitor Preferences in M9, plan Q9). A storage that throws (quota, private mode,
// blocked — even touching `localStorage` can throw) never crashes the game: a failed read rejects, so the boot can
// tell «cannot read» from «no save» and refuse to write over what it could not read; a failed write rejects too.
import type { Slot } from '../core/save/load.ts';

export interface StorageService {
  /** The slot's text, `null` = empty; rejects when the storage cannot be read. */
  load(slot: Slot): Promise<string | null>;
  save(slot: Slot, data: string): Promise<void>;
  /** Keeps a copy of damaged saves next to the slots, once, before a fresh game writes over them. */
  backup(slot: Slot, data: string): Promise<void>;
  /**
   * «Скинути прогрес» (UI-05): removes the game's own keys — both slots and the damaged copies — and nothing else
   * (`ck.prefs`, ADR 016, and every other key stay). Never a whole-storage clear. Not atomic: one key at a time, so a
   * storage that fails midway leaves some keys. The reset is then refused and the game kept in memory; the next
   * autosave (≤ 10 s, or the pause) writes it again with the next `seq`, which the boot loads (ADR 017); until then a
   * boot may find only the older slot — it heals itself.
   */
  erase(): Promise<void>;
}

const KEY: Readonly<Record<Slot, string>> = { a: 'ck.save_a', b: 'ck.save_b' };
const BACKUP: Readonly<Record<Slot, string>> = { a: 'ck.save_damaged_a', b: 'ck.save_damaged_b' };

/** Every key a game writes (the slots and the damaged copies): what a reset removes. */
const GAME_KEYS: readonly string[] = [...Object.values(KEY), ...Object.values(BACKUP)];

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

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
    backup: (slot, data) =>
      attempt((s) => {
        if (s.getItem(BACKUP[slot]) === null) s.setItem(BACKUP[slot], data);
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
export function memoryStorage(): StorageService & { readonly backups: ReadonlyMap<Slot, string> } {
  const slots = new Map<Slot, string>();
  const backups = new Map<Slot, string>();
  return {
    backups,
    load: (slot) => Promise.resolve(slots.get(slot) ?? null),
    save: (slot, data) => {
      slots.set(slot, data);
      return Promise.resolve();
    },
    backup: (slot, data) => {
      if (!backups.has(slot)) backups.set(slot, data);
      return Promise.resolve();
    },
    erase: () => {
      slots.clear();
      backups.clear();
      return Promise.resolve();
    },
  };
}
