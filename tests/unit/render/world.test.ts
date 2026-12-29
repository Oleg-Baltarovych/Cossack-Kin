// A land's world (plan M5-14): the layout and the atlases each land's world starts with.
import { describe, expect, it } from 'vitest';
import { LANDS } from '../../../src/content/lands.ts';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { WORLD_ATLASES } from '../../../src/render/atlases.ts';
import { buildWorld, worldOf, type LandWorld } from '../../../src/render/world.ts';

describe('worldOf (M5-14)', () => {
  it('land 1 keeps its layout and exactly the shared atlas list (the cherries in a sheet of their own, M6-14)', async () => {
    const w = await worldOf('khortytsia');
    expect(w.layout).toBe(KHORTYTSIA_WORLD);
    expect(w.atlases).toEqual(['khortytsia', 'people', 'sky', 'orchard', 'meta']);
    expect(w.atlases).not.toContain('velykyi-luh');
  });

  it('land 2 loads its own layout and atlas, plus the shared world atlases', async () => {
    const w = await worldOf('velykyi-luh');
    expect(w.land).toBe('velykyi-luh');
    expect(w.layout).toBe(LUH_WORLD);
    expect(w.atlases[0]).toBe('velykyi-luh');
    for (const a of WORLD_ATLASES) expect(w.atlases).toContain(a);
  });

  it('every land has its own world', async () => {
    for (const land of LANDS) expect((await worldOf(land.id)).land).toBe(land.id);
  });
});

describe('buildWorld (M5-14 review: no orphan app on fast land changes)', () => {
  function fakeApps() {
    const live = new Set<string>();
    let n = 0;
    return {
      live,
      create: async (w: LandWorld) => {
        await Promise.resolve();
        const id = `${w.land}#${String(++n)}`;
        live.add(id);
        return { id, destroy: () => live.delete(id) };
      },
    };
  }

  it('A → B → A in quick succession leaves exactly the last world', async () => {
    const f = fakeApps();
    const starts = (['khortytsia', 'velykyi-luh', 'khortytsia'] as const).map((land) => {
      const abort = new AbortController();
      return { abort, app: buildWorld(land, f.create, abort.signal) };
    });
    // Each land change aborts the start before it (useWorld's cleanup).
    starts[0]?.abort.abort();
    starts[1]?.abort.abort();
    const apps = await Promise.all(starts.map((s) => s.app));
    expect(apps.map((a) => a?.id ?? null)).toEqual([null, null, 'khortytsia#1']);
    expect([...f.live]).toEqual(['khortytsia#1']);
  });

  it('an abort while the app is being made destroys it', async () => {
    const f = fakeApps();
    const abort = new AbortController();
    const app = buildWorld(
      'velykyi-luh',
      async (w) => {
        const a = await f.create(w);
        abort.abort();
        return a;
      },
      abort.signal,
    );
    expect(await app).toBeNull();
    expect(f.live.size).toBe(0);
  });
});
