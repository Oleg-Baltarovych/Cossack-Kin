// Save encoding (SPEC §9.5, rules/save.md, rules/security.md; plan M1-13). A save is the JSON envelope
// `{ version, seq, checksum, payload }` (`seq` counts the writes: it orders two slots with the same `lastSeen`) where
// `payload` is the state's JSON as a string (Big → its save string) and `checksum` = FNV-1a 32 of that string. This
// half stays in the start (the saver writes with it); decoding is `decode.ts`, in the `save-gate` chunk (ADR 023).
import type { GameState } from '../state.ts';
import { STATE_VERSION } from '../state.ts';
import { fnv1a32 } from './checksum.ts';

/** The persisted shape's version: the state's version (a save change bumps both, rules/save.md). */
export const SAVE_VERSION = STATE_VERSION;

/** The save string of `state`; `seq` = the write number (the saver counts it up). */
export function encodeSave(state: GameState, seq = 0): string {
  const payload = JSON.stringify(state);
  return JSON.stringify({ version: SAVE_VERSION, seq, checksum: fnv1a32(payload), payload });
}

const utf8 = new TextEncoder();

/** The save as base64 of its UTF-8 bytes (copy-paste safe; SPEC §9.5: for moving a game and for bug reports). */
export function exportSave(state: GameState): string {
  let binary = '';
  for (const byte of utf8.encode(encodeSave(state))) binary += String.fromCharCode(byte);
  return btoa(binary);
}
