// `pnpm balance [--check] [--days N] [--seeds 1,2,3 | 1…12]` (SPEC §12.3; plan M1-14, M5-10). Runs the greedy bot on the
// real core for each seed through lands 1–2 (the move on the first session with the Bloom; `--land1` plays land 1 only), writes reports/balance/<date>/{report.md,metrics.csv} and reports/balance/latest.md, prints the corridor
// verdict. `--check` exits 1 when the median of a gated metric over the seeds (default 1…12; `gateRows`) is outside src/content/pacing.ts, or when 60 days of play take more
// than SIM_BUDGET_MS of this thread's CPU (the simulator must stay fast enough to tune with; measured here, alone,
// because a parallel `pnpm test` on a throttled laptop inflates it — M2-22 review).
// Measurement levers (M5-10): `--legacy none|best|glory,glory,chest` (the tree), `--no-steward` («Господар» off),
// `--no-waited` (skip the «якби чекав день» runs).
// Start date (M6-11): `--start-date YYYY-MM-DD` (default 2026-03-02, no holiday); `--check` without it holds free's
// corridor at a Koliada start too. `--no-meta`: the bot leaves the stork, the visitors, the news and the achievements.
// Profiles (M8-09, M8-15, SPEC §2.3): `--profile free,ads,payer` (default all) — all spend their pysanky on the sinks (Q6), ads
// also watches every placement as far as two sessions a day allow, payer adds the starter set and basket M monthly; `--check` gates free's corridor, ads ≤ free / 1.5 and payer ≤ free / 1.75 per land, and 60 days of
// CPU per profile. Levers: `--no-daily` (no calendar/daily/weekly claims), `--no-sinks` (the bot keeps its pysanky).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  evaluate,
  evaluateAds,
  evaluatePayer,
  gateRows,
  renderAds,
  renderCsv,
  renderMeta,
  renderMonetization,
  renderPayer,
  renderPysanky,
  renderReport,
  type Check,
  type GateRow,
} from './lib/balance/report.ts';
import { PROFILES, type Profile } from './lib/balance/monetization-policy.ts';
import { simulateAll } from './lib/balance/pool.ts';
import { parseSeeds } from './lib/balance/seeds.ts';
import {
  DEFAULT_EPOCH,
  KOLIADA_EPOCH,
  parseStartDate,
  simulate,
  type SimOptions,
  type SimResult,
} from './lib/balance/sim.ts';
import { PACING } from '../src/content/pacing.ts';
import { LEGACY_NODE_IDS, type LegacyNodeId } from '../src/content/legacy-tree.ts';

/** Land 1 (≈ 5 days) and land 2 (≈ 7 days) with room to spare. */
const DEFAULT_DAYS = 18;
/** «Якби чекав день»: the move this many sessions after the Bloom (one day). */
const WAIT_SESSIONS = 2;
const DEFAULT_SEEDS = '1…12';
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
  'usage: pnpm balance [--check] [--days N] [--seeds 1,2,3|1…12] [--profile free,ads,payer] [--land1] [--legacy none|best|<ids>] [--no-steward] [--no-waited] [--no-daily] [--no-sinks] [--start-date YYYY-MM-DD] [--no-meta]';
