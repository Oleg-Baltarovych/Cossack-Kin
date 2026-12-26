// One thread of `simulateAll` (pool.ts): plays the runs it is sent, one at a time.
import { parentPort } from 'node:worker_threads';
import { simulate, type SimOptions } from './sim.ts';

parentPort?.on('message', (o: SimOptions) => {
  parentPort?.postMessage(simulate(o));
});
