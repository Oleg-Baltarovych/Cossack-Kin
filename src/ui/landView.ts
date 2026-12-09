// The view of a land of the kin (plan M5-19, SPEC §3.6, Q8): «Подивитися» on a land's row asks the app to show that
// land's world instead of the current one — UI state in memory only (never saved, gone on a reload). The app keeps it
// (App.tsx); the «Край» chunk sends the request through `LandViewContext` with the button that asked (the focus goes
// back to it on «Повернутися»); the board ends the view once the land is no land of the kin (a move, an import).
import { createContext, type Dispatch } from 'react';
import type { VillageId } from '../content/lands.ts';

export interface ViewedLand {
  readonly land: VillageId;
  readonly opener: HTMLElement;
}

export const LandViewContext = createContext<Dispatch<ViewedLand | null> | undefined>(undefined);
