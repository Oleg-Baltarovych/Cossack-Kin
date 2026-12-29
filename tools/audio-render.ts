// `pnpm audio:render [--check] [--build] [--ci] [--song <id>] [--sfx] [--tag <name>]` (plan M7-05, AC 4–5): renders each theme (or the
// one `--song` names: `khortytsia`, `velykyi-luh`) by day and by night, and the theme switches (M7-08: each theme's
// day → night and night → day; without `--song` also land 1 → land 2 and back) — the live director's crossfade on a
// bar line, the variant's after the night hysteresis — through the real audio graph in Chromium's
// `OfflineAudioContext`, and measures them. Serves the `--mode test` build in `dist-test/` (`--build`
// makes it first; a build whose audio chunk is older than `src/audio/` is refused — it would render stale music) on its
// own port, opens it with `?audio=on`, gives a key press (the gesture that loads the `audio` chunk and its debug hook),
// and calls `__CK_AUDIO__.render` twice per theme: the full mix, and the stem of the sustained voices alone (no plucks,
// no bubon: nothing masked). Writes `reports/audio/<local date>/<song>-<variant>[-<tag>].wav` and
// `switch-<song>-<variant>-to-<song>-<variant>[-<tag>].wav` (16-bit, for the owner's ears; `--tag` keeps an earlier
// render the owner is listening to) and `report[-<tag>].md`: peak and RMS dBFS, DC, the worst click over the render
// (pluck onsets masked) and on the loop seam (a switch: around its bar line), the masked share, the stem's click, and
// for each switch the crossfade's bar line (where to listen).
// Ambience (M7-09): `ambience-<scene>[-<tag>].wav` (farm day, Sich night, land-2 flood, rain: the theme + the ambience)
// and `ambience-layer-<layer>[-<tag>].wav` (each layer alone), gated alike.
// SFX (M7-10): `sfx-<id>[-<tag>].wav` (each sound alone, no music) and `sfx-burst[-<tag>].wav` (the worst burst over the
// Khortytsia day theme: 10 taps in 100 ms, «Макс» with its tier fanfare, quick taps, knocks, a raid back and its chest),
// gated alike — their onsets unmasked.
// The meta's moments (M6-16): `moment-<name>[-<tag>].wav` — a stork, a magpie, thunder in the rain, an answered news and a
// claimed achievement, each with the music and the ambience it is heard in, at the levels the game gives it. In `--sfx` too.
// `--ci` (M7-12) renders only the subset the CI job runs (`CI_RENDERS`: one theme's loop, one switch, one ambience scene,
// the SFX burst — every gate once; ≈ a minute of render work, the full set is ≈ 7 min); the WAVs differ by ±1 LSB run to
// run, so the gate reads only the metrics.
// `--check` fails on peak > `LEVELS.maxPeakDbfs`, DC > `LEVELS.maxDc`, or a click above `CLICK.maxStep` (full render,
// seam, stem).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { CLICK, CUE_SFX, LEVELS, MIX, RENDER, SFX_IDS, SFX_VOICE, type SfxId } from '../src/audio/config.ts';
import type { AudioDebugHandle, RenderRequest, RenderResult } from '../src/audio/debugTypes.ts';
import type { Variant } from '../src/audio/song.ts';
import { knockMix, thunderMix } from '../src/audio/cues.ts';
import { loopSecOf } from '../src/audio/scheduler.ts';
import { SONGS, songOf, type SongId } from '../src/audio/songs/index.ts';
import { LAYERS, type AmbienceScene, type Layer } from '../src/audio/ambience.ts';
import { isNight } from '../src/audio/theme.ts';
import { KHORTYTSIA_WORLD } from '../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../src/content/villages/velykyi-luh.layout.ts';
import { WIND_STRENGTH } from '../src/render/atmosphere/config.ts';
import { SOUND_SKY } from '../src/render/onScreen.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'dist-test');
const PORT = 4318;
const BASE = `http://127.0.0.1:${String(PORT)}`;
/** As playwright.config.ts: the page needs WebGL to reach `data-ready`. */
const WEBGL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
/** What each render must cover: AC 5's 60 s, and one loop seam plus a tail after it. */
const MIN_SEC = 60;
const AFTER_SEAM_SEC = 8;

