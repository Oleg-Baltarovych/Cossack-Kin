// A refused save's way out (ADR 024, SPEC §9.5): «Почати заново» on the screen «Збереження не відкривається» and the
// kept copy Settings offers as a file. Only lazy code imports this module (the `save-refused` chunk, the settings
// page): the start keeps only the copy beside a readable slot (`StorageService.backup`, refused). Web storage only; Capacitor storage comes in M9.
import type { Slot } from '../core/save/load.ts';
import { KEY, REFUSED, type KeyValue } from './storage.ts';

const SLOTS: readonly Slot[] = ['a', 'b'];

/** The envelope's write number, -1 when the text is no envelope: the later of two kept copies is the game. */
function seqOf(raw: string): number {
  try {
    const v: unknown = JSON.parse(raw);
    const seq = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)['seq'] : undefined;
    return typeof seq === 'number' ? seq : -1;
  } catch {
    return -1;
  }
}

/** The kept refused copy (the later write of the two), `null` when none is kept or the storage cannot be read. */
export function refusedCopy(open: () => Pick<Storage, 'getItem'> = () => localStorage): Promise<string | null> {
  try {
    const s = open();
    const [a, b] = SLOTS.map((slot) => s.getItem(REFUSED[slot]));
    if (a == null || b == null) return Promise.resolve(a ?? b ?? null);
    return Promise.resolve(seqOf(b) > seqOf(a) ? b : a);
  } catch {
    return Promise.resolve(null);
  }
}

/**
 * «Почати заново»: both raw slots become the refused copies (replacing older ones: these are the progress) and are read
 * back; only then the slots are removed — the next boot is a fresh game. A copy that fails or reads back different
 * removes nothing (`copyFailed`); `force` («Почати без копії») removes the slots without a copy; a storage that will
 * not remove them → `storage`. `ck.prefs` and the damaged copies stay.
 */
export function startAnew(
  raw: { readonly a: string | null; readonly b: string | null },
  force: boolean,
  open: () => KeyValue = () => localStorage,
): Promise<'done' | 'copyFailed' | 'storage'> {
  let s: KeyValue;
  try {
    s = open();
    if (!force)
      for (const slot of SLOTS) {
        const text = raw[slot];
        if (text === null) s.removeItem(REFUSED[slot]);
        else s.setItem(REFUSED[slot], text);
        if (s.getItem(REFUSED[slot]) !== text) return Promise.resolve('copyFailed');
      }
  } catch {
    return Promise.resolve('copyFailed');
  }
  try {
    for (const slot of SLOTS) s.removeItem(KEY[slot]);
    return Promise.resolve('done');
  } catch {
    return Promise.resolve('storage');
  }
}
