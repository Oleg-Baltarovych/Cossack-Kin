// Matchers for `pnpm check:dist` (tools/check-dist.ts): debug-only code that must never reach the
// production bundle (plan M0-05/06, security.md), plus the CSP of dist/index.html (M0-12). Pure;
// unit-tested in tests/unit/tools/.
import { PROD_CSP } from './csp.ts';

export interface Leak {
  readonly what: string;
  readonly index: number;
  readonly context: string;
}

/**
 * Pixi v8 (8.23) code generators that use `new Function`, identified by their exact leading parameter names.
 * They stay in the bundle but never run: pixi.js/unsafe-eval (render/App.ts) swaps in eval-free polyfills.
 * After a Pixi upgrade a new site makes check:dist fail — review it, then add its signature here.
 *   unsafeEvalSupported (probe) · compileBufferSync · GenerateShaderSyncCode · generateUniformsSync ·
 *   generateParticleUpdateFunction
 */
export const PIXI_FUNCTION_SIGNATURES: readonly (readonly string[])[] = [
  ['param1', 'param2', 'param3', 'return param1[param2] === param3;'],
  ['uv', 'data', 'dataInt32', 'offset'],
  ['r', 's', 'sD'],
  ['ud', 'uv', 'renderer', 'syncData'],
  ['ps', 'f32v', 'u32v'],
];
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const QUOTE = `["'\`]`;
/** Lookahead body: the argument list starts with one of the allowed signatures, then `,` or `)`. */
const PIXI_ARGS = PIXI_FUNCTION_SIGNATURES.map(
  (args) => args.map((arg) => `\\s*${QUOTE}${escapeRegExp(arg)}${QUOTE}\\s*`).join(',') + '[,)]',
).join('|');