const render = (song: RenderRequest['song'], variant: RenderRequest['variant'], loopSec: number): RenderRequest => ({
  song,
  variant,
  sec: Math.ceil(Math.max(MIN_SEC, loopSec + AFTER_SEAM_SEC)),
});

const argv = process.argv.slice(2);
const args = new Set(argv);
const songAt = argv.indexOf('--song');
const only = songAt >= 0 ? songOf(argv[songAt + 1]) : undefined;
if (songAt >= 0 && only === undefined) throw new Error(`--song needs one of ${Object.keys(SONGS).join(', ')}`);
const ids: readonly SongId[] = only === undefined ? (Object.keys(SONGS) as SongId[]) : [only];

/** A switch render: the scene wants the new theme from this second; the render runs this long. */
const SWITCH_AT_SEC = 20;
const SWITCH_SEC = 50;
const sw = (from: SongId, fv: Variant, to: SongId, tv: Variant): RenderRequest => ({
  song: from,
  variant: fv,
  sec: SWITCH_SEC,
  to: { song: to, variant: tv, atSec: SWITCH_AT_SEC },
});

const RENDERS: RenderRequest[] = [];
for (const id of ids) {
  const song = await SONGS[id]();
  for (const v of ['day', 'night'] as const) RENDERS.push(render(id, v, loopSecOf(song, v)));
}
for (const id of ids) RENDERS.push(sw(id, 'day', id, 'night'), sw(id, 'night', id, 'day'));
if (only === undefined)
  RENDERS.push(sw('khortytsia', 'day', 'velykyi-luh', 'day'), sw('velykyi-luh', 'night', 'khortytsia', 'night'));

// The ambience (M7-09): four scenes as the camera sees them — the music of the land with every layer the scene mixes
// (and its stem: the noise chains alone) — and each of the seven layers alone, without music, in a scene where it sounds.
const WORLDS = { khortytsia: KHORTYTSIA_WORLD, 'velykyi-luh': LUH_WORLD } as const;
/** The camera's left edge per zone (the 390-px phone's view is 130 logical px wide). */
const CAM = { farm: 200, suburb: 900, sich: 1500 } as const;
const VIEW_W = 130;
interface AmbienceSpot {
  readonly land: SongId;
  readonly zone: keyof typeof CAM;
  readonly minutes: number;
  readonly weather?: 'clear' | 'rain';
  readonly water?: 'flood';
  readonly wind?: number;
}
const scene = (a: AmbienceSpot): AmbienceScene => ({
  camX: CAM[a.zone],
  viewW: VIEW_W,
  minutes: a.minutes,
  sky: SOUND_SKY,
  weather: a.weather ?? 'clear',
  wind: a.wind ?? WIND_STRENGTH.breeze,
  water: a.water,
  zones: WORLDS[a.land].zones,
  river: WORLDS[a.land].river,
});
const SPOTS = {
  'farm-day': { land: 'khortytsia', zone: 'farm', minutes: 13 * 60 },
  'farm-night': { land: 'khortytsia', zone: 'farm', minutes: 23 * 60 + 40 },
  'sich-night': { land: 'khortytsia', zone: 'sich', minutes: 23 * 60 + 40 },
  'luh-flood': { land: 'velykyi-luh', zone: 'farm', minutes: 13 * 60, water: 'flood' },
  rain: { land: 'khortytsia', zone: 'farm', minutes: 13 * 60, weather: 'rain', wind: WIND_STRENGTH.storm },
} as const satisfies Record<string, AmbienceSpot>;
type SpotId = keyof typeof SPOTS;
const MIXES: readonly SpotId[] = ['farm-day', 'sich-night', 'luh-flood', 'rain'];
/** Each layer alone, where it sounds. */
const LAYER_SPOT: Readonly<Record<Layer, SpotId>> = {
  water: 'luh-flood',
  reeds: 'rain',
  birds: 'farm-day',
  night: 'farm-night',
  rain: 'rain',
  hubbub: 'sich-night',
  fire: 'sich-night',
};
const AMBIENCE_SEC = 60;
const LAYER_SEC = 30;
const names = new Map<RenderRequest, string>();
for (const id of MIXES) {
  const spot: AmbienceSpot = SPOTS[id];
  if (!ids.includes(spot.land)) continue;
  const req: RenderRequest = {
    song: spot.land,
    variant: isNight(spot.minutes, SOUND_SKY) ? 'night' : 'day',
    sec: AMBIENCE_SEC,
    ambience: { scene: scene(spot) },
  };
  names.set(req, `ambience-${id}`);
  RENDERS.push(req);
}
for (const layer of LAYERS) {
  const spot: AmbienceSpot = SPOTS[LAYER_SPOT[layer]];
  if (!ids.includes(spot.land)) continue;
  const req: RenderRequest = {
    song: spot.land,
    variant: 'day',
    sec: LAYER_SEC,
    music: false,
    ambience: { scene: scene(spot), layer },
  };
  names.set(req, `ambience-layer-${layer}`);
  RENDERS.push(req);
}

