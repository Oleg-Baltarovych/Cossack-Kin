// Export / import / reset of the game (SPEC §9.5; plan M4.5 UI-05, owner Q3/Q12/Q13). Loaded lazily by the settings
// page (UI-12) and the dev/test hook — nothing here is needed at start.
// - Export (Q3): the base64 of the current save envelope (`exportSave`).
// - Import: the text is untrusted — it takes exactly the decode of a stored slot (`importSave` → size → version →
//   envelope → checksum → migrations → validateState); a refusal is a typed reason with the game and the slots left
//   byte for byte as they were. A success: the save's language table is loaded first, then `resume` (the clock gates of
//   a return: a save from the future counts nothing, a long gap is capped) → `store.replace` (`StateReplaced`) → one
//   write through the normal saver: the slot that is NOT the newest, so the game it replaced stays the other slot's
//   copy until the next save.
// - Reset (Q12): the game's own keys are removed (never a storage clear), then a new game — with its onboarding — that
//   keeps the language, number format and zone; device prefs (`ck.prefs`, ADR 016) are outside the game and untouched.
// - Saving off (a newer save, unreadable storage): import and reset are refused (`saveOff`) before anything is read.
import type { Big } from '../core/big.ts';
import { resume } from '../core/offline.ts';
import { exportSave, importSave, type DecodeFailure } from '../core/save/serialize.ts';
import { createInitialState, type GameState, type Lang, type VillageState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import type { Saver } from './saves.ts';

/** Why an import (or a reset: `saveOff`) was refused; the UI names each one. */
export type TransferRefusal = DecodeFailure | 'saveOff';

/** What the confirmation window shows before an import (Q13): the land, the ducats, when it was last played. */
export interface ImportSummary {
  readonly land: VillageState['id'];
  readonly ducats: Big;
  /** ms (epoch). */
  readonly lastSeen: number;
}

export type ImportCheck =
  { readonly ok: true; readonly summary: ImportSummary } | { readonly ok: false; readonly reason: TransferRefusal };

/** `saved`: the new game is in its slot (false: the write failed — the next autosave tries again). */
export type TransferResult =
  | { readonly ok: true; readonly saved: boolean }
  | { readonly ok: false; readonly reason: TransferRefusal }
  /** Reset only: the storage would not remove the old slots — the game was not replaced. */
  | { readonly ok: false; readonly reason: 'storage' };

export interface TransferDeps {
  readonly store: Pick<GameStore, 'getState' | 'replace'>;
  readonly saver: Saver;
  /** Loads a language's table (i18n `loadLang`); a failure does not stop the import — the UI shows uk meanwhile. */
  readonly loadLang: (lang: Lang) => Promise<void>;
  /** A new game's seed (platform CSPRNG, `loop.ts` `newSeed`). */
  readonly newSeed: () => number;
}

export interface Transfer {
  /** false: saving is off — import and reset are disabled, with the boot notice as the reason (Q13). */
  readonly saving: boolean;
  /** Decodes `text` for the confirmation window; changes nothing. */
  checkImport(text: string): ImportCheck;
  /** Replaces the game with the imported one at `now` (ms). Never throws. */
  importGame(text: string, now: number): Promise<TransferResult>;
  /** A new game at `now` (ms) with the current settings. Never throws. */
  resetGame(now: number): Promise<TransferResult>;
}

/** The text «Копіювати» / «Зберегти файлом» hand out (Q3). */
export function exportText(state: GameState): string {
  return exportSave(state);
}

const summaryOf = (s: GameState): ImportSummary => ({
  land: s.village.id,
  ducats: s.currencies.ducats,
  lastSeen: s.time.lastSeen,
});

export function createTransfer({ store, saver, loadLang, newSeed }: TransferDeps): Transfer {
  const decode = (text: string) =>
    saver.enabled ? importSave(text) : ({ ok: false, reason: 'saveOff' } as const satisfies ImportCheck);

  /** The new state in, then its one write (autosave writes it on `StateReplaced`; the saver shares that write). */
  const replaceAndWrite = async (state: GameState): Promise<TransferResult> => {
    store.replace(state);
    return { ok: true, saved: await saver.writeNow(store.getState()) };
  };

  return {
    saving: saver.enabled,
    checkImport(text) {
      const r = decode(text);
      return r.ok ? { ok: true, summary: summaryOf(r.state) } : r;
    },
    async importGame(text, now) {
      const r = decode(text);
      if (!r.ok) return r;
      // An import can change the language: its table first, so the first frame after is never uk text in an en game.
      try {
        await loadLang(r.state.settings.lang);
      } catch (error) {
        console.error('language %s failed to load for the import; showing uk', r.state.settings.lang, error);
      }
      return replaceAndWrite(resume(r.state, now).state);
    },
    async resetGame(now) {
      if (!saver.enabled) return { ok: false, reason: 'saveOff' };
      // The old slots go first: a save with a later clock must not win the next boot over the new game.
      if (!(await saver.erase())) return { ok: false, reason: 'storage' };
      const settings = store.getState().settings;
      return replaceAndWrite({ ...createInitialState({ seed: newSeed(), now }), settings });
    },
  };
}
