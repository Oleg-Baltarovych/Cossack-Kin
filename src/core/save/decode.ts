// Save decoding (SPEC §9.5, rules/save.md, rules/security.md; plan M1-13; ADR 023). The envelope is `encode.ts`'s.
// Decoding treats its input as hostile: size cap → JSON.parse → a newer version first (whatever else changed in a newer
// format, it is never mistaken for damage and overwritten) → exact envelope → checksum → migration chain →
// `validateState`. It never throws. This module, `load.ts` and the gate are the `save-gate` chunk: the start never
// imports them; the migration steps come in as `chain` (null: not loaded — an older save answers `needsChain`).
import { SAVE } from '../../content/numbers.ts';
import { STATE_VERSION, type GameState } from '../state.ts';
import { fnv1a32 } from './checksum.ts';
import { SAVE_VERSION } from './encode.ts';
import { validateState } from './gate.ts';
import { runChain, type Migration } from './migrate.ts';

export type DecodeFailure =
  /** Longer than SAVE.maxChars: refused unread. */
  | 'tooLarge'
  /** Not JSON. */
  | 'json'
  /** Not exactly `{ version, checksum, payload }` of the right types. */
  | 'envelope'
  /** The payload does not match its checksum (a damaged slot). */
  | 'checksum'
  /** Written by a newer game: never load or overwrite it. */
  | 'newer'
  /** An older save and no migration chain given (`chain` null): load the chain and decode again. */
  | 'needsChain'
  /** Older than any version this game knows, or a hole in the migration chain. */
  | 'migration'
  /** The payload is not a valid state (validateState). */
  | 'invalid';

/** The checksum is whole (the game wrote this save) but the chain or the gate said no: never damage (ADR 024). */
export type Refusal = 'migration' | 'invalid';

export type DecodeResult =
  | { readonly ok: true; readonly state: GameState; readonly seq: number }
  | { readonly ok: false; readonly reason: Exclude<DecodeFailure, Refusal> }
  /** A refused save keeps its write number: of two refused slots the later write is the game (ADR 024). */
  | { readonly ok: false; readonly reason: Refusal; readonly seq: number };

const FIRST_VERSION = 1;
const ENVELOPE_KEYS = ['checksum', 'payload', 'seq', 'version'];

/** A JSON object whose `version` says a newer game wrote it. */
function claimsNewer(value: unknown, current: number): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = (value as Record<string, unknown>)['version'];
  return typeof v === 'number' && v > current;
}

function parse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** `raw` decoded with the migration steps `chain` (null: none loaded — an older save is `needsChain`). */
export function decodeSave(raw: string, chain: readonly Migration[] | null): DecodeResult {
  if (raw.length > SAVE.maxChars) return { ok: false, reason: 'tooLarge' };
  const outer = parse(raw);
  if (!outer.ok) return { ok: false, reason: 'json' };
  const env = outer.value;
  if (claimsNewer(env, SAVE_VERSION)) return { ok: false, reason: 'newer' };
  if (env === null || typeof env !== 'object' || Array.isArray(env)) return { ok: false, reason: 'envelope' };
  // Own keys only, exactly the three: a crafted `__proto__` key is an own property after JSON.parse.
  const keys = Object.keys(env).sort();
  if (keys.length !== ENVELOPE_KEYS.length || keys.some((k, i) => k !== ENVELOPE_KEYS[i]))
    return { ok: false, reason: 'envelope' };
  const { version, seq, checksum, payload } = env as Record<string, unknown>;
  if (typeof version !== 'number' || !Number.isInteger(version) || typeof checksum !== 'string')
    return { ok: false, reason: 'envelope' };
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0 || seq > SAVE.maxSeq)
    return { ok: false, reason: 'envelope' };
  if (typeof payload !== 'string') return { ok: false, reason: 'envelope' };
  if (fnv1a32(payload) !== checksum) return { ok: false, reason: 'checksum' };
  if (version < FIRST_VERSION) return { ok: false, reason: 'migration', seq };
  const inner = parse(payload);
  if (!inner.ok) return { ok: false, reason: 'json' };
  // A payload from a newer state shape inside an old envelope: still a newer game's save.
  if (claimsNewer(inner.value, STATE_VERSION)) return { ok: false, reason: 'newer' };
  if (version < STATE_VERSION && chain === null) return { ok: false, reason: 'needsChain' };
  const migrated = runChain(inner.value, version, chain ?? []);
  if (!migrated.ok) return { ok: false, reason: 'migration', seq };
  const valid = validateState(migrated.value);
  return valid.ok ? { ok: true, state: valid.state, seq } : { ok: false, reason: 'invalid', seq };
}

// --- import (SPEC §9.5: a base64 string for moving a game and for bug reports; `exportSave` is in export.ts) ----

const BYTE = 0xff;
/** Most UTF-8 bytes one UTF-16 unit can take. */
const UTF8_MAX_BYTES = 3;
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * The longest import text read at all: a save of maxChars UTF-16 units is at most 3 UTF-8 bytes each, and base64 is 4/3
 * of the bytes — past this bound the text cannot hold a save decodeSave would accept (the exact limit is applied after
 * decoding). The settings page refuses a longer file before reading it (UI-12).
 */
export const IMPORT_MAX_CHARS = Math.ceil((SAVE.maxChars * UTF8_MAX_BYTES * 4) / 3) + 4;

/** The other way round; anything that is not a valid exported save is refused, never thrown. */
export function importSave(text: string, chain: readonly Migration[] | null): DecodeResult {
  if (text.length > IMPORT_MAX_CHARS) return { ok: false, reason: 'tooLarge' };
  let raw: string;
  try {
    const binary = atob(text.trim());
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0) & BYTE);
    raw = fromUtf8.decode(bytes);
  } catch {
    return { ok: false, reason: 'json' };
  }
  const r = decodeSave(raw, chain);
  // Rights never travel in a file (SPEC §4.4, ADR 021): an imported game asks Play again; until then it has none.
  if (!r.ok) return r;
  return { ...r, state: { ...r.state, purchases: { ...r.state.purchases, cache: NO_CACHE } } };
}

/** The entitlement cache of a game Play has not answered for yet. */
const NO_CACHE = { noAds: false, starter: false, checkedAt: 0 } as const;
