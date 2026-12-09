// The raid UI's chunks (M5-02, the start budget): the «Походи» block (only on «Січ») and the raid chest (only after a
// claim) are never on the first frame; nor is the «Сіті» block of land 2 (M5-17; the half sheet opens on «Хутір», so a
// land-2 session may show it at once — the slot then waits the chunk for a moment, as «Культура» does); it is preloaded
// only in a land of the nets. GameUi preloads both once the world is ready, so a slot mounted later renders at
// once (`LazySlot`: no loading line). Their CSS modules stay in the start sheet (Panel and App import them): the skin
// sheet must keep loading after them (`tapNumber`, `plinth` lose to a module rule that comes later).
import type { RaidChestProps } from './components/RaidChest.tsx';
import type { NetsBlockProps } from './components/Nets.tsx';
import type { RaidsBlockProps } from './components/Raids.tsx';
import { retryable } from './components/LazySlot.tsx';

export const RAIDS_BLOCK = retryable<RaidsBlockProps>(() =>
  import('./components/Raids.tsx').then((m) => ({ default: m.RaidsBlock })),
);

export const RAID_CHEST = retryable<RaidChestProps>(() =>
  import('./components/RaidChest.tsx').then((m) => ({ default: m.RaidChest })),
);

/** The «Сіті» block over the farm list of land 2 (M5-17): its card is a quest's and the start beat's target. */
export const NETS_BLOCK = retryable<NetsBlockProps>(() =>
  import('./components/Nets.tsx').then((m) => ({ default: m.NetsBlock })),
);

/** Both raid chunks; a failure is left to the slot that needs it (its notice and retry). */
export function preloadRaidUi(): Promise<void> {
  return Promise.all([RAIDS_BLOCK.preload(), RAID_CHEST.preload()]).then(() => undefined);
}

/** The «Сіті» block's chunk (only in a land of the nets); a failure is left to its slot. */
export function preloadNetsUi(): Promise<void> {
  return NETS_BLOCK.preload();
}
