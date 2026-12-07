// Land 2's buildings (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §4/§6): every building of the Великий Луг has
// tier bases I–VI in the `velykyi-luh` atlas named like land 1's (`<id>.t1` … `<id>.t6`), each inside the building
// colour budget, growing from tier to tier with a new silhouette; the yards with a window or a fire carry a lit
// `@emissive` mask on every tier (the night's focal points); the add-ons' anchor helpers land on the px they name.
import { describe, expect, it } from 'vitest';
import { bortBoards } from '../../../assets-src/gen/velykyi-luh/bort/index.ts';
import { cattleGate } from '../../../assets-src/gen/velykyi-luh/cattle/index.ts';
import { ferrySign } from '../../../assets-src/gen/velykyi-luh/ferry/index.ts';
import { smokehouseVent } from '../../../assets-src/gen/velykyi-luh/smokehouse/index.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { LUH_BUILDING_IDS } from '../../../src/content/villages/velykyi-luh.ts';
import { TIER_LEVELS } from '../../../src/content/economy.ts';
import type { RgbaImage } from '../../../tools/lib/png.ts';
import { renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadGenerators, loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palette = loadSpritePalettes().forAtlas('velykyi-luh');
const generators = await loadGenerators();
const BUILDING_BUDGET = { colors: 24, ramps: 6 } as const;
const TIERS = TIER_LEVELS.farm.map((_, i) => `t${String(i + 1)}`);
/** Yards with a window, a lantern or a fire: lit at night from tier I. */
const LIT = ['cattle', 'smokehouse', 'boatyard', 'ferry', 'fishmarket'] as const;

function gen(id: string): SpriteGenerator {
  const g = generators.find((x) => x.id === id);
  if (!g) throw new Error(`no generator ${id}`);
  return g;
}

function frames(g: SpriteGenerator): Map<string, FrameImage> {
  const problems: string[] = [];
  const out = renderGenerator(g, palette, problems);
  expect(problems).toEqual([]);
  return new Map(out.map((f) => [f.name, f]));
}

const frame = (all: Map<string, FrameImage>, name: string): FrameImage => {
  const f = all.get(name);
  if (!f) throw new Error(`no frame ${name}`);
  return f;
};

const alphaAt = (img: RgbaImage, x: number, y: number): number =>
  x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : (img.data[(y * img.width + x) * 4 + 3] ?? 0);

function extent(image: RgbaImage): { w: number; h: number } {
  let [x0, y0, x1, y1] = [image.width, image.height, -1, -1];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (alphaAt(image, x, y) === 0) continue;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Opaque px aligned at the pivot: `"dx,dy"` from the frame's anchor. */
function mask(f: FrameImage): Set<string> {
  const px = Math.round(f.anchor.x * f.image.width);
  const py = Math.round(f.anchor.y * f.image.height);
  const out = new Set<string>();
  for (let y = 0; y < f.image.height; y++) {
    for (let x = 0; x < f.image.width; x++)
      if (alphaAt(f.image, x, y) > 0) out.add(`${String(x - px)},${String(y - py)}`);
  }
  return out;
}

const pivot = (f: FrameImage): { x: number; y: number } => ({
  x: Math.round(f.anchor.x * f.image.width),
  y: Math.round(f.anchor.y * f.image.height),
});

describe.each(LUH_BUILDING_IDS.map((id) => [id] as const))('%s tiers (velykyi-luh)', (id) => {
  const g = gen(id);
  const all = frames(g);
  const bases = TIERS.map((t) => frame(all, `${id}.${t}/idle/00`));

  it('lives in the velykyi-luh atlas with a base per visual tier I–VI and a @shadow', () => {
    expect(g.atlas).toBe('velykyi-luh');
    expect(g.variants).toEqual(TIERS);
    for (const t of TIERS) expect(all.has(`${id}.${t}@shadow/idle/00`), t).toBe(true);
  });

  it('keeps every base inside the building colour budget (≤ 24 colours, ≤ 6 ramps)', () => {
    for (const f of bases) {
      const s = colorStats(f.image, palette);
      expect(s.colors, f.name).toBeLessThanOrEqual(BUILDING_BUDGET.colors);
      expect(s.ramps.length, f.name).toBeLessThanOrEqual(BUILDING_BUDGET.ramps);
    }
  });

  it('never shrinks from tier to tier, and every tier changes the silhouette (≥ 12 px of the pivot mask)', () => {
    bases.slice(1).forEach((f, i) => {
      const prev = bases[i] ?? f;
      const [s, p] = [extent(f.image), extent(prev.image)];
      expect(s.w, `${f.name} width`).toBeGreaterThanOrEqual(p.w);
      expect(s.h, `${f.name} height`).toBeGreaterThanOrEqual(p.h);
      const [a, b] = [mask(f), mask(prev)];
      const differ = [...a].filter((k) => !b.has(k)).length + [...b].filter((k) => !a.has(k)).length;
      expect(differ, `${f.name} silhouette`).toBeGreaterThanOrEqual(12);
    });
  });
});

describe('land-2 night focal points', () => {
  it.each(LIT.map((id) => [id] as const))('%s has a lit @emissive mask on every tier, only over its own px', (id) => {
    const all = frames(gen(id));
    for (const t of TIERS) {
      const base = frame(all, `${id}.${t}/idle/00`);
      const em = frame(all, `${id}.${t}@emissive/idle/00`);
      let lit = 0;
      for (let y = 0; y < em.image.height; y++) {
        for (let x = 0; x < em.image.width; x++) {
          if (alphaAt(em.image, x, y) === 0) continue;
          lit += 1;
          expect(alphaAt(base.image, x, y), `${id}.${t} glow at ${String(x)},${String(y)}`).toBeGreaterThan(0);
        }
      }
      expect(lit, `${id}.${t}`).toBeGreaterThanOrEqual(4);
    }
  });

  it('the field, the borts and the reed yard stay dark (no @emissive, like land 1’s field and apiary)', () => {
    for (const id of ['hayfield', 'bort', 'reeds']) expect(gen(id).layers ?? []).not.toContain('emissive');
  });
});

describe('land-2 add-ons', () => {
  it('has the animated add-ons land 1 has equivalents of, with their frame counts', () => {
    const counts = Object.fromEntries(
      ['luh-cow', 'luh-smoke', 'bort-bees', 'ferry-sign', 'luh-gilt'].map((id) => [id, gen(id).frames.idle]),
    );
    expect(counts).toEqual({ 'luh-cow': 4, 'luh-smoke': 12, 'bort-bees': 4, 'ferry-sign': 4, 'luh-gilt': 8 });
    expect(gen('ferry-sign').layers).toContain('emissive');
  });

  it('the smokehouse vent sits on the frame’s opaque ridge or chimney top with open air above it', () => {
    const all = frames(gen('smokehouse'));
    for (const t of TIERS) {
      const f = frame(all, `smokehouse.${t}/idle/00`);
      const p = pivot(f);
      const v = smokehouseVent(t);
      const [x, y] = [p.x + v.dx, p.y - v.lift];
      expect(alphaAt(f.image, x, y), `${t} vent`).toBeGreaterThan(0);
      expect(alphaAt(f.image, x, y - 2), `${t} above the vent`).toBe(0);
      // The firebox glows straight under the smoke-hole (art-director M5-12): the fire, the hole and the smoke align.
      const lit = frame(all, `smokehouse.${t}@emissive/idle/00`);
      expect(alphaAt(lit.image, x, p.y - 2), `${t} firebox under the vent`).toBeGreaterThan(0);
    }
  });

  it('every bort board, the cattle gate post and the ferry sign’s spot are on or beside their frame', () => {
    const bort = frames(gen('bort'));
    for (const t of TIERS) {
      const f = frame(bort, `bort.${t}/idle/00`);
      const p = pivot(f);
      for (const b of bortBoards(t)) expect(alphaAt(f.image, p.x + b.dx, p.y - b.lift), `bort.${t}`).toBeGreaterThan(0);
    }
    const cattle = frames(gen('cattle'));
    for (const t of TIERS) {
      const f = frame(cattle, `cattle.${t}/idle/00`);
      const p = pivot(f);
      const gate = cattleGate(t);
      expect(alphaAt(f.image, p.x + gate.dx + 1, p.y - gate.lift + 1), `cattle.${t} gate`).toBeGreaterThan(0);
    }
    for (const t of TIERS) {
      const dx = ferrySign(t).dx;
      const f = frame(frames(gen('ferry')), `ferry.${t}/idle/00`);
      const p = pivot(f);
      expect(p.x + dx, `ferry.${t} sign`).toBeGreaterThanOrEqual(0);
    }
  });
});
