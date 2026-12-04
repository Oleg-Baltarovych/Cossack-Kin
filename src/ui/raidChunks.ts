// The raid UI's chunks (M5-02, the start budget): the «Походи» block (only on «Січ») and the raid chest (only after a
// claim) are never on the first frame. GameUi preloads both once the world is ready, so a slot mounted later renders at
// once (`LazySlot`: no loading line). Their CSS modules stay in the start sheet (Panel and App import them): the skin
// sheet must keep loading after them (`tapNumber`, `plinth` lose to a module rule that comes later).
import type { RaidChestProps } from './components/RaidChest.tsx';
import type { RaidsBlockProps } from './components/Raids.tsx';
import { retryable } from './components/LazySlot.tsx';

export const RAIDS_BLOCK = retryable<RaidsBlockProps>(() =>
  import('./components/Raids.tsx').then((m) => ({ default: m.RaidsBlock })),
);

export const RAID_CHEST = retryable<RaidChestProps>(() =>
  import('./components/RaidChest.tsx').then((m) => ({ default: m.RaidChest })),
);

/** Both chunks; a failure is left to the slot that needs it (its notice and retry). */
export function preloadRaidUi(): Promise<void> {
  return Promise.all([RAIDS_BLOCK.preload(), RAID_CHEST.preload()]).then(() => undefined);
}
