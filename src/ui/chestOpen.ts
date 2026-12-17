// The raid chest's lid opens (M7-10 review): the moment `chest_open` sounds. The chest window (lazy `RaidChest` chunk)
// dispatches this event on `document` when its lid opens — after the shake, at once under «менше руху», or on a tap that
// shows everything — so a window shown later (another window first, a story beat) sounds when it is seen. The audio
// chunk listens with a copy of the name (`audio/config.ts` `CHEST_OPEN_EVENT`, a test keeps them equal). No state.
export const CHEST_OPEN = 'ck:chest-open';

export function chestOpened(): void {
  document.dispatchEvent(new Event(CHEST_OPEN));
}
