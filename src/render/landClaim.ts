// The land of the world on screen, kept on the world's host as `data-world-land` (M7-07): the audio chunk reads it for the
// land's theme (`audio/scene.ts` `domScene`; M7-08 switches themes on its changes) — a temporary source until M7-09's
// `WorldApp.soundScene()` replaces it.
// Two worlds overlap during a land change (the new one starts before the old one is gone), so a world's release clears
// the land only while its claim is still the last one on that host.

interface Host {
  readonly dataset: Record<string, string | undefined>;
}

/** The last claim on each host. */
const owners = new WeakMap<Host, object>();

/** Writes `land` on `host`; the returned release clears it unless a later claim took the host since. */
export function claimLand(host: Host, land: string): () => void {
  const token = {};
  host.dataset['worldLand'] = land;
  owners.set(host, token);
  return () => {
    if (owners.get(host) !== token) return;
    delete host.dataset['worldLand'];
    owners.delete(host);
  };
}
