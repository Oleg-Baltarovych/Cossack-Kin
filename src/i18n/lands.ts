// A land's strings (ADR 019, M5-15): its buildings' rows, beats, chain, raid regions and relics live in the lazy area
// `land.<id>` (i18n/areas). Every way into a land waits for its table, so no text is drawn with raw keys: the boot
// (ui/game.ts) before the first frame, the world's start before `data-ready` (App, with the world's retry), a save
// import for the imported land, a resettle for the next land (the «Край» tab fetches it from the Bloom on, so the move
// is instant). Nothing re-renders when a table arrives later — keep every new way into a land behind this promise.
// A land without a table (Хортиця: start strings) resolves at once. The browser keeps a loaded module (the table is
// added once); a failed fetch is tried again by the next call.
import type { VillageId } from '../content/lands.ts';

const LOADERS: Partial<Record<VillageId, () => Promise<unknown>>> = {
  'velykyi-luh': () => import('./areas/land.velykyi-luh.ts'),
};

export const loadLandStrings = async (id: VillageId): Promise<void> => {
  await LOADERS[id]?.();
};
