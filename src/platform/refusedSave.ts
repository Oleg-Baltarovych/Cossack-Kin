// A refused save's way out (ADR 024, SPEC §9.5): «Почати заново» on the screen «Збереження не відкривається» and the
// kept copies Settings offers as files. Only lazy code imports this module (the refused-save screen, the settings
// page): the start keeps only the copy beside a readable slot (`StorageService.backup`, refused). A kept copy is never
// destroyed before a newer verified one exists: a different one turns `_prev` (`keepCopy`, one level). Web storage
// only; Capacitor storage comes in M9.
import type { Slot } from '../core/save/load.ts';
import { copyKey, KEY, keepCopy, PREV, type KeyValue } from './storage.ts';

const SLOTS: readonly Slot[] = ['a', 'b'];
/** The last instant a `Date` holds (ECMAScript): past it `toISOString` throws. */
const MAX_DATE_MS = 8.64e15;

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : null;

/** When the save was last played (`time.lastSeen` in its payload), null when the text does not say. */
function lastSeenOf(raw: string): number | null {
  try {
    const payload = record(JSON.parse(raw))?.['payload'];
    if (typeof payload !== 'string') return null;
    const seen = record(record(JSON.parse(payload))?.['time'])?.['lastSeen'];
    return typeof seen === 'number' && seen >= 0 && seen <= MAX_DATE_MS ? seen : null;
  } catch {
    return null;
  }
}

/** The UTC day (YYYY-MM-DD) the save was last played, from its own text — never the clock; null when it does not say. */
export function refusedDate(raw: string): string | null {
  const seen = lastSeenOf(raw);
  return seen === null ? null : new Date(seen).toISOString().slice(0, 10);
}

/** The file a refused save is exported as, dated by its own last play. */
export function refusedFileName(raw: string): string {
  const day = refusedDate(raw);
  return `cossack-kin-save-refused${day === null ? '' : `-${day}`}.txt`;
}

/**
 * Every kept refused copy (both slots, current and `_prev`) once, the latest played first (by `lastSeen`: the write
 * number restarts after a reset); [] when none is kept or the storage cannot be read.
 */
export function refusedCopies(open: () => Pick<Storage, 'getItem'> = () => localStorage): Promise<string[]> {
  try {
    const s = open();
    const texts = SLOTS.flatMap((slot) => [copyKey(true, slot), copyKey(true, slot) + PREV]).map((key) =>
      s.getItem(key),
    );
    const kept = [...new Set(texts.filter((t) => t !== null))];
    return Promise.resolve(kept.sort((x, y) => (lastSeenOf(y) ?? -1) - (lastSeenOf(x) ?? -1)));
  } catch {
    return Promise.resolve([]);
  }
}

/**
 * «Почати заново»: each non-empty slot becomes its refused copy (a different older copy turns `_prev`), both are read
 * back, and the slots must still hold what the boot read (another tab or webview may have written since) — only then
 * are the slots removed and the next boot is a fresh game. Anything else removes nothing (`copyFailed`). `force`
 * («Почати без копії») skips the copies, not the slot check; a storage that will not remove them → `storage`.
 * `ck.prefs` and the damaged copies stay.
 */
export function startAnew(
  raw: { readonly a: string | null; readonly b: string | null },
  force: boolean,
  open: () => KeyValue = () => localStorage,
): Promise<'done' | 'copyFailed' | 'storage'> {
  let s: KeyValue;
  try {
    s = open();
    const copied = SLOTS.filter((slot) => !force && raw[slot] !== null);
    for (const slot of copied) keepCopy(s, copyKey(true, slot), raw[slot] ?? '');
    if (copied.some((slot) => s.getItem(copyKey(true, slot)) !== raw[slot])) return Promise.resolve('copyFailed');
    if (SLOTS.some((slot) => s.getItem(KEY[slot]) !== raw[slot])) return Promise.resolve('copyFailed');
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
