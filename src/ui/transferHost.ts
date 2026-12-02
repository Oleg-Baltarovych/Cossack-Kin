// What the settings page needs from the running game to export, import and reset (UI-12; `platform/transfer.ts` is in
// the page's lazy chunk): the page's saver and the boot notice that says why saving is off. Given by App; a lone page
// in a unit test without it has no saver (import and reset show the «unavailable» reason).
import { createContext, useContext } from 'react';
import type { BootNotice, Saver } from '../platform/saves.ts';

export interface TransferHost {
  readonly saver: Saver;
  /** Why saving is off when `saver.enabled` is false: `newer` (a save from a newer game) or another (unreadable). */
  readonly notice: BootNotice;
}

export const TransferHostContext = createContext<TransferHost | null>(null);

export const useTransferHost = (): TransferHost | null => useContext(TransferHostContext);