// The SFX (M7-10): each alone (its length + a quiet second), after the master's start fade-in (`MIX.startFadeMs`), and
// the burst over the theme (land 1, by day). `--sfx` renders only these.
const SFX_PAD_SEC = 1;
const SFX_AT_SEC = MIX.startFadeMs / 1000 + 0.25;
for (const id of SFX_IDS) {
  const ms = SFX_VOICE.layers[id].reduce((m, l) => Math.max(m, l.at + l.ms + ('releaseMs' in l ? l.releaseMs : 0)), 0);
  const req: RenderRequest = {
    song: 'khortytsia',
    variant: 'day',
    sec: Math.ceil(SFX_AT_SEC + ms / 1000 + SFX_PAD_SEC),
    music: false,
    sfx: [{ id, at: SFX_AT_SEC }],
  };
  names.set(req, `sfx-${id}`);
  RENDERS.push(req);
}
if (ids.includes('khortytsia')) {
  const at = 8;
  const burst: { id: (typeof SFX_IDS)[number]; at: number; pan?: number }[] = [
    ...Array.from({ length: 10 }, (_, k) => ({ id: 'tap_coin' as const, at: at + k * 0.01 })),
    { id: 'buy_max', at: at + 0.6 },
    { id: 'tier_up', at: at + 0.6 },
    ...Array.from({ length: 12 }, (_, k) => ({ id: 'tap_coin' as const, at: at + 1 + k * 0.15 })),
    ...Array.from({ length: 6 }, (_, k) => ({ id: 'build_hammer' as const, at: at + 1.2 + k * 0.4, pan: -0.5 })),
    { id: 'raid_return', at: at + 3 },
    { id: 'chest_open', at: at + 4.5 },
    { id: 'glory_gain', at: at + 4.6 },
    ...Array.from({ length: 5 }, (_, k) => ({ id: 'ui_click' as const, at: at + 6 + k * 0.06 })),
    { id: 'ui_error', at: at + 6.5 },
  ];
  const req: RenderRequest = { song: 'khortytsia', variant: 'day', sec: 20, sfx: burst };
  names.set(req, 'sfx-burst');
  RENDERS.push(req);
}

// The meta's moments (M6-16), as the game plays them: the bird from the edge it comes in by, its catch in the middle of
// the view, a strike's thunder after its delay (`flash` s, near and far), the rewards of the news and the achievements.
const MOMENT_SEC = 14;
interface Moment {
  readonly spot: SpotId;
  readonly sec?: number;
  readonly sfx: NonNullable<RenderRequest['sfx']>;
}
const FARM = { camX: CAM.farm, viewW: VIEW_W };
const cry = (kind: 'stork' | 'magpie', at: number, x: number) => ({ id: CUE_SFX[kind], at, ...knockMix(x, FARM) });
const peal = (flash: number, far: number) => {
  const { delayMs, ...mix } = thunderMix(far);
  return { id: CUE_SFX.thunder, at: flash + delayMs / 1000, ...mix };
};
const reward = (id: SfxId, at: number) => ({ id, at });
const MOMENTS: Readonly<Record<string, Moment>> = {
  stork: { spot: 'farm-day', sfx: [cry('stork', 5, FARM.camX), reward('tap_coin', 10)] },
  magpie: { spot: 'farm-day', sfx: [cry('magpie', 5, FARM.camX + VIEW_W), reward('tap_coin', 10)] },
  'thunder-rain': { spot: 'rain', sec: 30, sfx: [peal(5, 0), peal(13, 0.5), peal(21, 1)] },
  rewards: { spot: 'farm-day', sfx: [reward('glory_gain', 5), reward('glory_gain', 9)] },
};
for (const [name, m] of Object.entries(MOMENTS)) {
  const spot: AmbienceSpot = SPOTS[m.spot];
  if (!ids.includes(spot.land)) continue;
  const req: RenderRequest = {
    song: spot.land,
    variant: 'day',
    sec: m.sec ?? MOMENT_SEC,
    ambience: { scene: scene(spot) },
    sfx: m.sfx,
  };
  names.set(req, `moment-${name}`);
  RENDERS.push(req);
}

