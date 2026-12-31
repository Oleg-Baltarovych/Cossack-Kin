import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POLICY_PLACEHOLDER_MARKER, PRIVACY_POLICY_URL } from '../../../src/content/links.ts';
import { PROD_CSP } from '../../../tools/lib/csp.ts';
import {
  checkAtlasIndex,
  BOOT_CHUNKS,
  bootReach,
  checkBootGraph,
  staticImports,
  checkEntryChunks,
  checkSaveChunks,
  audioInStart,
  checkAudioChunk,
  checkSongChunks,
  SONG_CHUNK_CEILING_BYTES,
  AUDIO_CHUNK_CEILING_BYTES,
  nativeInStart,
  releaseLeaks,
  TEST_ADS_MARKER,
  POLICY_TODO_MARKER,
  SAVE_GATE_CEILING_BYTES,
  SHARED_CHUNK_CEILING_BYTES,
  checkStartShape,
  PROD_START_CEILING_BYTES,
  checkIndexHtml,
  entryScripts,
  withoutBase,
  findLeaks,
  isForbiddenFile,
} from '../../../tools/lib/dist-leaks.ts';

describe('findLeaks', () => {
  it.each([
    ['minified params read', 'freeze:r("freeze",Ft),quality:r("quality",Qa)', 'debug param key "freeze"'],
    ['single-quoted key', "get('freeze')", 'debug param key "freeze"'],
    ['template key', 'q.get(`freeze`)', 'debug param key "freeze"'],
    ['zoom param read', 'zoom:r(`zoom`,Zt),still:r(`still`,Ft)', 'debug param key "zoom"'],
    ['tier param read', 'let n=t.get(`tier`);', 'debug param key "tier"'],
    ['lineup param read', 'lineup:r(`lineup`,Ft)', 'debug param key "lineup"'],
    ['frames param read', 'frames:r(`frames`,Ft)', 'debug param key "frames"'],
    ['location.search', 'Bt(window.location.search,"test")', 'URL query parsing (debug params)'],
    ['URLSearchParams', 'new URLSearchParams(e)', 'URL query parsing (debug params)'],
    ['URLSearchParams of the search', 'new URLSearchParams(location.search)', 'URL query parsing (debug params)'],
    ['URLSearchParams as a value', 'let Q=URLSearchParams,q=new Q(e)', 'URL query parsing (debug params)'],
    ['URL searchParams', 'let t=new URL(location.href).searchParams', 'URL query parsing (debug params)'],
    ['URL searchParams (minified)', 'n=e.searchParams.get(`x`)', 'URL query parsing (debug params)'],
    ['ads param read', 'ads:a.find(e=>e===t.get(`ads`))??`off`', 'debug param key "ads"'],
    ['warn format', 'console.warn("debug param %s=%o is invalid; using default %o",e,t,n)', 'debug param warning'],
    ['debug handle', 'window.__CK__={stats:e,settings:t}', 'window.__CK__ debug handle'],
    ['game debug handle', 'window.__CK_GAME__={state:()=>e}', 'window.__CK__ debug handle'],
    ['audio debug handle (M7)', 'window.__CK_AUDIO__={state:()=>e.state}', 'window.__CK__ debug handle'],
    ['notify param read (M6-12)', 'notify:a.find(e=>e===t.get(`notify`))??`off`', 'debug param key "notify"'],
    ['audio param read (M7-03)', 'audio:t.get(`audio`)===`on`', 'debug param key "audio"'],
    [
      'game debug dispatch',
      'window.__CK_GAME__={state:()=>JSON.stringify(e.getState()),dispatch:n=>e.dispatch(n,t()).map(r=>r.type)}',
      'window.__CK__ debug handle',
    ],
    ['overlay testid', 'e.dataset.testid="debug-overlay"', 'debug overlay'],
    [
      'analytics iap_completed',
      'case`PurchaseGranted`:return[{name:`iap_completed`,props:{productId:e.productId}}]',
      'mock analytics event name',
    ],
    [
      'analytics pysanky_earned',
      'n>0?[{name:"pysanky_earned",props:{source:e,count:n}}]:[]',
      'mock analytics event name',
    ],
    ['analytics village_move', "{name:'village_move',props:t}", 'mock analytics event name'],
    ['mock Play kept in the tab', 'sessionStorage.getItem(`ck.debug.mockPlay`)', 'mock Play record key'],
    ['source map', '//# sourceMappingURL=index-abc.js.map', 'source map reference'],
    ['eval call', 'x=eval(s)', 'eval call'],
    ['indirect eval', '(0,eval)(s)', 'eval call'],
    ['new Function', 'f=new Function("a","return a")', 'Function constructor'],
    ['minified new Function', 'f=Function(`x`)', 'Function constructor'],
    ['Function with probe-like first arg', 'Function("param1","return 1")', 'Function constructor'],
    ['Function with a Pixi-like prefix', 'Function(`r`,`s`,`sDx`,b)', 'Function constructor'],
    ['Function with one Pixi arg', 'Function(`uv`)', 'Function constructor'],
    ['window.eval', 'window.eval(s)', 'global eval / Function'],
    ['globalThis.eval', 'globalThis.eval(s)', 'global eval / Function'],
    ['globalThis.Function', 'globalThis.Function("x")', 'global eval / Function'],
  ])('%s', (_name, text, what) => {
    expect(findLeaks(text).map((leak) => leak.what)).toContain(what);
  });

  it.each([
    ['Pixi Object.freeze', 't.filters=Object.freeze(e),r&&(n?'],
    ['identifier containing freeze', 'function freezeFrame(){}'],
    ['React unitless CSS list', '"opacity order orphans scale tabSize widows zIndex zoom fillOpacity"'],
    ['zoom as a property', 'camY:()=>k.y,zoom:()=>k.level'],
    ['tier as a property', 'tier:a(l,i),levelMax:50'],
    ['tier as a save key (M3-04 validator)', 'o=B(e,t,[`region`,`tier`,`startedAt`])'],
    ['unrelated strings', 'const a="frozen",b="overlay",c="seed";'],
    ['an analytics-like name inside a longer string', 'const k="ui.pysanky_earned_total"'],
    // @capacitor/core's web CapacitorHttp (M8-07): an empty one only builds a form body.
    [
      'empty URLSearchParams (Capacitor form body)',
      'let t=new URLSearchParams;for(let[n,r]of Object.entries(e))t.set(n,r)',
    ],
    ['empty URLSearchParams with parens', 'const t=new URLSearchParams();'],
    ['ads as a property', 'ads:ph(n,e,`off`)'],
    // Pixi's bundled unsafe-eval probe after minification (never called: pixi.js/unsafe-eval replaces it).
    ['Pixi probe (minified)', 'try{E=Function(`param1`,`param2`,`param3`,`return param1[param2] === param3;`)'],
    [
      'Pixi probe (source)',
      'const func = new Function("param1", "param2", "param3", "return param1[param2] === param3;");',
    ],
    // Pixi's other code generators as Rolldown prints them (replaced at runtime by pixi.js/unsafe-eval).
    ['Pixi compileBufferSync', 'return Function(`uv`,`data`,`dataInt32`,`offset`,a)'],
    ['Pixi shader sync', 'return Function(`r`,`s`,`sD`,s)'],
    ['Pixi uniforms sync', 'return Function(`ud`,`uv`,`renderer`,`syncData`,x)'],
    ['Pixi particle update', 'return Function(`ps`,`f32v`,`u32v`,i)'],
    ['identifiers ending in Function', 'a.syncFunction(e);this._createUniformSyncFunction(e,t);updateFunction(x)'],
    ['Pixi error text', '"Current environment does not allow unsafe-eval, please use pixi.js/unsafe-eval"'],
    ['method named eval', 'r.eval(x);t.evaluate(y)'],
  ])('clean: %s', (_name, text) => {
    expect(findLeaks(text)).toEqual([]);
  });

  it('reports position and surrounding context', () => {
    const [leak] = findLeaks('xxxxx window.__CK__ yyyyy');
    expect(leak?.index).toBe(13);
    expect(leak?.context).toContain('window.__CK__');
  });
});