export const FORBIDDEN: readonly (readonly [string, RegExp])[] = [
  // The URL key as parseDebugParams reads it: read("freeze", …). Pixi's own Object.freeze is not a string; the Page
  // Lifecycle event (`addEventListener("freeze", …)`, audio M7-03) is not a param read.
  ['debug param key "freeze"', /(?<!EventListener\(\s*)(["'`])freeze\1/g],
  // read("zoom", …) (M2-03). React's unitless-CSS list has `zoom` only inside one longer string, never quoted alone.
  ['debug param key "zoom"', /(["'`])zoom\1/g],
  // query.get("tier") of `?state=tiers&tier=N` (M2-05). Only the read is matched: since save v4 (M3-04) the game's
  // own validator lists `"tier"` as a key of a raid roll — a plain quoted string, not a debug param.
  ['debug param key "tier"', /\.get\(\s*(["'`])tier\1\s*\)/g],
  // read("lineup", …) (M2-17): the villager animation lineup is dev/test only.
  ['debug param key "lineup"', /(["'`])lineup\1/g],
  // read("frames", …) (UI-06): the ui-frame review page is dev/test only.
  ['debug param key "frames"', /(["'`])frames\1/g],
  // An EMPTY `new URLSearchParams` reads no URL: @capacitor/core's web CapacitorHttp builds a form body with one (in
  // the lazy native-ads chunk, M8-07) — allowed in lazy chunks only (`START_ONLY`). Any constructed from a value
  // (`new URLSearchParams(e)`) or used as a value is a leak anywhere.
  [
    'URL query parsing (debug params)',
    /location\.search|(?<!new\s+)URLSearchParams|new\s+URLSearchParams(?!\s*(?:\(\s*\))?\s*[;,)])/g,
  ],
  ['URL query parsing (debug params)', /\.searchParams\b/g],
  // query.get("ads") of `?ads=off|ready|fail|noads` (M8-07): the web ads mock modes are dev/test only.
  ['debug param key "ads"', /\.get\(\s*(["'`])ads\1\s*\)/g],
  // query.get("notify") of `?notify=off|ask|denied` (M6-12): the notifications' mock modes are dev/test only.
  ['debug param key "notify"', /\.get\(\s*(["'`])notify\1\s*\)/g],
  // query.get("audio") of `?audio=on|off` (M7-03): production always loads the audio chunk on a gesture.
  ['debug param key "audio"', /\.get\(\s*(["'`])audio\1\s*\)/g],
  ['debug param warning', /debug param/g],
  // window.__CK__ (render stats), window.__CK_GAME__ (game state for e2e, M1-18) and any later one-word handle
  // (`__CK_AUDIO__`, M7). Two-word markers (`__CK_ADS_TEST__`, `__CK_POLICY_TODO__`) are release checks, not debug.
  ['window.__CK__ debug handle', /__CK(?:_[A-Z]+)?__/g],
  ['debug overlay', /debug-overlay/g],
  // The mock Play kept in the tab across reloads (platform/store.ts `keptPlay`, M8-18): dev/test only.
  ['mock Play record key', /ck\.debug\.mockPlay/g],
  // The mock analytics (platform/analytics.ts, M5-18/M8-16) is a dev/test-only lazy chunk until the M9 SDK: an event
  // name as a quoted string in dist/ means `trackedOf` was bundled into production.
  [
    'mock analytics event name',
    /(["'`])(?:village_bloom|village_move|legacy_buy|tribute_claim|ad_rewarded|ad_reward_skipped_noads|daily_claim|quest_claim|iap_completed|pysanky_earned|pysanky_spent)\1/g,
  ],
  ['source map reference', /sourceMappingURL/g],
  // Tripwires (M0-12; the CSP blocks these at runtime, ESLint no-eval/no-new-func at source level).
  // `eval(…)` and indirect `(0,eval)(…)`; a property such as `x.eval(` or `evaluate(` is not eval.
  ['eval call', /(?<![\w$.])eval(?=\s*[()])/g],
  // `Function(…)` / `new Function(…)` (Rolldown prints the latter as the former), except the exact Pixi
  // sites in PIXI_FUNCTION_SIGNATURES.
  ['Function constructor', new RegExp(`(?<![\\w$.])Function\\s*\\((?!(?:${PIXI_ARGS}))`, 'g')],
  ['global eval / Function', /\b(?:window|globalThis|self)\s*\.\s*(?:eval|Function)\b/g],
];

/** Files that must not exist in dist/ at all: source maps and dev/test-only atlases (M0-08 review). */
export function isForbiddenFile(path: string): string | null {
  if (path.endsWith('.map')) return 'source map file';
  if (/(^|[\\/])atlases[\\/]debug\.(png|json)$/.test(path)) return 'dev/test-only atlas';
  return null;
}

/** Problems with dist/atlases/index.json: it must parse and list no dev/test-only atlas. */
export function checkAtlasIndex(text: string): string[] {
  let index: unknown;
  try {
    index = JSON.parse(text);
  } catch {
    return ['atlases/index.json is not JSON'];
  }
  const list = typeof index === 'object' && index !== null ? (index as { atlases?: unknown }).atlases : undefined;
  if (!Array.isArray(list)) return ['atlases/index.json has no "atlases" list'];
  return list
    .filter((e: unknown) => typeof e !== 'object' || e === null || (e as { debug?: unknown }).debug !== false)
    .map((e: unknown) => `atlases/index.json lists a dev/test-only or malformed atlas: ${JSON.stringify(e)}`);
}

/** Leaks only in a start script: lazy chunks may build an empty `URLSearchParams` (see FORBIDDEN). */
export const START_ONLY: readonly (readonly [string, RegExp])[] = [
  ['URL query object in a start chunk', /new\s+URLSearchParams/g],
];

/** `start`: the text is a start script (index.html loads it) — the `START_ONLY` patterns apply too. */
export function findLeaks(text: string, { start = false }: { readonly start?: boolean } = {}): Leak[] {
  const leaks: Leak[] = [];
  for (const [what, pattern] of start ? [...FORBIDDEN, ...START_ONLY] : FORBIDDEN) {
    for (const match of text.matchAll(pattern)) {
      const index = match.index;
      leaks.push({ what, index, context: text.slice(Math.max(0, index - 40), index + 40).replace(/\s+/g, ' ') });
    }
  }
  return leaks;
}

/**
 * Start chunk budget (M2-04): the SUM of the raw (uncompressed) bytes of every script index.html loads up front, at
 * most Vite's 500 kB warning limit (1 kB = 1000 bytes, as `vite build` prints it). The e2e (startup.spec.ts) checks
 * the same sum over HTTP.
 */
export const START_CHUNK_BUDGET_BYTES = 500_000;

/**
 * M4.5 AC 7: the production start scripts stay at most 491 000 B: the 500 kB budget minus the room the later milestones
 * need. `pnpm check:dist` holds the production build to it; startup.spec holds the test build to it plus that build’s
 * debug code.
 */
export const PROD_START_CEILING_BYTES = 491_000;

/**
 * ADR 023: the `save-gate` chunk (decode, slot choice, the gate) loads on every start with a save, so it has a budget of
 * its own: measured + 2 KB (22 540 B, M6-15: what it shares with the world and the ads went to `shared`, which a fresh
 * boot fetches anyway). The migrations chunk has none (it loads once per version).
 */
export const SAVE_GATE_CEILING_BYTES = 24_540;

/** ADR 023, the same rule: `shared` (vite.config `SHARED_CHUNK`) loads on every boot; measured 9 824 B (M6-15) + 2 KB. */
export const SHARED_CHUNK_CEILING_BYTES = 11_824;

/**
 * ADR 021, 027 / M8-07, M8-11, M6-12: Capacitor, the AdMob and notification plugins and Play Billing are lazy chunks — never start code. Strings
 * that survive minification: @capacitor/core's plugin registry and its built-in HTTP plugin, the AdMob reward event and
 * plugin name, cdv-purchase's namespace and native plugin name, the purchase protocol's action (sent only from
 * platform/store.ts).
 */
const NATIVE_MARKERS: readonly (readonly [string, RegExp])[] = [
  ['@capacitor/core', /registerPlugin|CapacitorHttp/],
  ['@capacitor-community/admob', /onRewardedVideoAd|(["'`])AdMob\1/],
  ['@capacitor/local-notifications', /(["'`])LocalNotifications\1|isExactNotification/],
  ['@capacitor/app', /toggleBackButtonHandler/],
  ['@capacitor/filesystem', /(["'`])Filesystem\1/],
  ['@capacitor/share', /(["'`])Share\1/],
  ['@capacitor/preferences', /(["'`])Preferences\1/],
  ['capacitor-plugin-cdv-purchase', /CdvPurchase|PurchasePlugin/],
  ['the purchase protocol (platform/store.ts)', /(["'`])grantPurchase\1/],
];

/** The native packages found in a start script's text (none expected). */
export function nativeInStart(text: string): string[] {
  return NATIVE_MARKERS.filter(([, re]) => re.test(text)).map(([name]) => `${name} in a start chunk (ADR 021: lazy)`);
}

/**
 * M8-07: a build with `VITE_ADMOB_TEST=1` (the debug shell's opt-in to Google's test ads) carries this string in the
 * lazy native-ads chunk; no other build has it. A release (`check:dist --release`, the Android release tasks) must not.
 */
export const TEST_ADS_MARKER = '__CK_ADS_TEST__';

/**
 * M8-17b: the placeholder privacy-policy address (`src/content/links.ts`, TODO(owner)) carries this string; a release
 * must link the hosted policy. Keep in sync with `POLICY_PLACEHOLDER_MARKER` and `android/app/build.gradle`.
 */
export const POLICY_TODO_MARKER = '__CK_POLICY_TODO__';

/** Problems that only a release build has: the test-ads opt-in, the placeholder privacy-policy address. */
export function releaseLeaks(text: string): string[] {
  return [
    ...(text.includes(TEST_ADS_MARKER) ? [`test-ads opt-in marker ${TEST_ADS_MARKER}`] : []),
    ...(text.includes(POLICY_TODO_MARKER) ? [`placeholder privacy-policy URL ${POLICY_TODO_MARKER}`] : []),
  ];
}

/**
 * ADR 025 / M7-03: Web Audio is the lazy `audio` chunk (entry `src/audio/audio.ts`, loaded on the first gesture) —
 * never start code. Names that survive minification: the context constructors (globals) and the limiter's factory.
 */
// `\b` on both sides: `OfflineAudioContext` (the dev/test render hook, M7-05) is deliberately not matched.
const AUDIO_MARKERS = /\b(?:webkit)?AudioContext\b|createDynamicsCompressor/;

/** Web Audio found in a start script's text (none expected). */
export function audioInStart(text: string): string[] {
  return AUDIO_MARKERS.test(text) ? ['Web Audio in a start chunk (ADR 025: the lazy audio chunk)'] : [];
}

/**
 * ADR 025: the `audio` chunk has a ceiling of its own — measured + 2 KB; each M7 task that grows the chunk measures it
 * again and moves the ceiling with the reason (plan M7 AC 9). M7-03: 3 193 B (manager). M7-05: 15 092 B — the scheduler,
 * note cache, Karplus–Strong, the voices and reverb, the song loader (the song itself is its own chunk, ≈ 2 KB).
 * M7-06: 16 696 B — the night mood (`mood.ts`, `glide.ts`), the opening gate (`NoteCache.ready`).
 * M7-07: 17 391 B — the theme of the land on screen (`worldSong`, the second song's loader).
 * M7-08: 19 954 B — theme switching: the director, the hand-over bar, the crossfade, the night hysteresis, the scene
 * adapter (`scene.ts`, replaces `worldSong`), the shared reverb room, two resident note caches; review: 20 095 B
 * (the playing cache kept, a dropped one cancelled).
 * M7-09: 30 426 B — the ambience: the mix (`ambience.ts`), seven layers' voices (noise chains, the grain scheduler),
 * the grain synthesis (`dsp/grains.ts`), the scene from `soundScene()` (lazy render import, the night band; `scene.ts`
 * removed); review: 31 492 B (the slicer with cold makers, revived chains, hysteresis, the grains' numbers in config).
 * M7-10: 40 296 B — the SFX: `cuesOf` and the `SFX_OF` table, the pool, the fourteen recipes (`SFX_VOICE`, ≈ 2.5 KB) and
 * their synthesis (`dsp/sfx.ts`), the player (`sfxVoices.ts`), the knock cue, `ui_click`; review: 40 870 B (the wiring
 * as its own module, the chest's lid event, the bank made lazily, `startAudio` once per page).
 * M7-11: 41 044 B — the ad hush (`followAds`, the UI's `AD_HUSH_EVENT`); review: 41 118 B (the mark read at start).
 */
export const AUDIO_CHUNK_CEILING_BYTES = 43_118;

/** The audio chunk among dist-relative `files`: exactly one, within its ceiling. */
export function checkAudioChunk(files: readonly string[], sizeOf: (path: string) => number | undefined): string[] {
  const found = files.filter((p) => /^assets\/audio-[\w-]+\.js$/.test(p));
  const [path] = found;
  if (found.length !== 1 || path === undefined)
    return [`expected 1 audio chunk, found ${String(found.length)} (entry src/audio/audio.ts)`];
  const size = sizeOf(path);
  return size !== undefined && size > AUDIO_CHUNK_CEILING_BYTES
    ? [`audio chunk ${path} is ${String(size)} bytes > ${String(AUDIO_CHUNK_CEILING_BYTES)} (ADR 025)`]
    : [];
}

/**
 * ADR 025: each land's song is its own lazy chunk (`src/audio/songs/<id>.ts`), named by its file, with a ceiling of its
 * own: measured + 1 KB — `khortytsia` 3 283 B (the full theme, M7-06), `velykyi-luh` 3 149 B (M7-07).
 */
export const SONG_CHUNK_CEILING_BYTES = { khortytsia: 4_283, 'velykyi-luh': 4_149 } as const;
export const SONG_CHUNKS = Object.keys(SONG_CHUNK_CEILING_BYTES) as readonly (keyof typeof SONG_CHUNK_CEILING_BYTES)[];

/** Each song chunk among dist-relative `files`: exactly one, within its ceiling. */
export function checkSongChunks(files: readonly string[], sizeOf: (path: string) => number | undefined): string[] {
  const problems: string[] = [];
  for (const id of SONG_CHUNKS) {
    const ceiling = SONG_CHUNK_CEILING_BYTES[id];
    const found = files.filter((p) => new RegExp(`^assets/${id}-[\\w-]+\\.js$`).test(p));
    const [path] = found;
    if (found.length !== 1 || path === undefined) {
      problems.push(`expected 1 song chunk ${id}, found ${String(found.length)} (src/audio/songs/${id}.ts)`);
      continue;
    }
    const size = sizeOf(path);
    if (size !== undefined && size > ceiling)
      problems.push(`song chunk ${path} is ${String(size)} bytes > ${String(ceiling)} (ADR 025)`);
  }
  return problems;
}

const SAVE_CHUNKS = [
  ['save-gate', 'SAVE_GATE_CHUNK', SAVE_GATE_CEILING_BYTES],
  ['save-migrations', 'SAVE_MIGRATIONS_CHUNK', Infinity],
] as const;

/** The two save chunks and what the gate shares, among dist-relative `files`: exactly one each, within its ceiling. */
export function checkSaveChunks(files: readonly string[], sizeOf: (path: string) => number | undefined): string[] {
  const problems: string[] = [];
  for (const [name, group, ceiling] of [
    ...SAVE_CHUNKS,
    ['shared', 'SHARED_CHUNK', SHARED_CHUNK_CEILING_BYTES] as const,
  ]) {
    const found = files.filter((p) => new RegExp(`^assets/${name}-[\\w-]+\\.js$`).test(p));
    const [path] = found;
    if (found.length !== 1 || path === undefined) {
      problems.push(`expected 1 ${name} chunk, found ${String(found.length)} (vite.config ${group})`);
      continue;
    }
    const size = sizeOf(path);
    if (size !== undefined && size > ceiling)
      problems.push(`${name} chunk ${path} is ${String(size)} bytes > ${String(ceiling)} (ADR 023)`);
  }
  return problems;
}

/**
 * The lazy chunks a fresh game fetches by itself, without a tap (`index.html` lists only the start scripts): the world,
 * its guests (M6-15), the onboarding arrow (M9-06), the HUD's fitting, the raid UI preloaded once the world is up (`preloadRaidUi`), the
 * notifier (native and debug builds). Another chunk fetched so goes in here: startup.spec fails on one that is not.
 */
export const BOOT_CHUNKS = ['render', 'Guests', 'Hints', 'hudFit', 'Raids', 'RaidChest', 'notifier'] as const;

/** The chunks a built script imports statically (`import … from`, `export … from`, bare), dist-relative. */
export function staticImports(code: string): string[] {
  return [...code.matchAll(/(?:\bfrom|\bimport)\s*(["'`])\.\/([\w.-]+\.js)\1/g)].map((m) => `assets/${m[2] ?? ''}`);
}

export interface BootReach {
  /** What a fresh boot may fetch, dist-relative, and the way to it. */
  readonly trails: ReadonlyMap<string, string>;
  /** The names of BOOT_CHUNKS with no chunk. */
  readonly missing: readonly string[];
}

/** The start scripts, every chunk of a BOOT_CHUNKS name and all that these import statically. */
export function bootReach(
  html: string,
  files: readonly string[],
  read: (path: string) => string | undefined,
): BootReach {
  const missing: string[] = [];
  const queue: (readonly [path: string, trail: string])[] = entryScripts(html).map((p) => [p, p]);
  for (const name of BOOT_CHUNKS) {
    const found = files.filter((p) => new RegExp(`^assets/${name}-[\\w-]+\\.js$`).test(p));
    if (found.length === 0) missing.push(name);
    for (const path of found) queue.push([path, path]);
  }
  const trails = new Map<string, string>();
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const [path, trail] = next;
    if (trails.has(path)) continue;
    trails.set(path, trail);
    for (const to of staticImports(read(path) ?? '')) queue.push([to, `${trail} → ${to}`]);
  }
  return { trails, missing };
}

/**
 * ADR 023: a fresh game reads no save, so nothing its boot fetches may reach a save chunk through static imports. The
 * test build cannot show it: its debug chunk takes the shared content first (vite.config `DEBUG_CHUNK`); that a boot
 * fetches nothing else, startup.spec pins there.
 */
export function checkBootGraph(
  html: string,
  files: readonly string[],
  read: (path: string) => string | undefined,
): string[] {
  const { trails, missing } = bootReach(html, files, read);
  return [
    ...missing.map((name) => `no chunk ${name} (BOOT_CHUNKS): renamed, or no longer fetched at boot`),
    ...[...trails]
      .filter(([path]) => SAVE_CHUNKS.some(([name]) => path.startsWith(`assets/${name}-`)))
      .map(
        ([, trail]) =>
          `a fresh boot fetches ${trail} (ADR 023: keep what they share out of the save chunks, vite.config)`,
      ),
  ];
}

const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'i').exec(tag)?.[2];

/** `index.html` of a build with a sub-path `base` (the web demo) as the root build has it, for the checks below. */
export function withoutBase(html: string, base: string): string {
  return base === '/' ? html : html.replaceAll(`="${base}`, '="/');
}

/**
 * Scripts that load before the first paint: every `<script src>` and `<link rel="modulepreload">` in index.html, as
 * dist-relative paths (leading `./` or `/` dropped). Lazy chunks (the Pixi world, ui/App.tsx) are not listed there.
 */
export function entryScripts(html: string): string[] {
  const paths: string[] = [];
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const url = /^<script/i.test(tag)
      ? attr(tag, 'src')
      : attr(tag, 'rel') === 'modulepreload'
        ? attr(tag, 'href')
        : undefined;
    if (url) paths.push(url.replace(/^(?:\.?\/)+/, ''));
  }
  return paths;
}

/**
 * Start scripts missing from dist/ or over `budget` together; `sizeOf(path)` = raw bytes, undefined if absent.
 */
export function checkEntryChunks(
  html: string,
  sizeOf: (path: string) => number | undefined,
  budget: number = START_CHUNK_BUDGET_BYTES,
): string[] {
  const paths = entryScripts(html);
  if (paths.length === 0) return ['index.html has no entry <script src>'];
  const problems: string[] = [];
  let total = 0;
  for (const path of paths) {
    const size = sizeOf(path);
    if (size === undefined) problems.push(`start chunk ${path} is missing`);
    else total += size;
  }
  if (total > budget)
    problems.push(
      `start chunks (${paths.join(', ')}) are ${String(total)} bytes > ${String(budget)} (lazy-load the rest, M2-04)`,
    );
  return problems;
}

const ENTRY_SCRIPT = /^assets\/index-[\w-]+\.js$/;
const RUNTIME_SCRIPT = /^assets\/rolldown-runtime-[\w-]+\.js$/;
const DEBUG_SCRIPT = /^assets\/__debug-[\w-]+\.js$/;

/**
 * M5-02: every module the first frame needs is in ONE start chunk (vite.config `START_CHUNK`). Without it Rolldown
 * splits each module a lazy chunk shares into a start chunk of its own and links their sheets BEFORE index.css — the
 * cascade the skin relies on (its sheet after the modules', ui.md) changes with no build error. So index.html must
 * load exactly the entry, at most the bundler runtime (and `__debug` in debug builds), and exactly one stylesheet.
 */
export function checkStartShape(html: string, { debug }: { readonly debug: boolean }): string[] {
  const problems: string[] = [];
  const scripts = entryScripts(html);
  if (!scripts.some((p) => ENTRY_SCRIPT.test(p)))
    problems.push('index.html has no entry script assets/index-<hash>.js');
  for (const path of scripts)
    if (!ENTRY_SCRIPT.test(path) && !RUNTIME_SCRIPT.test(path) && !(debug && DEBUG_SCRIPT.test(path)))
      problems.push(
        `unexpected start script ${path} (only the entry, the bundler runtime and, in debug builds, __debug) — keep START_CHUNK`,
      );
  const sheets = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => attr(tag, 'rel') === 'stylesheet')
    .map((tag) => (attr(tag, 'href') ?? '').replace(/^(?:\.?\/)+/, ''));
  if (sheets.length !== 1)
    problems.push(
      `index.html links ${String(sheets.length)} stylesheets (${sheets.join(', ')}); expected 1 — keep START_CHUNK`,
    );
  return problems;
}

const CSP_META = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/gi;

/** Problems with the CSP of the built index.html: exactly one meta policy, equal to PROD_CSP, nothing unsafe. */
export function checkIndexHtml(html: string): string[] {
  const policies = [...html.matchAll(CSP_META)].map((m) =>
    (m[1] ?? '').replaceAll('&#39;', "'").replaceAll('&quot;', '"'),
  );
  const problems: string[] = [];
  if (policies.length !== 1) problems.push(`expected 1 CSP <meta>, found ${String(policies.length)}`);
  else if (policies[0] !== PROD_CSP) problems.push(`CSP differs from PROD_CSP: ${String(policies[0])}`);
  if (/unsafe-(inline|eval|hashes)/.test(html)) problems.push("index.html mentions an 'unsafe-*' source");
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) problems.push('inline <script> in index.html');
  if (/<style[\s>]/i.test(html)) problems.push('inline <style> in index.html');
  return problems;
}
