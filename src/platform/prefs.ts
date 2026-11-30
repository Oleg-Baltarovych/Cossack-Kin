// Device prefs (ADR 016, SPEC §6.8/§9.4; plan UI-03): motion, larger text, vibration and the volumes live in their own
// versioned record `ck.prefs`, outside GameState — not in the save, the export or a reset. The stored text is untrusted
// input: a size limit, exact keys, enums and bounds; anything wrong gives the defaults, never a throw and never a
// blocked boot. A record from a newer game is read as the defaults and never written over. Storage that throws
// (blocked, quota, private mode — even touching `localStorage` can throw) falls back to memory for the session.

export type MotionChoice = 'system' | 'less' | 'full';
export type TextSize = 'normal' | 'large';

export interface Prefs {
  readonly v: 1;
  /** «Менше руху»: `system` follows prefers-reduced-motion; an explicit choice beats it (Q9). */
  readonly motion: MotionChoice;
  /** «Більший текст» (Q2): +1 device px per font px. */
  readonly text: TextSize;
  readonly vibration: boolean;
  /** Volumes 0…10 (kept until the audio in M7, Q11). */
  readonly music: number;
  readonly sfx: number;
}

export const PREFS_KEY = 'ck.prefs';
/** Longest stored text read at all: a valid record is under 100 chars. */
export const PREFS_MAX_CHARS = 256;
const VERSION = 1;
const VOLUME_MAX = 10;

export const DEFAULT_PREFS: Prefs = Object.freeze({
  v: VERSION,
  motion: 'system',
  text: 'normal',
  vibration: true,
  music: 7,
  sfx: 7,
});

const MOTIONS: readonly MotionChoice[] = ['system', 'less', 'full'];
const TEXTS: readonly TextSize[] = ['normal', 'large'];
const KEYS: readonly string[] = Object.keys(DEFAULT_PREFS);

const isVolume = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= VOLUME_MAX;

/** A record of exactly the prefs' keys with valid values, as a fresh plain object; else `null`. */
export function validPrefs(x: unknown): Prefs | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const keys = Object.keys(x);
  // Own `__proto__` (JSON.parse makes one) or any unknown or missing key: the whole record is suspect.
  if (keys.length !== KEYS.length || !keys.every((k) => KEYS.includes(k))) return null;
  const r = x as Record<string, unknown>;
  const motion = MOTIONS.find((m) => m === r['motion']);
  const text = TEXTS.find((t) => t === r['text']);
  const { vibration, music, sfx } = r;
  if (r['v'] !== VERSION || !motion || !text || typeof vibration !== 'boolean') return null;
  if (!isVolume(music) || !isVolume(sfx)) return null;
  return { v: VERSION, motion, text, vibration, music, sfx };
}

/** The stored text → prefs; garbage, a wrong shape or a too-long text → the defaults. Never throws. */
export function parsePrefs(raw: string | null): Prefs {
  return readStored(raw).prefs;
}

/** `newer`: a record of a later version, which this game must not write over. */
function readStored(raw: string | null): { readonly prefs: Prefs; readonly newer: boolean } {
  if (raw === null || raw.length > PREFS_MAX_CHARS) return { prefs: DEFAULT_PREFS, newer: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { prefs: DEFAULT_PREFS, newer: false };
  }
  const v = typeof parsed === 'object' && parsed !== null ? (parsed as { v?: unknown }).v : undefined;
  const newer = typeof v === 'number' && Number.isInteger(v) && v > VERSION;
  return { prefs: (newer ? null : validPrefs(parsed)) ?? DEFAULT_PREFS, newer };
}

export interface PrefsService {
  /** Synchronous: read before the first frame so the UI scale is right at once. */
  load(): Prefs;
  save(prefs: Prefs): void;
}

type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

/** `localStorage` (Capacitor Preferences in M9). Writes only when the record changed. */
export function webPrefs(open: () => KeyValue = () => localStorage): PrefsService {
  /** The text in storage as last read or written; `undefined` before the first read. */
  let stored: string | null | undefined;
  let locked = false;
  const read = (): string | null => {
    if (stored === undefined) {
      try {
        stored = open().getItem(PREFS_KEY);
      } catch {
        stored = null;
      }
    }
    return stored;
  };
  return {
    load: () => {
      const r = readStored(read());
      locked = r.newer;
      return r.prefs;
    },
    save: (prefs) => {
      const raw = read();
      if (locked || readStored(raw).newer) {
        locked = true;
        return;
      }
      const text = JSON.stringify(prefs);
      if (text === raw) return;
      try {
        open().setItem(PREFS_KEY, text);
        stored = text;
      } catch {
        // Not saved: the choice holds for this session only (the store keeps it in memory).
      }
    },
  };
}

/** In memory: tests and debug presets (a screenshot page never writes the player's prefs). */
export function memoryPrefs(initial: Prefs = DEFAULT_PREFS): PrefsService {
  let current = initial;
  return {
    load: () => current,
    save: (prefs) => {
      current = prefs;
    },
  };
}
