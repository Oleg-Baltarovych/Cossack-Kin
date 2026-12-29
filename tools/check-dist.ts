// Production bundle guard (plan M0-05/06/08/12, security.md): debug params, the overlay, window.__CK__,
// eval/Function, source maps and dev/test-only atlases must not reach `dist/`; dist/index.html must carry the
// strict CSP; the start chunks (entry + modulepreloads) stay within 491 000 B (M2-04: the Pixi world is a lazy chunk;
// M4.5 AC 7 ceiling) and are one entry chunk + one stylesheet (M5-02 `checkStartShape`); the save chunks exist once each
// and the gate stays within its own ceiling (ADR 023 `checkSaveChunks`), and nothing a fresh boot fetches imports them
// (`checkBootGraph`); no Capacitor or AdMob code in the start
// chunks (ADR 021 `nativeInStart`); no Web Audio in them and one `audio` chunk within its ceiling (ADR 025
// `audioInStart`, `checkAudioChunk`, song chunks `checkSongChunks`).
// Every .js/.css/.html file under dist/ is scanned, lazy chunks included. Run after `pnpm build`: `pnpm check:dist`.
// Positive control: a `vite build --mode test` bundle must FAIL this check.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import {
  audioInStart,
  checkAudioChunk,
  checkSongChunks,
  checkAtlasIndex,
  checkBootGraph,
  checkEntryChunks,
  checkIndexHtml,
  checkSaveChunks,
  checkStartShape,
  findLeaks,
  isForbiddenFile,
  releaseLeaks,
  entryScripts,
  withoutBase,
  nativeInStart,
  PROD_START_CEILING_BYTES,
} from './lib/dist-leaks.ts';

// `--release`: also refuse what only a store release must not carry (the test-ads opt-in, `releaseLeaks`).
const args = process.argv.slice(2);
const RELEASE = args.includes('--release');
// `--base=/path/`: the build's Vite `base` (the web demo lives in a sub-path, tools/build-demo.ts).
const BASE = args.find((a) => a.startsWith('--base='))?.slice('--base='.length) ?? '/';
const DIST = args.find((a) => !a.startsWith('--')) ?? 'dist';
const SCANNED = new Set(['.js', '.mjs', '.css', '.html']);

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

// The start scripts (index.html's entry chunks) get the start-only leak patterns too.
const indexHtml = join(DIST, 'index.html');
const startScripts = new Set(
  existsSync(indexHtml)
    ? entryScripts(withoutBase(readFileSync(indexHtml, 'utf8'), BASE)).map((p) => join(DIST, p))
    : [],
);

let problems = 0;
const assets: string[] = [];
let scanned = 0;
let scripts = 0;
const report = (file: string, problem: string): void => {
  problems += 1;
  console.error(`${relative('.', file)}: ${problem}`);
};

for (const file of files(DIST)) {
  const forbidden = isForbiddenFile(file);
  if (forbidden) {
    report(file, `${forbidden} in dist/`);
    continue;
  }
  if (!SCANNED.has(extname(file))) continue;
  assets.push(relative(DIST, file).split(sep).join('/'));
  scanned += 1;
  if (extname(file) === '.js' || extname(file) === '.mjs') scripts += 1;
  const text = readFileSync(file, 'utf8');
  for (const leak of findLeaks(text, { start: startScripts.has(file) })) {
    report(file, `${String(leak.index)} ${leak.what}: …${leak.context}…`);
  }
  if (RELEASE) for (const problem of releaseLeaks(text)) report(file, `${problem} (release build)`);
}

if (scanned === 0) {
  console.error(`check-dist: no files in ${DIST}/ — run \`pnpm build\` first`);
  process.exit(1);
}

const sizeInDist = (path: string): number | undefined => {
  const file = join(DIST, path);
  return existsSync(file) ? statSync(file).size : undefined;
};
for (const problem of checkSaveChunks(assets, sizeInDist)) report(join(DIST, 'assets'), problem);
for (const problem of checkAudioChunk(assets, sizeInDist)) report(join(DIST, 'assets'), problem);
for (const problem of checkSongChunks(assets, sizeInDist)) report(join(DIST, 'assets'), problem);

const required: readonly (readonly [string, (text: string) => string[]])[] = [
  [
    'index.html',
    (page) => {
      const html = withoutBase(page, BASE);
      return [
        ...checkIndexHtml(html),
        ...checkEntryChunks(html, sizeInDist, PROD_START_CEILING_BYTES),
        ...checkStartShape(html, { debug: false }),
        ...checkBootGraph(html, assets, (p) =>
          sizeInDist(p) === undefined ? undefined : readFileSync(join(DIST, p), 'utf8'),
        ),
        ...entryScripts(html).flatMap((p) =>
          sizeInDist(p) === undefined
            ? []
            : [
                ...nativeInStart(readFileSync(join(DIST, p), 'utf8')),
                ...audioInStart(readFileSync(join(DIST, p), 'utf8')),
              ],
        ),
      ];
    },
  ],
  [join('atlases', 'index.json'), checkAtlasIndex],
];
for (const [path, check] of required) {
  const file = join(DIST, path);
  if (!existsSync(file)) report(file, 'missing');
  else for (const problem of check(readFileSync(file, 'utf8'))) report(file, problem);
}

if (problems > 0) {
  console.error(`check-dist: ${String(problems)} problem(s) in ${DIST}/`);
  process.exit(1);
}
console.log(`check-dist: ${String(scanned)} file(s) clean (${String(scripts)} JS chunks), start chunks within budget`);