const resettle = !process.argv.includes('--land1');
const isNode = (x: string): x is LegacyNodeId => (LEGACY_NODE_IDS as readonly string[]).includes(x);
const legacyArg = arg('--legacy') ?? 'best';
const legacyIds = legacyArg.split(',');
const legacy = legacyArg === 'best' || legacyArg === 'none' ? legacyArg : legacyIds.filter(isNode);
let epoch = DEFAULT_EPOCH;
const startArg = arg('--start-date');
let seeds: number[] = [];
try {
  seeds = parseSeeds(arg('--seeds') ?? DEFAULT_SEEDS);
  if (startArg !== undefined) epoch = parseStartDate(startArg);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  console.error(USAGE);
  process.exit(2);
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
const meta = !process.argv.includes('--no-meta');
const base: Omit<SimOptions, 'seed'> = { days, epoch, resettle, legacy, autoBuy, daily, sinks, meta };

// Every run of the report, played together on a few threads (pool.ts); `take` hands them out in the order asked.
const wantFree = profiles.includes('free');
const wantWaited = resettle && wantFree && !process.argv.includes('--no-waited');
const wantKoliada = check && startArg === undefined && wantFree;
const each = (o: Partial<SimOptions>): SimOptions[] => seeds.map((seed) => ({ ...base, seed, profile: 'free', ...o }));
const results = await simulateAll([
  ...profiles.flatMap((profile) => each({ profile })),
  ...(wantWaited ? each({ resettleDelaySessions: WAIT_SESSIONS }) : []),
  ...(wantKoliada ? each({ epoch: KOLIADA_EPOCH }) : []),
]);
const take = (): SimResult[] => results.splice(0, seeds.length);
const byProfile = new Map<Profile, SimResult[]>(profiles.map((p) => [p, take()]));
const free = byProfile.get('free') ?? [];
const ads = byProfile.get('ads') ?? [];
const payer = byProfile.get('payer') ?? [];
const waited = new Map<number, SimResult>(wantWaited ? take().map((r) => [r.seed, r]) : []);
// `--check` holds free's corridor at a Koliada start too (M6-11): the holiday's ×2 and winter's «Колядки» must not
// take the run out of it. A run with its own `--start-date` checks that date alone.
const koliada = wantKoliada ? take() : [];
/** Every run moved on: land 2's rows exist only for a run that did, so a refused move would leave them out unseen. */
const moves = (results: readonly SimResult[]): Check[] =>
  results.map((r) => ({
    seed: r.seed,
    id: 'moved to land 2',
    target: 'yes',
    actual: r.lands.length > 1 ? 'yes' : 'no',
    ok: r.lands.length > 1,
    gate: resettle,
  }));
const freeChecks = [...evaluate(free), ...moves(free)];
const adsSpeedup = free.length > 0 ? evaluateAds(free, ads) : [];
const adsChecks = evaluate(ads);
const payerSpeedup = free.length > 0 ? evaluatePayer(free, payer) : [];
const payerChecks = evaluate(payer);
const koliadaChecks = [
  ...evaluate(koliada, { ...PACING, pysankyPerDay: PACING.pysankyPerDayKoliada }),
  ...moves(koliada),
];
const named = (name: string, checks: readonly Check[]): GateRow[] =>
  gateRows(checks).map((c) => ({ ...c, id: `[${name}] ${c.id}` }));
const rows = [
  ...gateRows(freeChecks),
  ...named('koliada', koliadaChecks),
  ...named('ads', adsSpeedup),
  ...named('payer', payerSpeedup),
];
const report =
  (free.length > 0 ? renderReport(free, freeChecks, undefined, waited) : '') +
  (ads.length > 0 ? renderAds(ads, adsSpeedup, adsChecks) : '') +
  (payer.length > 0 ? renderPayer(payer, payerSpeedup, payerChecks) : '') +
  renderMonetization(byProfile) +
  renderPysanky(byProfile) +
  renderMeta(koliada.length > 0 ? new Map([...byProfile, ['free, Koliada start', koliada]]) : byProfile) +
  (koliada.length > 0 ? `\n## Koliada start (free)\n\n${renderReport(koliada, koliadaChecks)}` : '');

const dir = join('reports', 'balance', new Date().toISOString().slice(0, 10));
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'report.md'), report);
writeFileSync(join(dir, 'metrics.csv'), renderCsv(free.length > 0 ? free : ads.length > 0 ? ads : payer));
writeFileSync(join('reports', 'balance', 'latest.md'), report);

const failed = rows.filter((c) => !c.ok);
for (const c of failed) console.log(`✗ ${c.id}: ${c.actual} (target ${c.target})`);
console.log(
  `${failed.length === 0 ? '✓ balance in corridor' : `✗ ${String(failed.length)} row(s) out of corridor`} — ${join(dir, 'report.md')}`,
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
      epoch,
      daily,
      sinks,
      meta,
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
