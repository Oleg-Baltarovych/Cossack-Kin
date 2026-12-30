// Device prefs (ADR 016, SPEC §6.8/§9.4; plan UI-03): motion, larger text, vibration and the volumes live in their own
// versioned record `ck.prefs`, outside GameState — not in the save, the export or a reset. The stored text is untrusted
// input: a size limit, exact keys, enums and bounds; anything wrong gives the defaults, never a throw and never a
// blocked boot. A record from a newer game — or one too long to read, which may be one — is read as the defaults and
// never written over. The key set is exact on purpose: any new key is a `v` bump (ADR 016). Storage that throws
// (blocked, quota, private mode — even touching `localStorage` can throw) falls back to memory for the session.

import { deviceStore, type KeyValue } from './storage.ts';

export type MotionChoice = 'system' | 'less' | 'full';
export type TextSize = 'normal' | 'large';
/** «Вигляд» (v3, ADR 030): the white shirt, the black one, or by the hour (`themeOf`). */
export type LookChoice = 'dark' | 'light' | 'auto';
export type NotifyChoice = 'unset' | 'on' | 'off';

export interface Prefs {
  readonly v: 3;
  /** «Менше руху»: `system` follows prefers-reduced-motion; an explicit choice beats it (Q9). */
  readonly motion: MotionChoice;
  /** «Більший текст» (Q2): +1 device px per font px. */
  readonly text: TextSize;
  readonly vibration: boolean;
  /** Volumes 0…10 (kept until the audio in M7, Q11). */
  readonly music: number;
  readonly sfx: number;
  /** Local notifications (v2, ADR 027): not asked yet, wanted or not. */
  readonly notify: NotifyChoice;
  readonly look: LookChoice;
}

export const PREFS_KEY = 'ck.prefs';
/** Longest stored text read at all: a valid record is under 140 chars. */
export const PREFS_MAX_CHARS = 256;
const VERSION = 3;
const VOLUME_MAX = 10;

export const DEFAULT_PREFS: Prefs = Object.freeze({
  v: VERSION,
  motion: 'system',
  text: 'normal',
  vibration: true,
  music: 7,
  sfx: 7,
  notify: 'unset',
  look: 'dark',
});

const MOTIONS: readonly MotionChoice[] = ['system', 'less', 'full'];
const TEXTS: readonly TextSize[] = ['normal', 'large'];
const NOTIFY: readonly NotifyChoice[] = ['unset', 'on', 'off'];
const LOOKS: readonly LookChoice[] = ['dark', 'light', 'auto'];
const KEYS: readonly string[] = Object.keys(DEFAULT_PREFS);

const isVolume = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= VOLUME_MAX;

/** A record of exactly the prefs' keys with valid values, as a fresh plain object; else `null`. */
export function validPrefs(x: unknown): Prefs | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const keys = Object.keys(x);
  // Own `__proto__` (JSON.parse makes one) or any unknown or missing key: the whole record is suspect.
  if (keys.length !== KEYS.length || !keys.every((k) => KEYS.includes(k))) return null;
  // A non-null, non-array object: reading its own keys as unknown values is safe (each is checked below).
  const r = x as Record<string, unknown>;
  const motion = MOTIONS.find((m) => m === r['motion']);
  const text = TEXTS.find((t) => t === r['text']);
  const notify = NOTIFY.find((n) => n === r['notify']);
  const look = LOOKS.find((l) => l === r['look']);
  const { vibration, music, sfx } = r;
  if (r['v'] !== VERSION || !motion || !text || !notify || !look || typeof vibration !== 'boolean') return null;
  if (!isVolume(music) || !isVolume(sfx)) return null;
  return { v: VERSION, motion, text, vibration, music, sfx, notify, look };
}

/** The stored text → prefs; garbage, a wrong shape or a too-long text → the defaults. Never throws. */
export function parsePrefs(raw: string | null): Prefs {
  return readStored(raw).prefs;
}

/**
 * `locked`: a record this game must not write over — a later version, or one over the size limit (it is never parsed,
 * so it may be a later version that grew).
 */
function readStored(raw: string | null): { readonly prefs: Prefs; readonly locked: boolean } {
  if (raw === null) return { prefs: DEFAULT_PREFS, locked: false };
  if (raw.length > PREFS_MAX_CHARS) return { prefs: DEFAULT_PREFS, locked: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { prefs: DEFAULT_PREFS, locked: false };
  }
  // Any object may carry `v`; reading one property of unknown type is safe (checked right below).
  const v = typeof parsed === 'object' && parsed !== null ? (parsed as { v?: unknown }).v : undefined;
  const locked = typeof v === 'number' && Number.isInteger(v) && v > VERSION;
  // An older record lacks only the keys added since: the player's choices stay, a new key takes its default (v1 → the
  // question about notifications is still to come, ADR 027; v2 → the default look, ADR 030). The spread keeps any other
  // own key, so `validPrefs` still refuses a record with one.
  const { notify, look } = DEFAULT_PREFS;
  const record =
    v === 1
      ? { ...(parsed as object), v: VERSION, notify, look }
      : v === 2
        ? { ...(parsed as object), v: VERSION, look }
        : parsed;
  return { prefs: (locked ? null : validPrefs(record)) ?? DEFAULT_PREFS, locked };
}

export interface PrefsService {
  /** Synchronous: read before the first frame so the UI scale is right at once. */
  load(): Prefs;
  save(prefs: Prefs): void;
}

/** In the device's storage (`deviceStore`). Writes only when the record changed. */
export function webPrefs(open: () => Pick<KeyValue, 'getItem' | 'setItem'> = deviceStore): PrefsService {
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
      locked = r.locked;
      return r.prefs;
    },
    // The «never over a newer record» guarantee rests on the boot read (`stored` is read once): one tab runs the game
    // (Web Lock, platform/singleTab.ts), and a second tab (`OtherTab`) never writes prefs.
    save: (prefs) => {
      const raw = read();
      if (locked || readStored(raw).locked) {
        locked = true;
        return;
      }
      const text = JSON.stringify(prefs);
      if (text === raw) return;
      try {
        // Refused later (the phone's storage): as below, the choice holds for this session.
        Promise.resolve(open().setItem(PREFS_KEY, text)).catch(() => undefined);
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
