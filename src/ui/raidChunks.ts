// The raid UI's chunks (M5-02, the start budget): the «Походи» block (only on «Січ») and the raid chest (only after a
// claim) are never on the first frame; nor is the «Сіті» block of land 2 (M5-17: not preloaded — the half sheet opens
// on «Хутір», so its slot mounts, and fetches it, as a land-2 session starts). GameUi preloads both raid chunks once
// the world is ready, so a slot mounted later renders at
// once (`LazySlot`: no loading line). Their CSS modules stay in the start sheet (Panel and App import them): the skin
// sheet must keep loading after them (`tapNumber`, `plinth` lose to a module rule that comes later).
import type { RaidChestProps } from './components/RaidChest.tsx';
import type { NotifyCardProps } from './components/NotifyCard.tsx';
import type { NetsBlockProps } from './components/Nets.tsx';
import type { RaidsBlockProps } from './components/Raids.tsx';
import { retryable } from './components/LazySlot.tsx';

export const RAIDS_BLOCK = retryable<RaidsBlockProps>(() =>
  import('./components/Raids.tsx').then((m) => ({ default: m.RaidsBlock })),
);

const chest = () => import('./components/RaidChest.tsx');
export const RAID_CHEST = retryable<RaidChestProps>(() => chest().then((m) => ({ default: m.RaidChest })));
/** «Сповіщати?» after the first returned raid (M6-12): in the chest's chunk, so already here by then. */
export const NOTIFY_CARD = retryable<NotifyCardProps>(() => chest().then((m) => ({ default: m.NotifyCard })));

/** The «Сіті» block over the farm list of land 2 (M5-17): its card is a quest's and the start beat's target. */
export const NETS_BLOCK = retryable<NetsBlockProps>(() =>
  import('./components/Nets.tsx').then((m) => ({ default: m.NetsBlock })),
);

/** Both raid chunks; a failure is left to the slot that needs it (its notice and retry). */
export function preloadRaidUi(): Promise<void> {
  return Promise.all([RAIDS_BLOCK, RAID_CHEST, NOTIFY_CARD].map((x) => x.preload())).then(() => undefined);
}
