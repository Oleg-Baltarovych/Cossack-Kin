// What the music follows (M7-08): the land whose world is on screen and the phase of the day — ONE adapter over the
// temporary DOM sources (start budget, M7-06/07): the land the world keeps on its host, `#world[data-world-land]`
// (`render/landClaim.ts`; a land on view counts — SPEC §7.1 Q7), and the phase the DOM UI keeps on `<html data-phase>`
// (`ui/components/DocumentPhase.tsx`: the game clock in its zone, `?time=` pinned, frozen under `?freeze`). Read,
// never written; an observer keeps the latest values, so a read per scheduler tick costs nothing. M7-09 replaces this
// module with `WorldApp.soundScene()` (`land`, `minutes`) — nothing else reads the DOM for the music.

export interface MusicScene {
  /** The land on screen; undefined before a world is up or between two worlds. */
  readonly land: string | undefined;
  /** 'day' | 'dusk' | 'night' as the UI writes it; undefined before it does. */
  readonly phase: string | undefined;
}

/** An element whose `data-*` the music reads. */
type Watched = Pick<HTMLElement, 'dataset'> & Node;

/**
 * Follows `host` (the world's, `#world`; looked up through `find` until it exists, then kept — App renders it once and
 * never replaces it; M7-09 deletes this module) and `root` (`<html>`). Returns the read and the stop of its observer
 * (`stop` serves the tests: the live page keeps the observer for its whole life).
 */
export function domScene(
  find: () => Watched | null,
  root: Watched = document.documentElement,
): { readonly read: () => MusicScene; readonly stop: () => void } {
  let host: Watched | null = null;
  let scene: MusicScene = { land: undefined, phase: undefined };
  const take = (): void => {
    scene = { land: host?.dataset['worldLand'], phase: root.dataset['phase'] };
  };
  const watch = new MutationObserver(take);
  watch.observe(root, { attributes: true, attributeFilter: ['data-phase'] });
  const attach = (): void => {
    if (host) return;
    host = find();
    if (!host) return;
    watch.observe(host, { attributes: true, attributeFilter: ['data-world-land'] });
    take();
  };
  attach();
  take();
  return {
    read: () => {
      attach();
      return scene;
    },
    stop: () => {
      watch.disconnect();
    },
  };
}