const nameOf = (r: RenderRequest): string =>
  names.get(r) ?? (r.to ? `switch-${r.song}-${r.variant}-to-${r.to.song}-${r.to.variant}` : `${r.song}-${r.variant}`);
if (args.has('--sfx')) RENDERS.splice(0, RENDERS.length, ...RENDERS.filter((r) => r.sfx !== undefined));

/**
 * The CI subset (M7-12): every gate on at least one render — peak, DC, click and loop seam on a theme's whole loop
 * (the night variant: the quieter, slower one), the crossfade's bar line on a switch, the rain (the noisiest ambience
 * chains: the gust ramps clicked once), the SFX onsets unmasked on the burst; each with its unmasked stem.
 */
const CI_RENDERS: readonly string[] = [
  'velykyi-luh-night',
  'switch-khortytsia-day-to-khortytsia-night',
  'ambience-rain',
  'sfx-burst',
];
if (args.has('--ci')) {
  if (only !== undefined || args.has('--sfx')) throw new Error('--ci takes no --song or --sfx');
  const want = new Set(CI_RENDERS);
  const kept = RENDERS.filter((r) => want.has(nameOf(r)));
  // A renamed render must not leave the gate empty.
  if (kept.length !== want.size)
    throw new Error(`--ci: expected ${CI_RENDERS.join(', ')}; found ${kept.map(nameOf).join(', ')}`);
  RENDERS.splice(0, RENDERS.length, ...kept);
}

const check = args.has('--check');
const tagAt = argv.indexOf('--tag');
const tag = tagAt >= 0 ? argv[tagAt + 1] : undefined;
if (tagAt >= 0 && (tag === undefined || !/^[\w-]+$/.test(tag))) throw new Error('--tag needs a name of [A-Za-z0-9_-]');
const suffix = tag === undefined ? '' : `-${tag}`;

function newest(dir: string): number {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }
  return t;
}

