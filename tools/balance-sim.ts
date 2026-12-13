// `pnpm balance [--check] [--days N] [--seeds 1,2,3 | 1…12]` (SPEC §12.3; plan M1-14, M5-10). Runs the greedy bot on the
// real core for each seed through lands 1–2 (the move on the first session with the Bloom; `--land1` plays land 1 only), writes reports/balance/<date>/{report.md,metrics.csv} and reports/balance/latest.md, prints the corridor
// verdict. `--check` exits 1 when a gated metric is outside src/content/pacing.ts, or when 60 days of play take more
// than SIM_BUDGET_MS of this thread's CPU (the simulator must stay fast enough to tune with; measured here, alone,
// because a parallel `pnpm test` on a throttled laptop inflates it — M2-22 review).
// Measurement levers (M5-10): `--legacy none|best|glory,glory,chest` (the tree), `--no-steward` («Господар» off),
// `--no-waited` (skip the «якби чекав день» runs).
// Profiles (M8-09, SPEC §2.3): `--profile free,ads` (default both) — free spends its pysanky on the sinks (Q6), ads
// watches every placement at its limit; `--check` gates free's corridor and ads ≤ free / 1.5 per land, and 60 days of
// CPU per profile. Levers: `--no-daily` (no calendar/daily/weekly claims), `--no-sinks` (free keeps its pysanky).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, evaluateAds, renderAds, renderCsv, renderMonetization, renderReport } from './lib/balance/report.ts';
import { PROFILES, type Profile } from './lib/balance/monetization-policy.ts';
import { parseSeeds } from './lib/balance/seeds.ts';
import { simulate, type SimOptions, type SimResult } from './lib/balance/sim.ts';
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
  'usage: pnpm balance [--check] [--days N] [--seeds 1,2,3|1…12] [--profile free,ads] [--land1] [--legacy none|best|<ids>] [--no-steward] [--no-waited] [--no-daily] [--no-sinks]';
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
const isProfile = (x: string): x is Profile => (PROFILES as readonly string[]).includes(x);
const profileIds = (arg('--profile') ?? PROFILES.join(',')).split(',');
const profiles = profileIds.filter(isProfile);
if (
  profiles.length !== profileIds.length ||
  !Number.isInteger(days) ||
  days < 1 ||
  seeds.length === 0 ||
  (Array.isArray(legacy) && legacy.length !== legacyIds.length)
) {
  console.error(USAGE);
  process.exit(2);
}
const autoBuy = !process.argv.includes('--no-steward');
const daily = !process.argv.includes('--no-daily');
const sinks = !process.argv.includes('--no-sinks');
const base: Omit<SimOptions, 'seed'> = { days, resettle, legacy, autoBuy, daily, sinks };

// The sinks are the free profile's (SPEC §2.3: ads = every placement; the payer's sinks are M8-15).
const run = (profile: Profile): SimResult[] =>
  seeds.map((seed) => simulate({ ...base, seed, profile, sinks: sinks && profile === 'free' }));
const byProfile = new Map<Profile, SimResult[]>(profiles.map((p) => [p, run(p)]));
const free = byProfile.get('free') ?? [];
const ads = byProfile.get('ads') ?? [];
const waited = new Map<number, SimResult>();
if (resettle && free.length > 0 && !process.argv.includes('--no-waited'))
  for (const seed of seeds)
    waited.set(seed, simulate({ ...base, seed, profile: 'free', resettleDelaySessions: WAIT_SESSIONS }));
const freeChecks = evaluate(free);
const adsSpeedup = free.length > 0 ? evaluateAds(free, ads) : [];
const adsChecks = evaluate(ads);
const checks = [...freeChecks, ...adsSpeedup.map((c) => ({ ...c, id: `[ads] ${c.id}` }))];
const report =
  (free.length > 0 ? renderReport(free, freeChecks, undefined, waited) : '') +
  (ads.length > 0 ? renderAds(ads, adsSpeedup, adsChecks) : '') +
  renderMonetization(byProfile);

const dir = join('reports', 'balance', new Date().toISOString().slice(0, 10));
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'report.md'), report);
writeFileSync(join(dir, 'metrics.csv'), renderCsv(free.length > 0 ? free : ads));
writeFileSync(join('reports', 'balance', 'latest.md'), report);

const failed = checks.filter((c) => c.gate && !c.ok);
for (const c of failed) console.log(`✗ seed ${String(c.seed)} ${c.id}: ${c.actual} (target ${c.target})`);
console.log(
  `${failed.length === 0 ? '✓ balance in corridor' : `✗ ${String(failed.length)} check(s) out of corridor`} — ${join(dir, 'report.md')}`,
);
let slow = false;
if (check)
  for (const profile of profiles) {
    const t = process.threadCpuUsage();
    simulate({
      seed: SIM_BUDGET_SEED,
      days: SIM_BUDGET_DAYS,
      resettle: true,
      profile,
      daily,
      sinks: sinks && profile === 'free',
    });
    const { user, system } = process.threadCpuUsage(t);
    const ms = Math.round((user + system) / US_PER_MS);
    const over = ms > SIM_BUDGET_MS;
    slow ||= over;
    console.log(
      `${over ? '✗' : '✓'} ${profile}: ${String(SIM_BUDGET_DAYS)} days simulate in ${String(ms)} ms CPU (budget ${String(SIM_BUDGET_MS)} ms)`,
    );
  }
if (check && (failed.length > 0 || slow)) process.exit(1);
