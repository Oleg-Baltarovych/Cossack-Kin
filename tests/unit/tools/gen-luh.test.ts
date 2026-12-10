// Land 2's world pieces (plan M5-11, SPEC §3.7, ART-BIBLE §4): the `velykyi-luh` atlas stays inside the prop budget,
// carries one variant per water level of the content, its tiles meet the meadow and stack, and its shimmer moves only
// the water.
import { describe, expect, it } from 'vitest';
import flood from '../../../assets-src/gen/velykyi-luh/flood/index.ts';
import luhBank, { WATERLINE } from '../../../assets-src/gen/velykyi-luh/luh-bank/index.ts';
import luhGround from '../../../assets-src/gen/velykyi-luh/luh-ground/index.ts';
import luhWillow, { LUH_WILLOW_GROUND } from '../../../assets-src/gen/velykyi-luh/luh-willow/index.ts';
import plavni, { PLAVNI_GROUND } from '../../../assets-src/gen/velykyi-luh/plavni/index.ts';
import protoka from '../../../assets-src/gen/velykyi-luh/protoka/index.ts';
import protokaEnd from '../../../assets-src/gen/velykyi-luh/protoka-end/index.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { LUH_BUILDING_IDS, WATER } from '../../../src/content/villages/velykyi-luh.ts';
import { renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadGenerators, loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palette = loadSpritePalettes().forAtlas('velykyi-luh');

function frames(gen: SpriteGenerator): Map<string, FrameImage> {
  const problems: string[] = [];
  const out = renderGenerator(gen, palette, problems);
  expect(problems).toEqual([]);
  return new Map(out.map((f) => [f.name, f]));
}
const frame = (gen: SpriteGenerator, name: string): FrameImage => {
  const f = frames(gen).get(name);
  if (!f) throw new Error(`no frame ${name}`);
  return f;
};
/** Ramp of px (x, y), `null` when transparent. */
function rampAt(f: FrameImage, x: number, y: number): string | null {
  const i = (y * f.image.width + x) * 4;
  if ((f.image.data[i + 3] ?? 0) === 0) return null;
  const rgb = ((f.image.data[i] ?? 0) << 16) | ((f.image.data[i + 1] ?? 0) << 8) | (f.image.data[i + 2] ?? 0);
  return palette.colors.get(rgb)?.ramp ?? 'off-palette';
}
const opaque = (f: FrameImage): boolean => f.image.data.every((v, i) => i % 4 !== 3 || v === 255);

describe('velykyi-luh atlas (M5-11)', () => {
  it('every world piece and add-on keeps the prop/tile budget: ≤ 16 colours from ≤ 4 ramps (buildings: gen-luh-buildings)', async () => {
    const over: string[] = [];
    const all = await loadGenerators();
    // Buildings and the island's Sich (land-1 Sich generators in land 2's material, M5-13) keep the building budget:
    // gen-luh-buildings, gen-luh-sich.
    const land1 = new Set(all.filter((g) => g.atlas === 'khortytsia').map((g) => g.id));
    const buildings: readonly string[] = [...LUH_BUILDING_IDS, 'koshi'];
    const sich = (id: string): boolean => id.startsWith('luh-') && land1.has(id.slice(4));
    for (const gen of all.filter((g) => g.atlas === 'velykyi-luh' && !buildings.includes(g.id) && !sich(g.id))) {
      for (const f of frames(gen).values()) {
        if (f.name.includes('@')) continue;
        const s = colorStats(f.image, palette);
        if (s.colors > 16 || s.ramps.length > 4) over.push(`${f.name}: ${String(s.colors)} / ${s.ramps.join(',')}`);
      }
    }
    expect(over).toEqual([]);
  });

  it('banks and channels have one variant per water level of the content (low / mid / high / flood); the bank also the isle shore', () => {
    const levels = WATER.levels.map((l) => l.id);
    for (const gen of [protoka, protokaEnd]) expect(gen.variants).toEqual(levels);
    expect(luhBank.variants).toEqual([...levels, 'island']);
  });

  it('ground tiles and channel tiles are opaque; a channel tile meets the meadow with sward on its top and bottom rows', () => {
    for (const f of frames(luhGround).values()) expect(opaque(f), f.name).toBe(true);
    for (const level of ['low', 'mid', 'high'] as const) {
      for (const gen of [protoka, protokaEnd]) {
        const f = frame(gen, `${gen.id}.${level}/idle/00`);
        expect(opaque(f), f.name).toBe(true);
        for (let x = 0; x < f.image.width; x++) {
          expect(rampAt(f, x, 0), `${f.name} top x ${String(x)}`).toBe('grass');
          expect(['grass', 'reed']).toContain(rampAt(f, x, f.image.height - 1));
        }
      }
    }
  });

  it('the water rises from level to level: more channel water at mid than at low, more at high than at mid', () => {
    const water = (level: string): number => {
      const f = frame(protoka, `protoka.${level}/idle/00`);
      let n = 0;
      for (let y = 0; y < f.image.height; y++)
        for (let x = 0; x < f.image.width; x++) n += rampAt(f, x, y) === 'water' ? 1 : 0;
      return n;
    };
    expect(water('mid')).toBeGreaterThan(water('low'));
    expect(water('high')).toBeGreaterThan(water('mid'));
    expect(water('flood')).toBeGreaterThan(water('high'));
  });

  it('the bank strip: at low water a wet line of silt and nothing over the water; at mid mostly silt on the line', () => {
    const low = frame(luhBank, 'luh-bank.low/idle/00');
    for (let x = 0; x < low.image.width; x++) {
      expect(rampAt(low, x, WATERLINE)).toBe('silt');
      for (let y = 0; y < WATERLINE; y++) expect(rampAt(low, x, y)).toBeNull();
    }
    const mid = frame(luhBank, 'luh-bank.mid/idle/00');
    let silt = 0;
    for (let x = 0; x < mid.image.width; x++) silt += rampAt(mid, x, WATERLINE) === 'silt' ? 1 : 0;
    expect(silt).toBeGreaterThan(mid.image.width * 0.75);
  });

  it('flood overlays: the far edge is dry on top, the sheet is all flood, the lip is dry at the bottom', () => {
    const edge = frame(flood, 'flood.edge/idle/00');
    const sheet = frame(flood, 'flood.sheet/idle/00');
    const lip = frame(flood, 'flood.lip/idle/00');
    for (let x = 0; x < 64; x++) {
      expect(rampAt(edge, x, 0)).toBeNull();
      expect(rampAt(edge, x, 31)).not.toBeNull();
      expect(rampAt(lip, x, 31)).toBeNull();
      expect(rampAt(lip, x, 0)).not.toBeNull();
    }
    expect(opaque(sheet)).toBe(true);
  });

  it('shimmer frames differ and move only water px (the land under them stands still)', () => {
    for (const [gen, stem] of [
      [flood, 'flood.sheet'],
      [protoka, 'protoka.mid'],
      [protokaEnd, 'protoka-end.high'],
    ] as const) {
      const all = frames(gen);
      const f0 = all.get(`${stem}/idle/00`);
      if (!f0) throw new Error(stem);
      for (let k = 1; k < 4; k++) {
        const fk = all.get(`${stem}/idle/0${String(k)}`);
        if (!fk) throw new Error(stem);
        let changed = 0;
        for (let y = 0; y < 32; y++) {
          for (let x = 0; x < 64; x++) {
            const i = (y * 64 + x) * 4;
            if (f0.image.data.slice(i, i + 4).join() === fk.image.data.slice(i, i + 4).join()) continue;
            changed += 1;
            expect(rampAt(f0, x, y), `${stem} frame ${String(k)} (${String(x)}, ${String(y)})`).toBe('water');
            expect(rampAt(fk, x, y)).toBe('water');
          }
        }
        expect(changed).toBeGreaterThan(0);
      }
    }
  });
});

describe('wading props in the flood (M5-21 Б3: `wet` frames from `wade`)', () => {
  const WADING: readonly (readonly [SpriteGenerator, number])[] = [
    [plavni, PLAVNI_GROUND],
    [luhWillow, LUH_WILLOW_GROUND],
  ];

  for (const [gen, ground] of WADING) {
    it(`${gen.id}: \`wet\` has the idle frame count and size per variant`, () => {
      expect(gen.frames['wet']).toBe(gen.frames['idle']);
      const all = frames(gen);
      for (const [name, f] of all) {
        if (!name.includes('/idle/') || name.includes('@')) continue;
        const wet = all.get(name.replace('/idle/', '/wet/'));
        expect(wet?.image.width, name).toBe(f.image.width);
        expect(wet?.image.height, name).toBe(f.image.height);
      }
    });

    it(`${gen.id}: nothing under the waterline — the pivot row and below empty, its row above only the ripple`, () => {
      for (const [name, f] of frames(gen)) {
        if (!name.includes('/wet/') || name.includes('@')) continue;
        const below: string[] = [];
        for (let y = ground - 1; y < f.image.height; y++) {
          for (let x = 0; x < f.image.width; x++) {
            const ramp = rampAt(f, x, y);
            if (ramp !== null && !(y === ground - 1 && ramp === 'water'))
              below.push(`${String(x)},${String(y)} ${ramp}`);
          }
        }
        expect(below, name).toEqual([]);
      }
    });

    it(`${gen.id}: every wet frame keeps the prop budget (≤ 16 colours, ≤ 4 ramps)`, () => {
      const over: string[] = [];
      for (const [name, f] of frames(gen)) {
        if (!name.includes('/wet/') || name.includes('@')) continue;
        const s = colorStats(f.image, palette);
        if (s.colors > 16 || s.ramps.length > 4) over.push(`${name}: ${String(s.colors)} / ${s.ramps.join(',')}`);
      }
      expect(over).toEqual([]);
    });
  }
});