describe('isForbiddenFile', () => {
  it('rejects source maps anywhere in dist', () => {
    expect(isForbiddenFile('dist/assets/index-abc.js.map')).toBe('source map file');
    expect(isForbiddenFile('dist/assets/index-abc.css.map')).toBe('source map file');
    expect(isForbiddenFile('dist/assets/index-abc.js')).toBeNull();
  });

  it('rejects dev/test-only atlases', () => {
    expect(isForbiddenFile('dist/atlases/debug.png')).toBe('dev/test-only atlas');
    expect(isForbiddenFile('dist\\atlases\\debug.json')).toBe('dev/test-only atlas');
    expect(isForbiddenFile('dist/atlases/khortytsia.png')).toBeNull();
  });
});

describe('checkAtlasIndex', () => {
  it('accepts production entries only', () => {
    expect(checkAtlasIndex('{"version":1,"atlases":[{"name":"a","json":"a.json","debug":false}]}')).toEqual([]);
    expect(checkAtlasIndex('{"version":1,"atlases":[]}')).toEqual([]);
  });

  it('rejects debug entries, malformed entries and bad JSON', () => {
    expect(checkAtlasIndex('{"atlases":[{"name":"debug","json":"debug.json","debug":true}]}')).toHaveLength(1);
    expect(checkAtlasIndex('{"atlases":[{"name":"x"}]}')).toHaveLength(1);
    expect(checkAtlasIndex('{"atlases":{}}')).toEqual(['atlases/index.json has no "atlases" list']);
    expect(checkAtlasIndex('nope')).toEqual(['atlases/index.json is not JSON']);
  });
});

