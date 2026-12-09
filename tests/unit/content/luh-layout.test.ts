// Великий Луг's world (plan M5-14): every frame the land-2 layout draws exists in the atlases the land loads, the
// graph and agents are valid, the plots map onto land-2 and Sich buildings, the nets stand on the water.
import { describe, expect, it } from 'vitest';
import { AGENT_BUDGET } from '../../../src/content/agents.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { NETS, VELYKYI_LUH } from '../../../src/content/villages/velykyi-luh.ts';
import {
  GROUND_TILE,
  KHORTYTSIA_WORLD,
  tierRuns,
  type GroundSegment,
  type GroundTile,
  type WorldLayout,
  type Prop,
  type TierPart,
} from '../../../src/content/villages/khortytsia.layout.ts';
import {
  LUH_FARM,
  LUH_NETS,
  LUH_RIVER_ROWS,
  LUH_SICH,
  LUH_SUBURB,
  LUH_WORLD,
} from '../../../src/content/villages/velykyi-luh.layout.ts';
import { createAgents } from '../../../src/render/agents/sim.ts';
import { WATERS } from '../../../src/render/settings.ts';
import { tileFrame } from '../../../src/render/layers/Ground.ts';
import { LAND_ATLASES } from '../../../src/render/world.ts';
import { frameNames } from '../../../tools/lib/sprites/atlas.ts';
import { loadGenerators } from '../../../tools/lib/sprites/load.ts';

const LOADED = new Set<string>(LAND_ATLASES['velykyi-luh']);
const FRAMES: ReadonlySet<string> = new Set(
  (await loadGenerators()).filter((g) => LOADED.has(g.atlas)).flatMap(frameNames),
);

const ownFrames = (p: Pick<TierPart, 'sprite' | 'animate' | 'shadow'>): string[] => {
  const n = p.animate?.kind === 'cycle' ? p.animate.frames : 1;
  const own = Array.from({ length: n }, (_, f) => `${p.sprite}/idle/${String(f).padStart(2, '0')}`);
  return p.shadow === false ? own : [...own, `${p.sprite}@shadow/idle/00`];
};
const missing = (names: readonly string[]): string[] => names.filter((n) => !FRAMES.has(n));

/** Water and shore tiles: a run of them must not stop on a vertical cut at a zone seam. */
const CAPPED: ReadonlySet<GroundTile> = new Set(['protoka', 'island-shore']);

/**
 * Rows of `world` that end inside the world where the next (or previous) zone does not carry them on, without a cap
 * there — or whose cap has no flood look while the row floods (a channel, or a row with a flood overlay).
 */
function rowsWithoutCaps(world: WorldLayout): string[] {
  const out: string[] = [];
  const segs = world.segments;
  segs.forEach((seg, i) => {
    for (const row of seg.rows) {
      if (!CAPPED.has(row.tile) && !row.flood) continue;
      const floods = row.tile === 'protoka' || row.flood !== undefined;
      const same = (other: GroundSegment | undefined): boolean => {
        const r = other?.rows.find((o) => o.top === row.top);
        return r !== undefined && r.tile === row.tile && (r.flood !== undefined) === (row.flood !== undefined);
      };
      const check = (side: 'head' | 'end', inside: boolean, next: GroundSegment | undefined): void => {
        if (!inside || same(next)) return;
        const cap = row[side];
        if (!cap || (floods && !cap.flood)) out.push(`x ${String(seg.x0)} row ${String(row.top)}: ${side}`);
      };
      check('head', seg.x0 > 0, segs[i - 1]);
      check('end', seg.x1 < world.width, segs[i + 1]);
    }
  });
  return out;
}

