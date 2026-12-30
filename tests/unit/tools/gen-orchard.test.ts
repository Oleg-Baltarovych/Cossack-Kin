// The cherry trees (plan M6-14): one drawing in four looks on the same spots, clear of whatever a game can put there.
import { describe, expect, it } from 'vitest';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { KHORTYTSIA_WORLD, type Prop } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { loadGenerators, loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palettes = loadSpritePalettes();
const all = await loadGenerators();
const draw = (gens: readonly SpriteGenerator[]): Map<string, FrameImage> => {
  const problems: string[] = [];
  const out = new Map<string, FrameImage>();
  for (const g of gens) for (const f of renderGenerator(g, palettes.forAtlas(g.atlas), problems)) out.set(f.name, f);
  expect(problems).toEqual([]);
  return out;
};
const summer = draw(all.filter((g) => ['khortytsia', 'velykyi-luh', 'orchard'].includes(g.atlas)));
const worlds = [
  ['khortytsia', KHORTYTSIA_WORLD],
  ['velykyi-luh', LUH_WORLD],
] as const;
const isCherry = (p: Prop): boolean => p.sprite === 'cherry';

/** The px a prop paints, in ground space. */
const inked = (p: Prop): Set<string> => {
  const f = summer.get(`${p.sprite}/idle/00`);
  if (!f) throw new Error(`no frame for ${p.sprite}`);
  const { width: w, height: h, data } = f.image;
  const left = p.x - Math.round(f.anchor.x * w);
  const top = p.ground - (p.lift ?? 0) - Math.round(f.anchor.y * h);
  const out = new Set<string>();
  for (let i = 0; i < w * h; i++) {
    if ((data[i * 4 + 3] ?? 0) !== 0) out.add(`${String(left + (i % w))},${String(top + Math.floor(i / w))}`);
  }
  return out;
};

describe('the cherries', () => {
  it('two in the yards, one by the well and the orchard of five on land 1, one on land 2, none in a Sich, after every other prop (light pools flicker by index)', () => {
    expect(KHORTYTSIA_WORLD.props.filter(isCherry)).toHaveLength(8);
    expect(LUH_WORLD.props.filter(isCherry)).toHaveLength(1);
    for (const [land, { props, zones }] of worlds) {
      const first = props.findIndex(isCherry);
      expect(props.slice(first).every(isCherry), land).toBe(true);
      const sich = zones.find((z) => z.id === 'sich');
      if (!sich) throw new Error('no Sich');
      expect(props.filter(isCherry).every((p) => p.x + 20 < sich.x0)).toBe(true);
    }
  });

  it.each(worlds)('%s: clear of every building, add-on and plot at any tier', (_, world) => {
    const others = world.props.filter((p) => !isCherry(p) && summer.has(`${p.sprite}/idle/00`));
    for (const c of world.props.filter(isCherry)) {
      const tree = inked(c);
      const crossed = others
        .filter((p) => [...inked(p)].some((px) => tree.has(px)))
        // A fence may stand before the tree, the channel's reeds touch its crown from behind.
        .filter((p) => !(p.sprite.startsWith('tyn') && p.ground > c.ground))
        .filter((p) => !(p.sprite.startsWith('plavni') && p.ground < c.ground));
      expect(crossed.map((p) => p.sprite)).toEqual([]);
    }
  });

  it.each(worlds)('%s: nobody walks through one, no puddle lies under one', (_, world) => {
    const nodes = new Map(world.paths.nodes.map((n) => [n.id, n]));
    for (const c of world.props.filter(isCherry)) {
      let near = Infinity;
      for (const [from, to] of world.paths.edges) {
        const [a, b] = [nodes.get(from), nodes.get(to)];
        if (!a || !b) throw new Error(`${from}–${to}`);
        for (let t = 0; t <= 1; t += 0.01) {
          near = Math.min(
            near,
            Math.hypot(a.x + (b.x - a.x) * t - c.x, a.ground + (b.ground - a.ground) * t - c.ground),
          );
        }
      }
      expect(near).toBeGreaterThan(16);
      for (const p of world.puddles) {
        expect(Math.abs(p.x - c.x) > 20 || Math.abs(p.ground - c.ground) > 6).toBe(true);
      }
    }
  });
});

describe('the four looks', () => {
  const looks = new Map(
    (['spring', 'summer', 'autumn', 'winter'] as const).map((season) => {
      const atlas = season === 'summer' ? 'orchard' : `khortytsia-${season}`;
      const id = season === 'summer' ? 'cherry' : `${season}-cherry`;
      const gens = all.filter((g) => g.atlas === atlas && g.id === id);
      const { colors } = palettes.forAtlas(atlas);
      const frame = draw(gens).get(`${id}/idle/00`);
      if (!frame) throw new Error(`no ${season} cherry`);
      const { data, width, height } = frame.image;
      const ramps: Partial<Record<string, number>> = {};
      let px = 0;
      // The crown: above the fork.
      for (let i = 0; i < width * 28; i++) {
        if ((data[i * 4 + 3] ?? 0) === 0) continue;
        const c = colors.get(((data[i * 4] ?? 0) << 16) | ((data[i * 4 + 1] ?? 0) << 8) | (data[i * 4 + 2] ?? 0));
        if (c) ramps[c.ramp] = (ramps[c.ramp] ?? 0) + 1;
        px++;
      }
      return [season, { size: [width, height, frame.anchor], share: (r: string) => (ramps[r] ?? 0) / px, px }] as const;
    }),
  );
  const of = (season: 'spring' | 'summer' | 'autumn' | 'winter') => {
    const l = looks.get(season);
    if (!l) throw new Error(season);
    return l;
  };

  it('stand on the same px', () => {
    for (const s of ['spring', 'autumn', 'winter'] as const) expect(of(s).size, s).toEqual(of('summer').size);
  });

  it('blossom has leaves and pink in it: neither a cloud nor a tree under snow', () => {
    expect(of('spring').share('plaster')).toBeGreaterThan(0.5);
    expect(of('spring').share('grass')).toBeGreaterThan(0.08);
    expect(of('spring').share('skin')).toBeGreaterThan(0.05);
  });

  it('summer is green without a blossom, autumn crimson and brown, winter bare', () => {
    expect(of('summer').share('grass') + of('summer').share('foliage')).toBeGreaterThan(0.85);
    expect(of('summer').share('plaster')).toBe(0);
    expect(of('autumn').share('crimson')).toBeGreaterThan(0.4);
    expect(of('autumn').share('grass')).toBe(0);
    expect(of('winter').share('grass') + of('winter').share('foliage') + of('winter').share('crimson')).toBe(0);
    expect(of('winter').px).toBeLessThan(of('summer').px / 2);
  });
});