describe('checkIndexHtml', () => {
  const meta = (policy: string): string =>
    `<meta http-equiv="Content-Security-Policy" content="${policy.replaceAll("'", '&#39;')}">`;
  const page = (head: string): string =>
    `<!doctype html><html><head>${head}<script type="module" crossorigin src="/assets/index.js"></script></head></html>`;

  it('accepts exactly the strict policy as Vite writes it', () => {
    expect(checkIndexHtml(page(meta(PROD_CSP)))).toEqual([]);
  });

  it('PROD_CSP locks down every directive the plan lists (+ form-action)', () => {
    expect(PROD_CSP.split('; ')).toEqual([
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ]);
  });

  it('rejects a missing, duplicated or relaxed policy', () => {
    expect(checkIndexHtml(page(''))).toEqual(['expected 1 CSP <meta>, found 0']);
    expect(checkIndexHtml(page(meta(PROD_CSP) + meta(PROD_CSP)))).toEqual(['expected 1 CSP <meta>, found 2']);
    const relaxed = PROD_CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'");
    expect(checkIndexHtml(page(meta(relaxed)))).toEqual([
      `CSP differs from PROD_CSP: ${relaxed}`,
      "index.html mentions an 'unsafe-*' source",
    ]);
  });

  it('rejects inline scripts and styles', () => {
    expect(checkIndexHtml(page(meta(PROD_CSP) + '<script>alert(1)</script><style>a{}</style>'))).toEqual([
      'inline <script> in index.html',
      'inline <style> in index.html',
    ]);
  });
});

