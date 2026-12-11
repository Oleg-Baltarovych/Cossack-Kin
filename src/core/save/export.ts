// The export format (SPEC §9.5): a save string as base64 of its UTF-8 bytes — copy-paste safe, for moving a game and
// for bug reports; `importSave` (decode.ts) reads it back. Not start code: only the settings page (`transfer.ts`) and
// the refused-save screen (ADR 024) export, so this stays out of `encode.ts`, which the start keeps for the saver.
import type { GameState } from '../state.ts';
import { encodeSave } from './encode.ts';

const utf8 = new TextEncoder();

/** A raw save string (a slot's text) in the export format. */
export function exportRaw(raw: string): string {
  let binary = '';
  for (const byte of utf8.encode(raw)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The state's save in the export format. */
export function exportSave(state: GameState): string {
  return exportRaw(encodeSave(state));
}
