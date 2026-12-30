// The phone's storage (ADR 034, M9-03): Capacitor Preferences (Android SharedPreferences) behind the synchronous
// `KeyValue` the game already uses. Every `ck.*` key is read once at boot; from then on a read is the memory's, and a
// write goes to the plugin in the same turn — a page being left may never get an answer, so nothing waits for one. The
// Capacitor bridge does the calls one by one in the order they were sent (one HandlerThread, 8.6.3 `Bridge.java`), so a
// later write of a key is the one that stays. The promise of a write settles with the disk's answer: a save counts only
// then. A refused write puts the memory back to what the disk holds, so no copy is ever believed kept that is not.
// Lazy: only preferences.ts imports it, and only on native.
import type { KeyValue } from './storage.ts';

/** The subset of `@capacitor/preferences` used here (checked against the installed typings in preferences.ts). */
export interface PreferencesLike {
  keys(): Promise<{ keys: string[] }>;
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

/** The game's keys: the slots and their copies, the prefs, the notifications' log. */
const OURS = 'ck.';

/** A disk that cannot be read: every touch throws, as a blocked `localStorage` does (the boot plays unsaved). */
function blocked(cause: unknown): KeyValue {
  const fail = (): never => {
    throw new Error('the phone storage cannot be read', { cause });
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

export async function openStore(plugin: PreferencesLike): Promise<KeyValue> {
  /** What the disk is known to hold. */
  const disk = new Map<string, string>();
  try {
    const keys = (await plugin.keys()).keys.filter((key) => key.startsWith(OURS));
    const values = await Promise.all(keys.map((key) => plugin.get({ key })));
    keys.forEach((key, i) => {
      const value = values[i]?.value ?? null;
      if (value !== null) disk.set(key, value);
    });
  } catch (error) {
    return blocked(error);
  }
  const memory = new Map(disk);
  const put = (into: Map<string, string>, key: string, value: string | null): void => {
    if (value === null) into.delete(key);
    else into.set(key, value);
  };
  const write = async (key: string, value: string | null): Promise<void> => {
    put(memory, key, value);
    try {
      await (value === null ? plugin.remove({ key }) : plugin.set({ key, value }));
    } catch (error) {
      // Unless a later write of the key is on its way: that one answers for itself.
      if ((memory.get(key) ?? null) === value) put(memory, key, disk.get(key) ?? null);
      throw error;
    }
    put(disk, key, value);
  };
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: write,
    removeItem: (key) => write(key, null),
  };
}
