// A land's strings (ADR 019, M5-15): its buildings' rows, beats, chain, raid regions and relics live in the lazy area
// `land.<id>` (i18n/areas). The boot and the world's start wait for the game's land's table (no first frame and no
// `data-ready` with raw keys); a save import waits for the imported land's, a resettle for the next land's (the «Край»
// tab fetches it at the Bloom, so the move is instant). A land without a table (Хортиця: start strings) resolves at once.
import type { VillageId } from '../content/lands.ts';
import { stringsArrived } from './index.ts';

const LOADERS: Partial<Record<VillageId, () => Promise<unknown>>> = {
  'velykyi-luh': () => import('./areas/land.velykyi-luh.ts'),
};
const loads = new Map<VillageId, Promise<void>>();

/** Fetches `id`'s table once (callers share one request); a failed fetch rejects, and a later call tries again. */
export function loadLandStrings(id: VillageId): Promise<void> {
  const load = LOADERS[id];
  if (!load) return Promise.resolve();
  let pending = loads.get(id);
  if (!pending) {
    pending = load().then(stringsArrived, (error: unknown) => {
      loads.delete(id);
      throw error;
    });
    loads.set(id, pending);
  }
  return pending;
}
