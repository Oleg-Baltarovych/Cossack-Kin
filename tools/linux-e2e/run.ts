// Runs Playwright on Linux in a Docker container (plan M4.5 UI-16): CI is `ubuntu-26.04`, and three UI-15 failures
// showed only there (font hinting on whole css px, fallback glyph fragments). Docker is an external prerequisite.
//   pnpm e2e:linux -- tests/e2e/specs/settings.spec.ts --project 390x844@3 --workers=1
// Everything after `--` goes to `playwright test`. The container keeps node_modules and the browser between runs; the
// working tree is copied in each time (no node_modules, no build output, no .git). Baselines are NEVER written back:
// Playwright may create missing ones inside the container only; CI `update_snapshots` stays their one source. What a
// failed run left (`test-results/`: actual / diff images, traces) is copied to `reports/linux-e2e/` (git-ignored).
//   An edited Dockerfile rebuilds the image · LINUX_E2E_REBUILD=1 forces it
//   LINUX_E2E_RESET=1 removes the container (fresh node_modules)
import { spawn, spawnSync, type ChildProcess, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const IMAGE = 'ck-linux-e2e';
const CONTAINER = 'ck-linux-e2e';
const WORKDIR = '/repo';
const STAMP = '/root/.ck-linux-e2e-lock';
const LABEL = 'ck.dockerfile';

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');
/** Left out of the copy: host-built dependencies and output, VCS data, other agents' worktrees. */
const EXCLUDE = [
  './node_modules',
  './.git',
  './.claude/worktrees',
  './dist',
  './dist-test',
  './test-results',
  './playwright-report',
  './reports',
  './public/atlases',
  './public/luts',
];

function docker(args: readonly string[], quiet = false): SpawnSyncReturns<string> {
  return spawnSync('docker', args, { encoding: 'utf8', stdio: quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'] });
}

function fail(message: string): never {
  console.error(`e2e:linux: ${message}`);
  process.exit(1);
}

function must(result: SpawnSyncReturns<string>, what: string): void {
  if (result.status !== 0) fail(`${what} failed${result.error ? `: ${result.error.message}` : ''}`);
}

const state = (): 'running' | 'stopped' | 'absent' => {
  const r = docker(['inspect', '-f', '{{.State.Running}}', CONTAINER], true);
  if (r.status !== 0) return 'absent';
  return r.stdout.trim() === 'true' ? 'running' : 'stopped';
};

function ensureContainer(): void {
  if (docker(['version', '--format', '{{.Server.Version}}'], true).status !== 0)
    fail('Docker is not running (it is an external prerequisite of this tool)');
  if (process.env['LINUX_E2E_RESET'] === '1' && state() !== 'absent') must(docker(['rm', '-f', CONTAINER]), 'rm');
  // The image carries the hash of the Dockerfile it was built from: an edited Dockerfile rebuilds it by itself.
  const context = join(ROOT, 'tools', 'linux-e2e');
  const recipe = sha256(readFileSync(join(context, 'Dockerfile')));
  const built = docker(['image', 'inspect', '-f', `{{index .Config.Labels "${LABEL}"}}`, IMAGE], true);
  const current = built.status === 0 && built.stdout.trim() === recipe;
  if (!current || process.env['LINUX_E2E_REBUILD'] === '1') {
    must(docker(['build', '--label', `${LABEL}=${recipe}`, '-t', IMAGE, context]), 'docker build');
    if (state() !== 'absent') must(docker(['rm', '-f', CONTAINER]), 'rm');
  }
  const s = state();
  if (s === 'absent')
    must(docker(['run', '-d', '--name', CONTAINER, '--ipc=host', IMAGE, 'sleep', 'infinity']), 'docker run');
  else if (s === 'stopped') must(docker(['start', CONTAINER]), 'docker start');
}

function exited(child: ChildProcess): Promise<number> {
  return new Promise((ok) => {
    child.on('close', (code) => {
      ok(code ?? 1);
    });
    child.on('error', () => {
      ok(1);
    });
  });
}

/** Replaces the container's /repo (node_modules kept) by this working tree, streamed through tar. */
async function copyTree(): Promise<void> {
  const clear = `mkdir -p ${WORKDIR} && find ${WORKDIR} -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +`;
  must(docker(['exec', CONTAINER, 'sh', '-c', clear]), 'clearing /repo');
  const pack = spawn('tar', ['-cf', '-', ...EXCLUDE.flatMap((e) => ['--exclude', e]), '.'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const unpack = spawn('docker', ['exec', '-i', CONTAINER, 'tar', '-xf', '-', '-C', WORKDIR], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  pack.stdout.pipe(unpack.stdin);
  const [packed, unpacked] = await Promise.all([exited(pack), exited(unpack)]);
  if (packed !== 0 || unpacked !== 0) fail('copying the working tree failed');
}

/** Installs dependencies and the Playwright browser when the lockfile changed since the last run. */
function ensureDeps(): void {
  const lock = sha256(readFileSync(join(ROOT, 'pnpm-lock.yaml')));
  const seen = docker(['exec', CONTAINER, 'cat', STAMP], true);
  if (seen.status === 0 && seen.stdout.trim() === lock) return;
  const steps = [
    ['pnpm', 'install', '--frozen-lockfile'],
    ['pnpm', 'exec', 'playwright', 'install', '--with-deps', 'chromium'],
  ];
  for (const step of steps) must(docker(['exec', '-w', WORKDIR, CONTAINER, ...step]), step.join(' '));
  must(docker(['exec', CONTAINER, 'sh', '-c', `echo ${lock} > ${STAMP}`]), 'writing the stamp');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--') args.shift();
  ensureContainer();
  await copyTree();
  ensureDeps();

  // CI=1: as CI (forbidOnly, a fresh preview server each run).
  const run = spawn(
    'docker',
    ['exec', '-w', WORKDIR, '-e', 'CI=1', CONTAINER, 'pnpm', 'exec', 'playwright', 'test', ...args],
    { stdio: 'inherit' },
  );
  const code = await exited(run);

  const out = join(ROOT, 'reports', 'linux-e2e');
  rmSync(out, { recursive: true, force: true });
  if (code !== 0) {
    mkdirSync(out, { recursive: true });
    if (docker(['cp', `${CONTAINER}:${WORKDIR}/test-results/.`, out], true).status === 0)
      console.error(`e2e:linux: failure artifacts (actual / diff images, traces) in ${out}`);
  }
  process.exit(code);
}

void main();