describe('entry chunk budget (M2-04)', () => {
  const html =
    '<head><script type="module" crossorigin src="/assets/index-AB12.js"></script>' +
    '<link rel="modulepreload" crossorigin href="/assets/vendor-CD34.js"><link rel="stylesheet" href="/assets/i.css"></head>';

  it('finds the entry script and its modulepreloads (what loads before the first paint)', () => {
    expect(entryScripts(html)).toEqual(['assets/index-AB12.js', 'assets/vendor-CD34.js']);
  });

  it('reads a build with a sub-path base (the web demo) as the root build', () => {
    const demo = html.replaceAll('="/', '="/Cossack-Kin/play/');
    expect(entryScripts(withoutBase(demo, '/Cossack-Kin/play/'))).toEqual(entryScripts(html));
    expect(entryScripts(withoutBase(demo, '/'))).not.toEqual(entryScripts(html));
  });

  it("accepts ' quotes and ./ or / prefixes, ignores other links and inline scripts", () => {
    const other =
      "<script type='module' src='./assets/a.js'></script><link rel='modulepreload' href='assets/b.js'>" +
      '<link rel="preload" href="/assets/c.js"><script>1</script>';
    expect(entryScripts(other)).toEqual(['assets/a.js', 'assets/b.js']);
  });

  it('budgets the sum of the start scripts in raw bytes', () => {
    const sizes = (a: number, b: number) => (path: string) => (path.includes('index') ? a : b);
    expect(checkEntryChunks(html, sizes(250_000, 250_000))).toEqual([]);
    expect(checkEntryChunks(html, sizes(250_000, 250_001))).toEqual([
      'start chunks (assets/index-AB12.js, assets/vendor-CD34.js) are 500001 bytes > 500000 (lazy-load the rest, M2-04)',
    ]);
  });

  it('holds the start scripts to a given budget (check:dist passes the M4.5 prod ceiling)', () => {
    const sizes = (a: number, b: number) => (path: string) => (path.includes('index') ? a : b);
    expect(checkEntryChunks(html, sizes(400_000, 91_000), PROD_START_CEILING_BYTES)).toEqual([]);
    expect(checkEntryChunks(html, sizes(400_000, 91_001), PROD_START_CEILING_BYTES)).toEqual([
      'start chunks (assets/index-AB12.js, assets/vendor-CD34.js) are 491001 bytes > 491000 (lazy-load the rest, M2-04)',
    ]);
  });

  it('fails when the entry script is missing from index.html or from dist/', () => {
    expect(checkEntryChunks('<head></head>', () => 1)).toEqual(['index.html has no entry <script src>']);
    expect(checkEntryChunks(html, () => undefined)).toEqual([
      'start chunk assets/index-AB12.js is missing',
      'start chunk assets/vendor-CD34.js is missing',
    ]);
  });
});

