// The public web demo (GitHub Pages, SPEC §15): the production game under `play/` inside the page of `demo/`.
// `node tools/build-demo.ts` → dist-demo/; `--check` then opens it in Chromium at its real sub-path.
import { cpSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';
import { build } from 'vite';

/** The repository's path on GitHub Pages. */
const SITE = '/Cossack-Kin/';
const OUT = 'dist-demo';
const READY_MS = 60_000;

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
};

async function buildDemo(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  // An absolute base: the UI frames' `url()`s live in CSS variables, which a relative base resolves against the sheet.
  await build({ mode: 'demo', base: `${SITE}play/`, logLevel: 'warn', build: { outDir: join(OUT, 'play') } });
  cpSync('demo', OUT, { recursive: true });
  // The font's licence travels with the font (OFL 1.1 §2).
  cpSync('src/ui/fonts/OFL.txt', join(OUT, 'OFL.txt'));
  cpSync('THIRD_PARTY.md', join(OUT, 'THIRD_PARTY.md'));
  cpSync('LICENSE', join(OUT, 'LICENSE'));
}

/** Serves dist-demo at SITE and opens it: the game must reach its first frame with no failed request and no error. */
async function checkDemo(): Promise<string[]> {
  const root = resolve(OUT);
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const rel = path.slice(SITE.length);
    const file = resolve(root, rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel);
    try {
      if (!path.startsWith(SITE) || !file.startsWith(root + sep)) throw new Error('outside the site');
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('build-demo: no port');
  const browser = await chromium.launch();
  const problems: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('response', (r) => {
      if (r.status() >= 400) problems.push(`${String(r.status())} ${r.url()}`);
    });
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(m.text());
    });
    await page.goto(`http://127.0.0.1:${String(address.port)}${SITE}`);
    await page.frameLocator('iframe').locator('body[data-ready="1"]').waitFor({ timeout: READY_MS });
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
  } finally {
    await browser.close();
    server.close();
  }
  return problems;
}

await buildDemo();
if (process.argv.includes('--check')) {
  const problems = await checkDemo();
  if (problems.length > 0) {
    for (const p of problems) console.error(`build-demo: ${p}`);
    process.exit(1);
  }
  console.log('build-demo: the game starts at its sub-path, no failed requests');
}
