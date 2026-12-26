// Many runs on a few threads (M6-11: the gate plays 12 seeds). A run is a pure function of its options, so the threads
// change only the time it takes. A result crosses threads as a structured clone: plain data; the `Big`s of `final`
// lose their methods, so read only its counters.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { SimOptions, SimResult } from './sim.ts';

/** At most this many threads: a laptop stays usable, and CI has four cores. */
const MAX_THREADS = 4;

/** Plays every run; the results come in the order of `runs`. */
export async function simulateAll(runs: readonly SimOptions[]): Promise<SimResult[]> {
  const threads = Math.min(MAX_THREADS, Math.max(1, availableParallelism() - 1), runs.length);
  const out: SimResult[] = [];
  let next = 0;
  const play = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./sim-worker.ts', import.meta.url));
      let at = -1;
      const step = (): void => {
        at = next++;
        const o = runs[at];
        if (o) worker.postMessage(o);
        else
          void worker.terminate().then(() => {
            resolve();
          }, reject);
      };
      worker.on('message', (r: SimResult) => {
        out[at] = r;
        step();
      });
      worker.on('error', reject);
      step();
    });
  await Promise.all(Array.from({ length: threads }, play));
  return out;
}