describe('start shape (M5-02: one start chunk, one sheet)', () => {
  const head = (...tags: string[]): string => `<head>${tags.join('')}</head>`;
  const entry = '<script type="module" crossorigin src="/assets/index-AB12.js"></script>';
  const runtime = '<link rel="modulepreload" crossorigin href="/assets/rolldown-runtime-XK9.js">';
  const debug = '<link rel="modulepreload" crossorigin href="/assets/__debug-Q1w.js">';
  const sheet = (name: string): string => `<link rel="stylesheet" crossorigin href="/assets/${name}.css">`;

  it('passes the entry, the bundler runtime and one stylesheet', () => {
    expect(checkStartShape(head(entry, runtime, sheet('index-7s')), { debug: false })).toEqual([]);
    expect(checkStartShape(head(entry, sheet('index-7s')), { debug: false })).toEqual([]);
  });

  it('fails on a second stylesheet: a split-out sheet linked before index.css changes the cascade', () => {
    expect(checkStartShape(head(entry, runtime, sheet('FrameArt-D1'), sheet('index-7s')), { debug: false })).toEqual([
      'index.html links 2 stylesheets (assets/FrameArt-D1.css, assets/index-7s.css); expected 1 — keep START_CHUNK',
    ]);
    expect(checkStartShape(head(entry, runtime), { debug: false })).toEqual([
      'index.html links 0 stylesheets (); expected 1 — keep START_CHUNK',
    ]);
  });

  it('fails on any other start script: Rolldown split start code out of the entry', () => {
    const split = '<link rel="modulepreload" crossorigin href="/assets/FrameArt-B2.js">';
    expect(checkStartShape(head(entry, runtime, split, sheet('index-7s')), { debug: false })).toEqual([
      'unexpected start script assets/FrameArt-B2.js (only the entry, the bundler runtime and, in debug builds, __debug) — keep START_CHUNK',
    ]);
  });

  it('a __debug start script only in a debug build; the entry must be there', () => {
    expect(checkStartShape(head(entry, runtime, debug, sheet('index-7s')), { debug: true })).toEqual([]);
    expect(checkStartShape(head(entry, runtime, debug, sheet('index-7s')), { debug: false })).toEqual([
      'unexpected start script assets/__debug-Q1w.js (only the entry, the bundler runtime and, in debug builds, __debug) — keep START_CHUNK',
    ]);
    expect(checkStartShape(head(runtime, sheet('index-7s')), { debug: false })).toEqual([
      'index.html has no entry script assets/index-<hash>.js',
    ]);
  });
});

describe('save chunks (ADR 023: the gate is budgeted, both have fixed names)', () => {
  const files = [
    'assets/index-a1.js',
    'assets/save-gate-b2.js',
    'assets/save-migrations-c3.js',
    'assets/shared-d4.js',
    'assets/x-e5.js',
  ];
  const sized = (gate: number) => (path: string) => (path.includes('save-gate') ? gate : 1000);

  it('one gate chunk within its ceiling and one migrations chunk pass', () => {
    expect(checkSaveChunks(files, sized(SAVE_GATE_CEILING_BYTES))).toEqual([]);
  });

  it('a gate over its ceiling fails', () => {
    expect(checkSaveChunks(files, sized(SAVE_GATE_CEILING_BYTES + 1))).toEqual([
      `save-gate chunk assets/save-gate-b2.js is ${String(SAVE_GATE_CEILING_BYTES + 1)} bytes > ${String(SAVE_GATE_CEILING_BYTES)} (ADR 023)`,
    ]);
  });

  it('what the gate shares has a ceiling of its own', () => {
    const shared = (size: number) => (path: string) => (path.includes('shared') ? size : 1);
    expect(checkSaveChunks(files, shared(SHARED_CHUNK_CEILING_BYTES))).toEqual([]);
    expect(checkSaveChunks(files, shared(SHARED_CHUNK_CEILING_BYTES + 1))).toHaveLength(1);
  });

  it('a missing or doubled chunk fails (the groups in vite.config were lost)', () => {
    expect(checkSaveChunks(['assets/index-a1.js', 'assets/save-gate-b2.js'], sized(1))).toEqual([
      'expected 1 save-migrations chunk, found 0 (vite.config SAVE_MIGRATIONS_CHUNK)',
      'expected 1 shared chunk, found 0 (vite.config SHARED_CHUNK)',
    ]);
    expect(checkSaveChunks([...files, 'assets/save-gate-e5.js'], sized(1))).toEqual([
      'expected 1 save-gate chunk, found 2 (vite.config SAVE_GATE_CHUNK)',
    ]);
  });
});

