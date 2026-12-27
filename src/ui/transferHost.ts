// What the «Ще» pages need from the running game (UI-12; `platform/transfer.ts` is in the settings' lazy chunk): the
// saver and the boot notice that says why saving is off (export, import, reset), Play (restore, «Крамниця») and the notifications. Given by App; a lone page
// in a unit test without it has no saver (import and reset show the «unavailable» reason).
import { createContext, useContext } from 'react';
import type { BootNotice, Saver } from '../platform/saves.ts';
import type { Purchases } from '../platform/store.ts';
import type { Notifier } from './notifier.ts';

export interface TransferHost {
  readonly saver: Saver;
  /** Why saving is off when `saver.enabled` is false: `newer` (a save from a newer game) or another (unreadable). */
  readonly notice: BootNotice;
  /** Play purchases (M8-11, lazy): «Відновити покупки» re-runs the start check; absent in a lone page's unit test. */
  readonly purchases?: () => Promise<Purchases>;
  /** There is a store here (native Play or a `?store=` mock); the web build has none (M8-12: no «Покупки» block). */
  readonly play?: boolean;
  /** Local notifications (M6-12), where the player can get them (`Game.notifies`); null or absent: no word of them. */
  readonly notify?: Promise<Pick<Notifier, 'service'>> | null;
}

export const TransferHostContext = createContext<TransferHost | null>(null);

export const useTransferHost = (): TransferHost | null => useContext(TransferHostContext);