describe('velykyi-luh world layout (M5-14)', () => {
  it('has the land-1 geometry: same zones and the same walkable graph shape', () => {
    expect(LUH_WORLD.width).toBe(KHORTYTSIA_WORLD.width);
    expect(LUH_WORLD.zones.map((z) => [z.id, z.x0, z.x1])).toEqual(
      KHORTYTSIA_WORLD.zones.map((z) => [z.id, z.x0, z.x1]),
    );
    expect(LUH_WORLD.paths.nodes.map((n) => n.id)).toEqual(KHORTYTSIA_WORLD.paths.nodes.map((n) => n.id));
  });

  it('ground rows of every zone are contiguous whole tiles', () => {
    for (const scene of [LUH_FARM, LUH_SUBURB, LUH_SICH]) {
      let top = 0;
      for (const row of scene.rows) {
        expect(row.top).toBe(top);
        expect(row.h % GROUND_TILE.h).toBe(0);
        top += row.h;
      }
    }
  });

  it('every prop, decal and tier part is drawn from a frame the land loads', () => {
    const props = LUH_WORLD.props.flatMap((p: Prop) => ownFrames(p));
    expect(missing(props)).toEqual([]);
    expect(missing(LUH_WORLD.decals.map((d) => `${d.sprite}/idle/00`))).toEqual([]);
    const parts = LUH_WORLD.tierSprites.flatMap((t) => tierRuns(t).flatMap((r) => r.parts.flatMap(ownFrames)));
    expect(missing(parts)).toEqual([]);
  });

  it('every ground tile resolves at every water level', () => {
    const tiles = new Set(
      LUH_WORLD.segments.flatMap((s) =>
        s.rows.flatMap((r) =>
          [r.tile, r.flood, r.alt, ...[r.head, r.end].flatMap((c) => [c?.tile, c?.dry, c?.flood])].filter(
            (t): t is GroundTile => t !== undefined,
          ),
        ),
      ),
    );
    for (const water of WATERS)
      for (const tile of tiles)
        for (let col = 0; col < 4; col++)
          expect(FRAMES.has(tileFrame(tile, col, 0, water)), `${tile} ${water}`).toBe(true);
  });

  it('a water or shore row that ends inside the world ends on a cap, its flood too (M5-14 re-review)', () => {
    expect(rowsWithoutCaps(LUH_WORLD)).toEqual([]);
    // The check bites: the suburb's channel without its end cap is reported.
    const [farm, suburb, sich] = LUH_WORLD.segments;
    if (!farm || !suburb || !sich) throw new Error('three zones');
    const bare = {
      ...suburb,
      rows: suburb.rows.map(({ end, ...r }) => (r.tile === 'protoka' ? r : { ...r, ...(end ? { end } : {}) })),
    };
    expect(rowsWithoutCaps({ ...LUH_WORLD, segments: [farm, bare, sich] })).toEqual(['x 768 row 32: end']);
  });

  it('plots and graph buildings are land-2 or Sich buildings', () => {
    const ids = new Set<string>([...VELYKYI_LUH.buildings.map((b) => b.id), ...SICH_BUILDINGS.map((b) => b.id)]);
    for (const t of LUH_WORLD.tierSprites) expect(ids.has(t.building), t.building).toBe(true);
    for (const n of LUH_WORLD.paths.nodes) if (n.building) expect(ids.has(n.building), n.id).toBe(true);
    for (const b of VELYKYI_LUH.buildings)
      expect(
        LUH_WORLD.tierSprites.some((t) => t.building === b.id),
        b.id,
      ).toBe(true);
  });

  it('builds its agents on its graph without a broken spawn', () => {
    const pool = createAgents(LUH_WORLD.paths, LUH_WORLD.agents, AGENT_BUDGET, 1, undefined, LUH_WORLD.raid);
    expect(pool.agents.length).toBeGreaterThan(0);
  });

  it('one stake per net, on the channel in the farm', () => {
    const river = LUH_WORLD.river;
    expect(river).not.toBeNull();
    const farm = LUH_WORLD.zones[0];
    for (const n of LUH_NETS) {
      expect(n.x).toBeGreaterThanOrEqual(farm?.x0 ?? 0);
      expect(n.x).toBeLessThan(farm?.x1 ?? 0);
    }
    // One stake per net the land can ever open (a slot past them would have nowhere to be drawn).
    expect(LUH_NETS).toHaveLength(NETS.maxNets);
    expect(river?.rows).toBe(LUH_RIVER_ROWS);
  });
});
