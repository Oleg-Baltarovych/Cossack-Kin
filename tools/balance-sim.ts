// `pnpm balance [--check] [--days N] [--seeds 1,2,3 | 1…12]` (SPEC §12.3; plan M1-14, M5-10). Runs the greedy bot on the
// real core for each seed through lands 1–2 (the move on the first session with the Bloom; `--land1` plays land 1 only), writes reports/balance/<date>/{report.md,metrics.csv} and reports/balance/latest.md, prints the corridor
// verdict. `--check` exits 1 when a gated metric is outside src/content/pacing.ts, or when 60 days of play take more
// than SIM_BUDGET_MS of this thread's CPU (the simulator must stay fast enough to tune with; measured here, alone,
// because a parallel `pnpm test` on a throttled laptop inflates it — M2-22 review).
// Measurement levers (M5-10): `--legacy none|best|glory,glory,chest` (the tree), `--no-steward` («Господар» off),
// `--no-waited` (skip the «якби чекав день» runs).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, renderCsv, renderReport } from './lib/balance/report.ts';
import { parseSeeds } from './lib/balance/seeds.ts';
import { simulate, type SimResult } from './lib/balance/sim.ts';
import { LEGACY_NODE_IDS, type LegacyNodeId } from '../src/content/legacy-tree.ts';

/** Land 1 (≈ 5 days) and land 2 (≈ 7 days) with room to spare. */
const DEFAULT_DAYS = 18;
/** «Якби чекав день»: the move this many sessions after the Bloom (one day). */
const WAIT_SESSIONS = 2;
const DEFAULT_SEEDS = [1, 2, 3];
/** The speed gate of `--check`: 60 days of one seed in at most this much thread CPU (ms). */
const SIM_BUDGET_MS = 10_000;
const SIM_BUDGET_DAYS = 60;
const SIM_BUDGET_SEED = 3;
const US_PER_MS = 1000;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const check = process.argv.includes('--check');
const days = Number(arg('--days') ?? DEFAULT_DAYS);
const USAGE =
  'usage: pnpm balance [--check] [--days N] [--seeds 1,2,3|1…12] [--land1] [--legacy none|best|<ids>] [--no-steward] [--no-waited]';
const resettle = !process.argv.includes('--land1');
const isNode = (x: string): x is LegacyNodeId => (LEGACY_NODE_IDS as readonly string[]).includes(x);
const legacyArg = arg('--legacy') ?? 'best';
const legacyIds = legacyArg.split(',');
const legacy = legacyArg === 'best' || legacyArg === 'none' ? legacyArg : legacyIds.filter(isNode);
let seeds: number[] = [];
try {
  seeds = parseSeeds(arg('--seeds') ?? DEFAULT_SEEDS.join(','));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
}
if (
  !Number.isInteger(days) ||
  days < 1 ||
  seeds.length === 0 ||
  (Array.isArray(legacy) && legacy.length !== legacyIds.length)
) {
  console.error(USAGE);
  process.exit(2);
}
const autoBuy = !process.argv.includes('--no-steward');

const results = seeds.map((seed) => simulate({ seed, days, resettle, legacy, autoBuy }));
const waited = new Map<number, SimResult>();
if (resettle && !process.argv.includes('--no-waited'))
  for (const seed of seeds)
    waited.set(seed, simulate({ seed, days, resettle, legacy, autoBuy, resettleDelaySessions: WAIT_SESSIONS }));
const checks = evaluate(results);
const report = renderReport(results, checks, undefined, waited);

const dir = join('reports', 'balance', new Date().toISOString().slice(0, 10));
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'report.md'), report);
writeFileSync(join(dir, 'metrics.csv'), renderCsv(results));
writeFileSync(join('reports', 'balance', 'latest.md'), report);

const failed = checks.filter((c) => c.gate && !c.ok);
for (const c of failed) console.log(`✗ seed ${String(c.seed)} ${c.id}: ${c.actual} (target ${c.target})`);
console.log(
  `${failed.length === 0 ? '✓ balance in corridor' : `✗ ${String(failed.length)} check(s) out of corridor`} — ${join(dir, 'report.md')}`,
);
let slow = false;
if (check) {
  const t = process.threadCpuUsage();
  simulate({ seed: SIM_BUDGET_SEED, days: SIM_BUDGET_DAYS, resettle: true });
  const { user, system } = process.threadCpuUsage(t);
  const ms = Math.round((user + system) / US_PER_MS);
  slow = ms > SIM_BUDGET_MS;
  console.log(
    `${slow ? '✗' : '✓'} ${String(SIM_BUDGET_DAYS)} days simulate in ${String(ms)} ms CPU (budget ${String(SIM_BUDGET_MS)} ms)`,
  );
}
if (check && (failed.length > 0 || slow)) process.exit(1);