function node(script: string, scriptArgs: readonly string[]): void {
  const r = spawnSync(process.execPath, [join(ROOT, script), ...scriptArgs], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${script} failed (${String(r.status)})`);
}

const VITE = join('node_modules', 'vite', 'bin', 'vite.js');

if (args.has('--build')) {
  node('tools/build-sprites.ts', []);
  node('tools/build-luts.ts', []);
  node(VITE, ['build', '--mode', 'test', '--outDir', 'dist-test', '--emptyOutDir']);
}
const assets = join(OUT_DIR, 'assets');
const chunk = existsSync(assets) ? readdirSync(assets).find((f) => /^audio-[\w-]+\.js$/.test(f)) : undefined;
if (chunk === undefined)
  throw new Error('no audio chunk in dist-test/: run with --build (or `vite build --mode test --outDir dist-test`)');
if (newest(join(ROOT, 'src', 'audio')) > statSync(join(assets, chunk)).mtimeMs)
  throw new Error('dist-test/ audio chunk is older than src/audio/: run with --build');

/** Answers once the server serves the page; fails at once if the server process ends first (a foreign :PORT). */
async function waitFor(url: string, server: ChildProcess, ms: number): Promise<void> {
  /** Set by the server's `exit` (a property: the loop reads it after each await). */
  const status: { exited?: number | null } = {};
  server.once('exit', (code) => {
    status.exited = code;
  });
  // A call, not the property: the answer may come from a foreign server while ours exits during the `fetch`.
  const alive = (): boolean => status.exited === undefined;
  const end = Date.now() + ms;
  for (;;) {
    if (!alive()) throw new Error(`the preview server exited (${String(status.exited)}) before it was ready`);
    try {
      if ((await fetch(url)).ok && alive()) return;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error(`${url} did not answer in ${String(ms)} ms`);
    await new Promise((done) => setTimeout(done, 250));
  }
}

/** The local calendar day (the report folder: what the owner sees as «today»). */
function localDay(d = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The mask lengths of the sweep (as `debug.ts` measures them; the header only). */
const MASK_HEADER = '0 | 10 | 20 | 40 | 60 | 100';
const MASK_RULE = '---|'.repeat(6);

const fmt = (x: number, digits = 2): string => (Number.isFinite(x) ? x.toFixed(digits) : String(x));
const exp = (x: number): string => x.toExponential(2);

let server: ChildProcess | null = null;
const stop = (): void => {
  server?.kill();
};
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    stop();
    process.exit(130);
  });

async function main(): Promise<number> {
  const browser = await chromium.launch({ args: WEBGL_ARGS });
  try {
    server = spawn(
      process.execPath,
      [VITE, 'preview', '--outDir', 'dist-test', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
      { cwd: ROOT, stdio: 'ignore' },
    );
    await waitFor(BASE, server, 30_000);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/?audio=on&seed=1&freeze&ui=0`);
    // A function, not a string: the build's CSP has no 'unsafe-eval'. (No DOM types in tools/: read it structurally.)
    await page.waitForFunction(
      () =>
        (globalThis as { document?: { body: { dataset: Partial<Record<string, string>> } } }).document?.body.dataset[
          'ready'
        ] === '1',
      undefined,
      { timeout: 60_000 },
    );
    // The gesture that loads the audio chunk (and, in a test build, its debug hook).
    await page.keyboard.press('Shift');
    await page.waitForFunction(() => '__CK_AUDIO__' in globalThis, undefined, { timeout: 30_000 });
    const run = (r: RenderRequest): Promise<RenderResult> =>
      page.evaluate(async (req: RenderRequest): Promise<RenderResult> => {
        const hook = (globalThis as { __CK_AUDIO__?: AudioDebugHandle }).__CK_AUDIO__;
        if (!hook) throw new Error('no __CK_AUDIO__');
        return hook.render(req);
      }, r);

    const day = localDay();
    const dir = join(ROOT, 'reports', 'audio', day);
    mkdirSync(dir, { recursive: true });
    const rows: string[] = [];
    const stems: string[] = [];
    const sweeps: string[] = [];
    const switches: string[] = [];
    const ambience: string[] = [];
    const problems: string[] = [];
    /** The report as far as it got: a render that throws still leaves it (CI uploads it), the error among the problems. */
    const writeReport = (): void => {
      writeFileSync(
        join(dir, `report${suffix}.md`),
        `# Audio render — ${day}${tag === undefined ? '' : ` (${tag})`}

\`pnpm audio:render\`: the real music graph (manager buses + master fade-in 3 s + limiter, voices, reverb) in
Chromium's \`OfflineAudioContext\`, ${String(RENDER.sampleRate / 1000)} kHz, ${String(RENDER.channels)} channels, from the \`dist-test/\` build. Gates (AC 4–5):
peak ≤ ${String(LEVELS.maxPeakDbfs)} dBFS, DC ≤ ${String(LEVELS.maxDc)}, click (max |Δ| after a 4th-order ${String(CLICK.hpHz)} Hz high-pass)
≤ ${String(CLICK.maxStep)} over the full render (the first ${String(CLICK.onsetMs)} ms after each pluck/bubon onset left out: its noise
burst is the sound, as steep as a click), within ±${String(CLICK.seamMs)} ms of the loop seam, and over the stem of the sustained
voices alone (nothing masked: a gain step there is caught even beside a pluck).

| Render | s | loop s | peak dBFS | RMS dBFS | DC | click (gate) | masked | seam click | click incl. onsets | cache KB | render ms | WAV sha256 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

Stem (flutes, drone, buses, reverb — no buffer voices):

| Render | peak dBFS | DC | click (gate, unmasked) | seam click |
|---|---|---|---|---|
${stems.join('\n')}

Switches (M7-08): the scene wants the new theme from «asked»; the crossfade starts on the bar line «at» and ends at
«end» (a variant change waits out the night hysteresis first). The seam columns above are the bar line's
±${String(CLICK.seamMs)} ms.

| Switch | asked s | at s | end s |
|---|---|---|---|
${switches.join('\n')}

Ambience (M7-09): \`ambience-<scene>\` = the land's theme + every layer the scene mixes (its stem: the noise chains
alone, no grains, nothing masked); \`ambience-layer-<layer>\` = one layer alone, no music, in a scene where it sounds.
The grains (birds, frogs, crickets, clinks, crackles) are buffer voices: their first ${String(CLICK.onsetMs)} ms join the mask.
Most live noise chains and grains over the render:

| Render | chains | grains | masked |
|---|---|---|---|
${ambience.join('\n')}

The full render's gate value with other onset masks (ms):

| Render | ${MASK_HEADER} |
|---|${MASK_RULE}
${sweeps.join('\n')}

${problems.length > 0 ? `**Problems:**\n${problems.map((p) => `- ${p}`).join('\n')}` : 'No problems.'}
`,
      );
    };
    try {
      for (const req of RENDERS) {
        const res = await run(req);
        const stem = await run({ ...req, stem: true });
        const name = nameOf(req);
        const bytes = Buffer.from(res.wav, 'base64');
        writeFileSync(join(dir, `${name}${suffix}.wav`), bytes);
        const m = res.metrics;
        const s = stem.metrics;
        rows.push(
          `| ${name} | ${fmt(res.sec, 1)} | ${fmt(res.loopSec, 2)} | ${fmt(m.peakDbfs)} | ${fmt(m.rmsDbfs)} | ${exp(m.dc)} | ${exp(m.click.max)} @ ${fmt(m.click.atSec, 3)} s | ${(m.masked * 100).toFixed(1)} % | ${exp(m.seam.max)} @ ${fmt(m.seam.atSec, 3)} s | ${exp(m.raw.max)} @ ${fmt(m.raw.atSec, 3)} s | ${String(Math.round(res.cacheBytes / 1024))} | ${String(Math.round(res.renderMs))} | \`${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}\` |`,
        );
        stems.push(
          `| ${name} | ${fmt(s.peakDbfs)} | ${exp(s.dc)} | ${exp(s.click.max)} @ ${fmt(s.click.atSec, 3)} s | ${exp(s.seam.max)} @ ${fmt(s.seam.atSec, 3)} s |`,
        );
        sweeps.push(`| ${name} | ${res.maskSweep.map((w) => exp(w.click)).join(' | ')} |`);
        if (res.ambienceLive)
          ambience.push(
            `| ${name} | ${String(res.ambienceLive.chains)} | ${String(res.ambienceLive.grains)} | ${String(Math.round(res.metrics.masked * 1000) / 10)} % |`,
          );
        if (req.to) {
          const c = res.crossfade;
          if (c === null) problems.push(`${name}: no crossfade in the render`);
          else switches.push(`| ${name} | ${fmt(req.to.atSec, 1)} | ${fmt(c.at, 3)} | ${fmt(c.end, 3)} |`);
        }
        if (m.peakDbfs > LEVELS.maxPeakDbfs)
          problems.push(`${name}: peak ${fmt(m.peakDbfs)} dBFS > ${String(LEVELS.maxPeakDbfs)}`);
        if (m.dc > LEVELS.maxDc) problems.push(`${name}: DC ${exp(m.dc)} > ${String(LEVELS.maxDc)}`);
        for (const [what, c] of [
          ['click', m.click],
          ['seam click', m.seam],
          ['stem click', s.click],
        ] as const)
          if (c.max > CLICK.maxStep)
            problems.push(`${name}: ${what} ${exp(c.max)} at ${fmt(c.atSec, 3)} s > ${String(CLICK.maxStep)}`);
      }
    } catch (e) {
      problems.push(`render crashed: ${e instanceof Error ? e.message : String(e)}`);
      problems.push(...errors.map((m) => `page error: ${m}`));
      writeReport();
      throw e;
    }
    problems.push(...errors.map((e) => `page error: ${e}`));
    writeReport();
    console.log(rows.join('\n'));
    console.log(stems.join('\n'));
    console.log(switches.join('\n'));
    console.log(`→ ${join('reports', 'audio', day)}`);
    for (const p of problems) console.error(p);
    return check && problems.length > 0 ? 1 : 0;
  } finally {
    await browser.close();
    stop();
  }
}

process.exitCode = await main();
