// Stale deploy (M2-04): after a new build the old entry may ask for lazy chunks that no longer exist. Vite reports a
// failed lazy load as `vite:preloadError` on window; the first one of a build in a tab session reloads the page (fresh
// index.html). sessionStorage keeps the build that reloaded: the same one never does again, so a chunk that is really
// broken — also one fetched after the world came up (M6-15) — ends in its own notice or retry, never in a reload loop;
// another build, a later deploy, may. Offline there is nothing to reload from (a browser's own error page, the game gone):
// no reload, and the build keeps its one.
const KEY = 'ck.chunkReload';

export interface ChunkReloadEnv {
  readonly target: EventTarget;
  /** The tab's sessionStorage; may throw when storage is blocked. */
  readonly storage: () => Storage;
  readonly reload: () => void;
  /** What tells one build from another: the start chunk's hashed address. */
  readonly build: string;
  readonly online: () => boolean;
}

const browser = (): ChunkReloadEnv => ({
  target: window,
  storage: () => window.sessionStorage,
  reload: () => {
    window.location.reload();
  },
  build: import.meta.url,
  online: () => navigator.onLine,
});

/** Listens for failed lazy loads; returns the uninstaller. */
export function installChunkReload(env: ChunkReloadEnv = browser()): () => void {
  const onError = (): void => {
    if (!env.online()) return;
    try {
      const storage = env.storage();
      if (storage.getItem(KEY) === env.build) return;
      storage.setItem(KEY, env.build);
    } catch {
      // Without storage the reload cannot be limited to one: no reload, the world notice offers a retry.
      return;
    }
    // The failed import still rejects (no preventDefault): the page reloads, and the notice covers a reload that
    // does not happen (e.g. blocked by the browser).
    env.reload();
  };
  env.target.addEventListener('vite:preloadError', onError);
  return () => {
    env.target.removeEventListener('vite:preloadError', onError);
  };
}
