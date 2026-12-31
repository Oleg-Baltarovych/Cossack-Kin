// Export / import / reset of the game (SPEC §9.5; plan M4.5 UI-05, owner Q3/Q12/Q13). Loaded lazily by the settings
// page (UI-12) and the dev/test hook — nothing here is needed at start.
// - Export (Q3): the base64 of the current save envelope (`exportSave`).
// - Import: the text is untrusted — it takes exactly the decode of a stored slot (`importSave` → size → version →
//   envelope → checksum → migrations → validateState); a refusal is a typed reason with the game and the slots left
//   byte for byte as they were. A success: the save's language table is loaded first, then `resume` (the clock gates of
//   a return: a save from the future counts nothing, a long gap is capped) → `store.replace` (`StateReplaced`) → one
//   write through the normal saver, into the slot that is not the newest. That write has the highest `seq`, so it is
//   what the next boot loads whatever its `lastSeen` (ADR 017); the other slot is only stale until the next save.
// - Reset (Q12): the game's own keys are removed (never a storage clear: the slots and the damaged copies of the game
//   the player chose to destroy), then a new game — with its onboarding — that keeps the language, number format and
//   zone; device prefs (`ck.prefs`, ADR 016) are outside the game and untouched.
// - Saving off (a newer save, unreadable storage): import and reset are refused (`saveOff`) before anything is read.
// - One at a time: while an import or a reset awaits (language table, erase), another is refused (`busy`) — a double
//   tap or an import racing a reset never interleaves. The clock is read after the awaits (`now()`), so `resume` and
//   the new game's `created` are never behind the store's own ticks meanwhile.
import type { VillageId } from '../content/lands.ts';
import type { Big } from '../core/big.ts';
import { resume } from '../core/offline.ts';
import { exportSave } from '../core/save/export.ts';
import { MIGRATIONS } from '../core/save/migrations/index.ts';
import { importSave, type DecodeFailure } from '../core/save/decode.ts';
import { createInitialState, type GameState, type Lang, type VillageState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import { quietSeed } from '../core/systems/village-mechanics/wind.ts';
import type { Saver } from './saves.ts';

/** Why an import (or a reset: `saveOff`, `busy`) was refused; the UI names each one. */
export type TransferRefusal = DecodeFailure | 'saveOff' | 'busy';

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
  /** Loads a land's strings (i18n `loadLandStrings`), so the imported land never shows raw keys; a failure is logged. */
  readonly loadLand: (id: VillageId) => Promise<void>;
  /** A new game's seed (platform CSPRNG, `loop.ts` `newSeed`). */
  readonly newSeed: () => number;
  /** The game's clock (ms; `Game.now`), read after the awaits. */
  readonly now: () => number;
}

export interface Transfer {
  /** false: saving is off — import and reset are disabled, with the boot notice as the reason (Q13). */
  readonly saving: boolean;
  /** Decodes `text` for the confirmation window; changes nothing. */
  checkImport(text: string): ImportCheck;
  /** Replaces the game with the imported one. Never throws. */
  importGame(text: string): Promise<TransferResult>;
  /** A new game with the current settings. Never throws. */
  resetGame(): Promise<TransferResult>;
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

export function createTransfer({ store, saver, loadLang, loadLand, newSeed, now }: TransferDeps): Transfer {
  let busy = false;
  /** Runs `job` unless another import or reset is still under way. */
  const once = async (job: () => Promise<TransferResult>): Promise<TransferResult> => {
    if (busy) return { ok: false, reason: 'busy' };
    busy = true;
    try {
      return await job();
    } finally {
      busy = false;
    }
  };

  const decode = (text: string) =>
    saver.enabled ? importSave(text, MIGRATIONS) : ({ ok: false, reason: 'saveOff' } as const satisfies ImportCheck);

  /** The new state in, then its one write (autosave writes it on `StateReplaced`; the saver shares that write). */
  const replaceAndWrite = async (state: GameState): Promise<TransferResult> => {
    store.replace(state);
    return { ok: true, saved: await saver.writeNow(store.getState()) };
  };

  return {
    saving: saver.enabled,
    checkImport(text) {
      const r = decode(text);
      return r.ok ? { ok: true, summary: summaryOf(r.state) } : { ok: false, reason: r.reason };
    },
    importGame: (text) =>
      once(async () => {
        const r = decode(text);
        // The reason only: a refusal's write number (ADR 024) is the boot's, not the player's.
        if (!r.ok) return { ok: false, reason: r.reason };
        // An import can change the language: its table first, so the first frame after is never uk text in an en game.
        // Its land's strings too (M5-15): the world's start retries a failed one.
        const [lang, land] = await Promise.allSettled([loadLang(r.state.settings.lang), loadLand(r.state.village.id)]);
        if (lang.status === 'rejected')
          console.error('language %s failed to load for the import; showing uk', r.state.settings.lang, lang.reason);
        if (land.status === 'rejected') console.error('land strings failed to load for the import', land.reason);
        return replaceAndWrite(resume(r.state, now()).state);
      }),
    resetGame: () =>
      once(async () => {
        if (!saver.enabled) return { ok: false, reason: 'saveOff' };
        if (!(await saver.erase())) return { ok: false, reason: 'storage' };
        const settings = store.getState().settings;
        const at = now();
        return replaceAndWrite({ ...createInitialState({ seed: quietSeed(newSeed, at), now: at }), settings });
      }),
  };
}