describe('checkBootGraph (ADR 023, M6-15)', () => {
  const html = '<script type="module" src="/assets/index-a1.js"></script>';
  /** A dist where every boot chunk stands, and the given scripts. */
  const dist = (over: Readonly<Record<string, string>> = {}) => {
    const code: Record<string, string> = { 'assets/index-a1.js': 'import"./rolldown-runtime-r.js";start()' };
    for (const name of BOOT_CHUNKS) code[`assets/${name}-x1.js`] = 'import{t as e}from"./index-a1.js";e()';
    Object.assign(code, over);
    return checkBootGraph(html, Object.keys(code), (p) => code[p]);
  };

  it('a boot that reaches no save chunk passes; an import() of one is no boot fetch', () => {
    expect(dist({ 'assets/index-a1.js': 'e(()=>import("./save-gate-b2.js"))' })).toEqual([]);
  });

  it('a save chunk behind a chunk fetched at boot fails, with the way there', () => {
    const problems = dist({
      'assets/Raids-x1.js': 'import{t}from"./index-a1.js";import{n as r}from"./ads-c3.js";r()',
      'assets/ads-c3.js': 'import"./index-a1.js";import{a as o}from"./save-gate-b2.js";o()',
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('assets/Raids-x1.js → assets/ads-c3.js → assets/save-gate-b2.js');
    expect(dist({ 'assets/index-a1.js': 'import"./save-migrations-d4.js";' })).toHaveLength(1);
  });

  it('chunks that import each other end; a boot chunk that is gone is said', () => {
    expect(
      dist({ 'assets/Guests-x1.js': 'import"./render-x1.js"', 'assets/render-x1.js': 'import"./Guests-x1.js"' }),
    ).toEqual([]);
    expect(checkBootGraph(html, ['assets/index-a1.js'], () => '')).toHaveLength(BOOT_CHUNKS.length);
  });

  it('every chunk of a boot chunk’s name is walked, not the first alone', () => {
    const problems = dist({ 'assets/Raids-x2.js': 'import"./save-gate-b2.js";' });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('assets/Raids-x2.js → assets/save-gate-b2.js');
  });

  it('bootReach: what a fresh boot may fetch — the entry, the boot chunks and all they import', () => {
    const code: Record<string, string> = {
      'assets/index-a1.js': 'import"./rolldown-runtime-r.js";e(()=>import("./late-l1.js"))',
      'assets/render-x1.js': 'import"./pixi-p1.js";',
    };
    const { trails, missing } = bootReach(html, Object.keys(code), (p) => code[p]);
    expect([...trails.keys()].sort()).toEqual([
      'assets/index-a1.js',
      'assets/pixi-p1.js',
      'assets/render-x1.js',
      'assets/rolldown-runtime-r.js',
    ]);
    expect(missing).toEqual(BOOT_CHUNKS.filter((n) => n !== 'render'));
  });

  it('it reads every static form the bundler writes', () => {
    expect(
      staticImports('import{a as b}from"./x-1.js";import"./y-2.js";export{c}from"./z-3.js";import(`./lazy-4.js`)'),
    ).toEqual(['assets/x-1.js', 'assets/y-2.js', 'assets/z-3.js']);
  });
});

describe('nativeInStart (ADR 021, M8-07)', () => {
  it.each([
    ['Capacitor plugin registry', 'let e=registerPlugin(`AdMob`,{web:()=>null})'],
    ['Capacitor HTTP plugin', 'var t=n(`CapacitorHttp`,{web:()=>new r})'],
    ['AdMob reward event', 'e.addListener(`onRewardedVideoAdReward`,t)'],
    ['AdMob plugin name (M8-11: its back-reference was a control byte)', 'var t=n("AdMob",{})'],
    ['local notifications plugin (M6-12)', 'let t=n(`LocalNotifications`,{web:()=>null})'],
    ['local notifications adapter (M6-12)', 'schedule({notifications:[{id:1,isExactNotification:!1}]})'],
    ['app plugin (M9-04)', 'e.toggleBackButtonHandler({enabled:!1})'],
    ['filesystem plugin (M9-04)', 'let e=t(`Filesystem`,{web:()=>null})'],
    ['share plugin (M9-04)', 'let e=t(`Share`,{web:()=>null})'],
    ['preferences plugin (M9-03)', 'let e=t(`Preferences`,{web:()=>null})'],
    ['cdv-purchase namespace', 'var CdvPurchase;(function(e){e.store=1})(CdvPurchase||={})'],
    ['cdv-purchase native plugin', 'let t=n(`PurchasePlugin`)'],
    ['the purchase protocol', 'e.run((t,n)=>r(t,{type:`grantPurchase`,productId:i},n),a())'],
  ])('%s is found', (_name, text) => {
    expect(nativeInStart(text)).not.toEqual([]);
  });

  it('the start-side native check is no Capacitor code', () => {
    expect(
      nativeInStart('var ah=()=>globalThis.Capacitor,oh=e=>e?.isNativePlatform?.()===!0;import(`./admobNative-x.js`)'),
    ).toEqual([]);
  });
});

describe('findLeaks in a start script (M8-07 review)', () => {
  it('an empty URLSearchParams is a leak in a start script, not in a lazy chunk', () => {
    const text = 'let t=new URLSearchParams;t.set(n,r)';
    expect(findLeaks(text)).toEqual([]);
    expect(findLeaks(text, { start: true }).map((l) => l.what)).toEqual(['URL query object in a start chunk']);
  });
});

describe('releaseLeaks: a release carries no test-ads opt-in (M8-07 re-review)', () => {
  it('the VITE_ADMOB_TEST=1 marker is a release leak', () => {
    expect(releaseLeaks('console.warn(`__CK_ADS_TEST__: Google test ads`)')).toEqual([
      `test-ads opt-in marker ${TEST_ADS_MARKER}`,
    ]);
  });

  it('the TODO(owner) privacy-policy placeholder is a release leak (M8-17b)', () => {
    expect(releaseLeaks('href:`https://privacy-policy.invalid/__CK_POLICY_TODO__`')).toEqual([
      `placeholder privacy-policy URL ${POLICY_TODO_MARKER}`,
    ]);
    expect(releaseLeaks('href:`https://example.org/privacy`')).toEqual([]);
  });

  it('the release markers stay in sync: the app (links.ts, admobNative.ts) and the Android release tasks (build.gradle)', () => {
    expect(POLICY_PLACEHOLDER_MARKER).toBe(POLICY_TODO_MARKER);
    expect(PRIVACY_POLICY_URL.includes(POLICY_TODO_MARKER) === releaseLeaks(PRIVACY_POLICY_URL).length > 0).toBe(true);
    expect(readFileSync('src/platform/admobNative.ts', 'utf8')).toContain(`'${TEST_ADS_MARKER}:`);
    const gradle = readFileSync('android/app/build.gradle', 'utf8');
    expect(gradle).toContain(`it.text.contains('${TEST_ADS_MARKER}')`);
    expect(gradle).toContain(`it.text.contains('${POLICY_TODO_MARKER}')`);
    // An empty synced tree would pass both scans: the release tasks refuse it first.
    expect(gradle).toContain("new File(web, 'index.html').isFile()");
  });

  it('a chunk without the opt-in is clean', () => {
    expect(releaseLeaks('var ke=`ca-app-pub-3940256099942544/5224354917`;window.__CK__')).toEqual([]);
  });
});

describe('audio (ADR 025, M7-03): Web Audio never in the start, one lazy chunk within its ceiling', () => {
  it.each([
    ['the live context', 'let t=new AudioContext;'],
    ['the webkit context', 'new webkitAudioContext()'],
    ['the limiter', 'let n=e.createDynamicsCompressor();'],
  ])('%s in a start script is found', (_name, text) => {
    expect(audioInStart(text)).not.toEqual([]);
  });

  it('the gesture loader is no Web Audio code', () => {
    expect(audioInStart('function Rm(e,t=()=>H(()=>import(`./audio-A1.js`),[])){let r=!1}')).toEqual([]);
  });

  const sized = (n: number) => () => n;
  const files = ['assets/index-a1.js', 'assets/audio-c3.js'];

  it('one audio chunk within its ceiling passes; over it fails', () => {
    expect(checkAudioChunk(files, sized(AUDIO_CHUNK_CEILING_BYTES))).toEqual([]);
    expect(checkAudioChunk(files, sized(AUDIO_CHUNK_CEILING_BYTES + 1))).toEqual([
      `audio chunk assets/audio-c3.js is ${String(AUDIO_CHUNK_CEILING_BYTES + 1)} bytes > ${String(AUDIO_CHUNK_CEILING_BYTES)} (ADR 025)`,
    ]);
  });

  it('each song chunk exists once within its own ceiling (M7-05, M7-07)', () => {
    const { khortytsia: k, 'velykyi-luh': l } = SONG_CHUNK_CEILING_BYTES;
    // The land-2 layout chunk (`velykyi-luh.layout-…`) is not the song.
    const withSongs = [
      ...files,
      'assets/khortytsia-e5.js',
      'assets/velykyi-luh-f6.js',
      'assets/velykyi-luh.layout-a7.js',
    ];
    const sizes = (kb: number, lb: number) => (p: string) => (p.includes('khortytsia') ? kb : lb);
    expect(checkSongChunks(withSongs, sizes(k, l))).toEqual([]);
    expect(checkSongChunks(withSongs, sizes(k + 1, l + 1))).toEqual([
      `song chunk assets/khortytsia-e5.js is ${String(k + 1)} bytes > ${String(k)} (ADR 025)`,
      `song chunk assets/velykyi-luh-f6.js is ${String(l + 1)} bytes > ${String(l)} (ADR 025)`,
    ]);
    expect(checkSongChunks(files, sized(1))).toEqual([
      'expected 1 song chunk khortytsia, found 0 (src/audio/songs/khortytsia.ts)',
      'expected 1 song chunk velykyi-luh, found 0 (src/audio/songs/velykyi-luh.ts)',
    ]);
  });

  it('a missing or doubled audio chunk fails (the entry src/audio/audio.ts was renamed or split)', () => {
    expect(checkAudioChunk(['assets/index-a1.js'], sized(1))).toEqual([
      'expected 1 audio chunk, found 0 (entry src/audio/audio.ts)',
    ]);
    expect(checkAudioChunk([...files, 'assets/audio-d4.js'], sized(1))).toEqual([
      'expected 1 audio chunk, found 2 (entry src/audio/audio.ts)',
    ]);
  });
});

describe('two-word __CK_ markers are release checks, not debug leaks', () => {
  it('the privacy placeholder and the test-ads marker pass findLeaks', () => {
    expect(findLeaks('href:`https://privacy-policy.invalid/__CK_POLICY_TODO__`')).toEqual([]);
    expect(findLeaks('console.warn(`__CK_ADS_TEST__: Google test ads`)')).toEqual([]);
  });

  it('the Page Lifecycle `freeze` event is no debug param; a `freeze` key read still is', () => {
    expect(findLeaks('t.addEventListener(`freeze`,i),t.removeEventListener("freeze",i)')).toEqual([]);
    expect(findLeaks('x.get(`freeze`);t.addEventListener(`freeze`,i)').map((l) => l.what)).toEqual([
      'debug param key "freeze"',
    ]);
  });

  it('OfflineAudioContext (the dev/test render hook) is not the live context', () => {
    expect(audioInStart('let r=new OfflineAudioContext(2,n,48e3)')).toEqual([]);
  });
});

describe('the web demo page (demo/index.html)', () => {
  const html = readFileSync('demo/index.html', 'utf8');

  it('keeps its strict CSP and has no inline script or style (check:dist scans only the game under it)', () => {
    const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html)?.[1];
    expect(csp).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; frame-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'",
    );
    expect(html).not.toMatch(/<style|\sstyle=|\son\w+=|<script(?![^>]*\ssrc=)/i);
  });
});
