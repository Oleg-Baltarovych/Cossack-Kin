// Atlas loading lifecycle (M2-09 review): a partial load never leaks the sheets that did load.
import { describe, expect, it, vi } from 'vitest';
import { createSheetCache, loadSheets, pixiAtlases, type SheetLoader } from '../../../src/render/atlases.ts';

function fakeLoader(failing: ReadonlySet<string>): SheetLoader<string> & { loaded: Set<string> } {
  const loaded = new Set<string>();
  return {
    loaded,
    load: (url) => {
      if (failing.has(url)) return Promise.reject(new Error(`404 ${url}`));
      loaded.add(url);
      return Promise.resolve(`sheet:${url}`);
    },
    unload: (url) => {
      loaded.delete(url);
      return Promise.resolve();
    },
  };
}
const URLS = new Map([
  ['khortytsia', 'a/khortytsia.json'],
  ['people', 'a/people.json'],
  ['sky', 'a/sky.json'],
]);

describe('loadSheets', () => {
  it('returns every sheet by name when all load', async () => {
    const loader = fakeLoader(new Set());
    const sheets = await loadSheets(URLS, loader);
    expect([...sheets]).toEqual([
      ['khortytsia', 'sheet:a/khortytsia.json'],
      ['people', 'sheet:a/people.json'],
      ['sky', 'sheet:a/sky.json'],
    ]);
    expect(loader.loaded.size).toBe(3);
  });

  it('unloads the sheets that loaded and rethrows when one fails', async () => {
    const loader = fakeLoader(new Set(['a/people.json']));
    await expect(loadSheets(URLS, loader)).rejects.toThrow('404 a/people.json');
    expect(loader.loaded.size).toBe(0);
  });
});

// M5-14 review: lands share atlases and a land change can overlap two worlds (one torn down or aborted while the next
// loads). A sheet is unloaded only when no world holds it, and a load never starts while an unload is in flight.
describe('createSheetCache', () => {
  function fakeAssets() {
    const log: string[] = [];
    let finishUnload: () => void = () => undefined;
    return {
      log,
      finishUnload: () => {
        finishUnload();
      },
      assets: {
        load: (url: string) => {
          log.push(`load ${url}`);
          return Promise.resolve(`sheet:${url}`);
        },
        unload: (urls: readonly string[]) => {
          log.push(`unload ${urls.join(',')}`);
          return new Promise<void>((resolve) => {
            finishUnload = () => {
              log.push('unloaded');
              resolve();
            };
          });
        },
      },
    };
  }

  it('keeps a sheet another world still holds; unloads only the ones nobody holds', async () => {
    const f = fakeAssets();
    const cache = createSheetCache(f.assets);
    const land1 = await loadSheets(
      new Map([
        ['k', 'k.json'],
        ['p', 'p.json'],
      ]),
      cache,
    );
    const land2 = await loadSheets(
      new Map([
        ['l', 'l.json'],
        ['k', 'k.json'],
      ]),
      cache,
    );
    expect([land1.size, land2.size]).toEqual([2, 2]);
    const done = cache.release(['k.json', 'p.json']);
    await vi.waitFor(() => {
      expect(f.log.at(-1)).toBe('unload p.json');
    });
    f.finishUnload();
    await done;
    expect(cache.held()).toEqual(['k.json', 'l.json']);
  });

  it('a load waits for the unload in flight (Pixi would hand back a sheet being destroyed)', async () => {
    const f = fakeAssets();
    const cache = createSheetCache(f.assets);
    await cache.load('k.json');
    void cache.release(['k.json']);
    const next = cache.load('k.json');
    await vi.waitFor(() => {
      expect(f.log).toEqual(['load k.json', 'unload k.json']);
    });
    f.finishUnload();
    await expect(next).resolves.toBe('sheet:k.json');
    expect(f.log).toEqual(['load k.json', 'unload k.json', 'unloaded', 'load k.json']);
  });

  it('a load under way holds its sheet: a release elsewhere does not unload it', async () => {
    const f = fakeAssets();
    const cache = createSheetCache(f.assets);
    await cache.load('k.json');
    const second = cache.load('k.json');
    void cache.release(['k.json']);
    await second;
    expect(f.log).toEqual(['load k.json', 'load k.json']);
    expect(cache.held()).toEqual(['k.json']);
  });
});

// M3-11 (M3-10 follow-up): the DOM-only atlases (`ui` icons, the raid `map`) never reach Pixi — only the world's own
// atlases and, in a dev/test build, the debug ones.
describe('pixiAtlases', () => {
  const index = {
    version: 1,
    atlases: ['debug', 'khortytsia', 'map', 'people', 'sky', 'ui'].map((name) => ({
      name,
      json: `${name}.json`,
      debug: name === 'debug',
    })),
  };

  it('loads only the world atlases (and debug ones in a debug build)', () => {
    expect(pixiAtlases(index, true).map((e) => e.name)).toEqual(['debug', 'khortytsia', 'people', 'sky']);
    expect(pixiAtlases(index, false).map((e) => e.name)).toEqual(['khortytsia', 'people', 'sky']);
  });

  it('still refuses a malformed index', () => {
    expect(() => pixiAtlases({ atlases: [{ name: 'sky', json: '../x.json', debug: false }] }, false)).toThrow(
      /bad entry 0/,
    );
    expect(() => pixiAtlases({}, false)).toThrow(/missing "atlases"/);
  });
});
