// A land's world (plan M5-14): the layout and the atlases each land's world starts with.
import { describe, expect, it } from 'vitest';
import { LANDS } from '../../../src/content/lands.ts';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { WORLD_ATLASES } from '../../../src/render/atlases.ts';
import { worldOf } from '../../../src/render/world.ts';

describe('worldOf (M5-14)', () => {
  it('land 1 keeps its layout and exactly its old atlas list (its frames byte for byte)', async () => {
    const w = await worldOf('khortytsia');
    expect(w.layout).toBe(KHORTYTSIA_WORLD);
    expect(w.atlases).toEqual(WORLD_ATLASES);
    expect(w.atlases).not.toContain('velykyi-luh');
  });

  it('land 2 loads its own layout and atlas, plus the shared world atlases', async () => {
    const w = await worldOf('velykyi-luh');
    expect(w.land).toBe('velykyi-luh');
    expect(w.layout).toBe(LUH_WORLD);
    expect(w.atlases[0]).toBe('velykyi-luh');
    for (const a of WORLD_ATLASES) expect(w.atlases).toContain(a);
  });

  it('every land has a world', async () => {
    for (const land of LANDS) expect((await worldOf(land.id)).layout.width).toBeGreaterThan(0);
  });
});
