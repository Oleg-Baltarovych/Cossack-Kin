// The guests one can tap (plan M6-15, SPEC §2.6): the stork or — in winter — the magpie in core's window, the sign over
// the visitor, where a finger hits them, and what a caught slot and a tapped visit look like. Read only: the feed is
// the game's seed, time, caught and tapped slots.
import { Rectangle, Texture, TextureSource, type Container, type Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { PERCHES } from '../../../src/content/villages/guests.layout.ts';
import { BUILDING_IDS } from '../../../src/content/lands.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import type { PlotVariants, VisualTiers } from '../../../src/core/selectors.ts';
import { storkAt, storkFlight } from '../../../src/core/systems/stork.ts';
import type { AgentPose, VisitNow } from '../../../src/render/agents/sim.ts';
import { BIRD, EMISSIVE_LEVELS, VISIT_MARK } from '../../../src/render/atmosphere/config.ts';
import type { BirdSky } from '../../../src/render/birds.ts';
import { createGuests, perchOf, tapBox, type GuestFrame, type GuestsNow } from '../../../src/render/guests.ts';

const SEED = 160;
const FLIGHT = storkFlight(SEED, 2_967_200);
const SKY: BirdSky = { x0: 0, w: 390, top: 100, horizon: 297 };
const TAP = 44;
const EDGE = BIRD.edgeS;

function tiers(n: number, over: Partial<Record<string, number>> = {}): VisualTiers {
  const out: Record<string, number> = {};
  for (const id of [...BUILDING_IDS, ...SICH_BUILDING_IDS]) out[id] = over[id] ?? n;
  // Every farm id of every land and every Sich id was written above.
  return out as VisualTiers;
}

/** The farm whose mill has the nest (a plot variant); any other option has none. */
const mill = (windmill: number): PlotVariants => ({
  field: 0,
  garden: 0,
  apiary: 0,
  windmill,
  potter: 0,
  smithy: 0,
  tavern: 0,
  fair: 0,
});
const NEST = mill(1);
const NO_NEST = mill(0);

const textures = new Map<string, Texture>();
const frame = (name: string): Texture => {
  const known = textures.get(name);
  if (known) return known;
  const t = new Texture({
    source: new TextureSource({ width: 32, height: 32 }),
    frame: new Rectangle(0, 0, 16, 16),
    label: name,
  });
  textures.set(name, t);
  return t;
};

interface Setup {
  readonly frozen?: boolean;
  readonly still?: boolean;
  readonly winter?: boolean;
  readonly night?: number;
  readonly warm?: number;
  readonly visit?: VisitNow;
  readonly poses?: readonly AgentPose[];
}

/** The guests at `start` of the game's time, stepped by `at(s)`. */
function setup(
  start: number,
  { frozen = false, still = false, winter = false, night = 0, warm = 1, visit, poses = [] }: Setup = {},
) {
  const game = { ms: start, caught: 0, tapped: 0 };
  const changes: GuestsNow[] = [];
  const glints: [number, number][] = [];
  const cries: { kind: string; x: number; slot: number }[] = [];
  const guests = createGuests({
    land: 'khortytsia',
    layout: KHORTYTSIA_WORLD,
    frame,
    lessMotion: () => still,
    frozen,
    onChange: (now) => changes.push(now),
    onTaken: (x, y) => glints.push([x, y]),
    onSeen: (kind, x, slot) => cries.push({ kind, x, slot }),
  });
  const feedOf = () => ({
    seed: SEED,
    gameMs: () => game.ms,
    caught: () => game.caught,
    tapped: () => game.tapped,
  });
  let feed = feedOf();
  let sky = SKY;
  const f = (seconds: number): GuestFrame => ({
    seconds,
    scene: { tiers: tiers(1), variants: NEST, wind: 0.5, guests: feed },
    winter,
    night,
    warm,
    sky,
    visit: visit ?? null,
    poses,
  });
  // The sign first, the bird over it (container order).
  const [sign, bird] = (guests.container as Container<Sprite>).children;
  if (!sign || !bird) throw new Error('two sprites');
  return {
    guests,
    now: guests.now,
    game,
    changes,
    glints,
    cries,
    sign,
    bird,
    /** Another game under the same world (`StateReplaced`: the bridge gives a new feed). */
    replace: () => {
      feed = feedOf();
    },
    view: (next: BirdSky) => {
      sky = next;
    },
    /** A frame at `s`; the game's own clock is `lag` s behind the animation's. */
    at: (s: number, lag = 0) => {
      if (!frozen) game.ms = start + (s - lag) * 1000;
      guests.update(f(s));
      return guests.now();
    },
  };
}

describe('the bird (M6-15)', () => {
  it('it is there inside core’s flight alone, `edgeS` within both its ends, once per slot', () => {
    const w = setup(FLIGHT.start - 2000);
    expect(w.at(0).bird).toBeNull();
    expect(w.at(2 + EDGE - 0.05).bird).toBeNull();
    expect(w.bird.visible).toBe(false);
    expect(w.at(2 + EDGE + 0.01).bird).toEqual({ kind: 'stork', slot: FLIGHT.slot });
    expect(w.bird.visible).toBe(true);
    expect(w.at(22 - EDGE - 0.05).bird).not.toBeNull();
    expect(w.at(22 - EDGE + 0.05).bird).toBeNull();
    expect(w.bird.visible).toBe(false);
    // Missed: nothing lands, nothing glints.
    expect(w.at(40).bird).toBeNull();
    expect(w.bird.visible).toBe(false);
    expect(w.glints).toEqual([]);
    expect(w.changes.map((c) => c.bird?.slot ?? null)).toEqual([FLIGHT.slot, null]);
  });

  it('its light: none by day, warm at the golden hour and at dawn, cold only at night; the sign is dimmer at night', () => {
    const tint = (night: number, warm = 1) => {
      const w = setup(FLIGHT.start + 9000, { night, warm });
      w.at(0);
      return [w.bird.tint >> 16, w.bird.tint & 0xff] as const;
    };
    expect(tint(0)).toEqual([0xff, 0xff]);
    for (const level of [EMISSIVE_LEVELS.golden, EMISSIVE_LEVELS.dawn]) {
      const [red, blue] = tint(level);
      expect(red).toBeGreaterThan(blue);
    }
    // Dawn's sun is half as warm.
    const { warm } = BIRD.night;
    expect(warm.dawn).toBe(warm.golden / 2);
    expect(tint(EMISSIVE_LEVELS.dawn, warm.dawn)[1]).toBeGreaterThan(tint(EMISSIVE_LEVELS.dawn, warm.golden)[1]);
    const [red, blue] = tint(1);
    expect(red).toBeLessThan(blue);
  });

  it('winter sends the magpie, the other seasons the stork', () => {
    expect(setup(FLIGHT.start + 5000, { winter: true }).at(0).bird?.kind).toBe('magpie');
    expect(setup(FLIGHT.start + 5000).at(0).bird?.kind).toBe('stork');
  });

  it('its cry (M6-16): once a flight, by the edge it comes in by, each bird its own; none frozen or already caught', () => {
    for (const winter of [false, true]) {
      const w = setup(FLIGHT.start - 1000, { winter });
      w.at(0);
      expect(w.cries).toEqual([]);
      for (let s = 0.1; s < 30; s += 0.1) w.at(s);
      expect(w.cries.map((c) => c.kind)).toEqual([winter ? 'magpie' : 'stork']);
      expect(w.cries[0]?.slot).toBe(FLIGHT.slot);
      const x = w.cries[0]?.x ?? 0;
      expect(Math.min(Math.abs(x - SKY.x0), Math.abs(x - (SKY.x0 + SKY.w)))).toBeLessThanOrEqual(BIRD.half);
    }
    const frozen = setup(FLIGHT.start, { frozen: true });
    frozen.at(9);
    expect(frozen.now().bird).not.toBeNull();
    expect(frozen.cries).toEqual([]);
    const taken = setup(FLIGHT.start + 5000);
    taken.game.caught = FLIGHT.slot;
    taken.at(0);
    expect(taken.cries).toEqual([]);
  });

  it('caught: a glint where it was, it is no target any more, and it lands on the nest', () => {
    const w = setup(FLIGHT.start + 8000);
    w.at(0);
    const p = w.guests.middle('bird');
    w.game.caught = FLIGHT.slot;
    expect(w.at(0.1).bird).toBeNull();
    expect(w.glints).toHaveLength(1);
    expect(Math.abs((w.glints[0]?.[0] ?? 0) - (p?.x ?? 0))).toBeLessThanOrEqual(3);
    expect(w.guests.middle('bird')).toBeNull();
    for (let s = 0.2; s < 15; s += 0.1) w.at(s);
    const nest = KHORTYTSIA_WORLD.props.find((x) => x.sprite === 'stork-nest');
    expect(w.bird.visible).toBe(true);
    expect(w.bird.x).toBe((nest?.x ?? 0) + PERCHES.nest.dx);
    expect(w.bird.y).toBe(SKY.horizon + (nest?.ground ?? 0) - PERCHES.nest.lift);
  });

  it('caught before this screen came: no bird at all', () => {
    const w = setup(FLIGHT.start + 8000);
    w.game.caught = FLIGHT.slot;
    expect(w.at(0).bird).toBeNull();
    expect(w.bird.visible).toBe(false);
    expect(w.glints).toEqual([]);
  });

  it('frozen: the same frame whatever the game’s clock does; a catch puts it on its perch at once', () => {
    const w = setup(FLIGHT.start, { frozen: true });
    w.at(9);
    const [x, y] = [w.bird.x, w.bird.y];
    w.game.ms += 3000;
    w.at(9);
    expect([w.bird.x, w.bird.y]).toEqual([x, y]);
    w.game.caught = FLIGHT.slot;
    w.at(9);
    expect(w.bird.texture.label).toBe('stork/landing/05');
    expect(w.glints).toEqual([]);
  });

  it('one can see it only while core takes the catch, however far the two clocks have drifted apart', () => {
    // The action is judged at the game's time: at most a tick (0.1 s) past the state's last one.
    const caught = (ms: number) => storkAt(SEED, ms)?.slot === FLIGHT.slot;
    for (const lag of [-1.9, -0.24, 0, 0.1, 0.24, 1.9]) {
      const w = setup(FLIGHT.start - 3000);
      w.at(0);
      let seen = 0;
      for (let s = 0.05; s < 27; s += 0.05)
        if (w.at(s, lag).bird) {
          seen += 1;
          expect(w.bird.visible).toBe(true);
          expect([w.game.ms, w.game.ms + 100].every(caught), `${String(s)} s, lag ${String(lag)}`).toBe(true);
        }
      expect(seen, String(lag)).toBeGreaterThan(370);
    }
  });

  it('a catch core took is always shown, also when the next frame comes after the flight', () => {
    const w = setup(FLIGHT.start);
    w.at(19);
    expect(w.at(19.5).bird).not.toBeNull();
    w.game.caught = FLIGHT.slot;
    w.at(21);
    expect(w.glints).toHaveLength(1);
    expect(w.bird.visible).toBe(true);
    // Even one whole slot later is not the bird of another slot.
    const late = setup(FLIGHT.start);
    late.at(19.5);
    late.at(20.5);
    expect(late.bird.visible).toBe(false);
    late.game.caught = FLIGHT.slot;
    late.at(21);
    expect(late.bird.visible).toBe(true);
  });

  it('another game under the same world: the flight, the catch and the visit of the last one are forgotten', () => {
    const w = setup(FLIGHT.start);
    w.at(9);
    // The new game caught this slot long ago: no glint, no bird home.
    w.game.caught = FLIGHT.slot;
    w.replace();
    expect(w.at(9.1).bird).toBeNull();
    expect(w.bird.visible).toBe(false);
    expect(w.glints).toEqual([]);
    // Caught here, then a new game: the bird on its way is gone, the same slot flies again.
    const c = setup(FLIGHT.start);
    c.at(9);
    c.game.caught = FLIGHT.slot;
    c.at(9.1);
    expect(c.at(9.2).bird).toBeNull();
    expect(c.bird.visible).toBe(true);
    c.game.caught = 0;
    c.replace();
    expect(c.at(9.3).bird).toEqual({ kind: 'stork', slot: FLIGHT.slot });
    expect(c.changes.map((n) => n.bird?.slot ?? null)).toEqual([FLIGHT.slot, null, FLIGHT.slot]);
  });

  it('it stands on its perch after the screen has turned: the horizon moved, the perch with it', () => {
    const w = setup(FLIGHT.start + 8000);
    w.at(0);
    w.game.caught = FLIGHT.slot;
    for (let s = 0.1; s < 15; s += 0.1) w.at(s);
    const y = w.bird.y;
    w.view({ ...SKY, w: 844, horizon: SKY.horizon - 90 });
    w.at(15.1);
    expect(w.bird.y).toBe(y - 90);
  });
});

describe('where a finger hits (M6-15, SPEC §6.7)', () => {
  it('a target is never smaller than asked, nor than the guest', () => {
    expect(tapBox({ x: 200, y: 200 }, 28, 22, TAP, SKY)).toEqual({ x0: 178, y0: 178, x1: 222, y1: 222 });
    expect(tapBox({ x: 200, y: 200 }, 60, 50, TAP, SKY)).toEqual({ x0: 170, y0: 175, x1: 230, y1: 225 });
  });

  it('at the edge the whole target is in the view, as long as a px of the guest is', () => {
    expect(tapBox({ x: -13, y: 200 }, 28, 22, TAP, SKY)).toMatchObject({ x0: 0, x1: 44 });
    expect(tapBox({ x: 403, y: 200 }, 28, 22, TAP, SKY)).toMatchObject({ x0: 346, x1: 390 });
    expect(tapBox({ x: -14, y: 200 }, 28, 22, TAP, SKY)).toBeNull();
    expect(tapBox({ x: 404, y: 200 }, 28, 22, TAP, SKY)).toBeNull();
  });

  it('the bird is hit anywhere within 22 px of its middle, and nowhere far from it', () => {
    const w = setup(FLIGHT.start + 9000);
    w.at(0);
    const p = w.guests.middle('bird');
    if (!p) throw new Error('no bird');
    for (const [dx, dy] of [
      [0, 0],
      [21, 21],
      [-22, -22],
    ] as const)
      expect(w.guests.hit({ x: p.x + dx, y: p.y + dy }, TAP)).toBe('bird');
    expect(w.guests.hit({ x: p.x + 30, y: p.y }, TAP)).toBeNull();
  });
});

describe('where a caught bird goes (M6-15)', () => {
  const at = (n: number, variants = NEST) => ({ tiers: tiers(n), variants });
  const khortytsia = (kind: 'stork' | 'magpie', n: number, x: number, variants = NEST) =>
    perchOf(kind, 'khortytsia', KHORTYTSIA_WORLD, at(n, variants), x);

  it('the stork: the nest by the mill; with none (no mill yet, another add-on, the plavni) the nearest roof or crown', () => {
    const nest = KHORTYTSIA_WORLD.props.find((p) => p.sprite === 'stork-nest');
    expect(khortytsia('stork', 1, 1300).x).toBe((nest?.x ?? 0) + PERCHES.nest.dx);
    const [house] = PERCHES.stork['velykyi-luh'];
    const luh = (n: number, x: number) => perchOf('stork', 'velykyi-luh', LUH_WORLD, at(n), x).x;
    expect(luh(1, 0)).toBe(house.x);
    // The Sich roofs only once they stand.
    expect(luh(1, 1400)).toBe(1350);
    expect(luh(0, 1400)).toBe(house.x);
    expect(khortytsia('stork', 0, 640).x).toBe(600);
    expect(khortytsia('stork', 1, 1300, NO_NEST).x).toBe(1350);
  });

  it('the magpie never sits on the nest: it stays empty in winter', () => {
    const nest = KHORTYTSIA_WORLD.props.find((p) => p.sprite === 'stork-nest');
    for (let x = 0; x < KHORTYTSIA_WORLD.width; x += 50)
      expect(Math.abs(khortytsia('magpie', 3, x).x - (nest?.x ?? 0))).toBeGreaterThan(50);
  });
});

describe('the visitor (M6-15)', () => {
  const agent = (match: (a: (typeof KHORTYTSIA_WORLD.agents)[number]) => boolean): number =>
    KHORTYTSIA_WORLD.agents.findIndex(match);
  const pose = (id: number, x: number): AgentPose => ({
    id,
    sprite: 'kobzar.a',
    anim: 'idle',
    x,
    ground: 100,
    facing: 1,
    frame: 0,
  });
  const visitOf = (visitor: VisitNow['visitor']): VisitNow => ({ visitor, slot: 90, elapsedS: 60, durationS: 400 });
  const wanderer = agent((a) => a.routine === 'visitor' && a.visitor === 'kobzar');
  const hero = agent((a) => a.routine === 'hero' && a.hero === 'kobzar');
  const between = FLIGHT.end + 1000;

  it('the sign asks until this visit is tapped, then says it is done; one glint', () => {
    const w = setup(between, { visit: visitOf('kobzar'), poses: [pose(wanderer, 200)] });
    expect(w.at(0).visitor).toEqual({ id: 'kobzar', slot: 90, tapped: false });
    expect(w.sign.texture.label).toBe('visit-mark.ask/idle/00');
    expect(w.sign.x).toBe(200);
    w.game.tapped = 90;
    expect(w.at(1).visitor).toEqual({ id: 'kobzar', slot: 90, tapped: true });
    expect(w.sign.texture.label).toBe('visit-mark.done/idle/00');
    w.at(2);
    expect(w.glints).toHaveLength(1);
  });

  it('a big target until he is tapped, then only his figure (the building behind is to be tapped again)', () => {
    const w = setup(between, { visit: visitOf('kobzar'), poses: [pose(wanderer, 200)] });
    w.at(0);
    const p = w.guests.middle('visitor');
    if (!p) throw new Error('no visitor');
    const aside = { x: p.x + 20, y: p.y };
    expect(w.guests.hit(aside, TAP)).toBe('visitor');
    w.game.tapped = 90;
    w.at(1);
    expect(w.guests.hit(aside, TAP)).toBeNull();
    expect(w.guests.hit(p, TAP)).toBe('visitor');
  });

  it('out of the view he is no target at all, on either side, tapped or not: what stands at the edge is tapped', () => {
    for (const x of [-VISIT_MARK.figure.w, -300, SKY.w + VISIT_MARK.figure.w, 1200])
      for (const tapped of [0, 90]) {
        const w = setup(between, { visit: visitOf('kobzar'), poses: [pose(wanderer, x)] });
        w.game.tapped = tapped;
        expect(w.at(0).visitor?.tapped).toBe(tapped === 90);
        const y = w.guests.middle('visitor')?.y ?? 0;
        for (let px = 0; px < SKY.w; px += 2) expect(w.guests.hit({ x: px, y }, TAP)).toBeNull();
      }
    // Half in: he is whole for the finger; tapped, his figure alone, not moved in.
    const half = setup(between, { visit: visitOf('kobzar'), poses: [pose(wanderer, 0)] });
    half.at(0);
    const y = half.guests.middle('visitor')?.y ?? 0;
    expect(half.guests.hit({ x: TAP - 1, y }, TAP)).toBe('visitor');
    half.game.tapped = 90;
    half.at(1);
    expect(half.guests.hit({ x: VISIT_MARK.figure.w / 2 - 1, y }, TAP)).toBe('visitor');
    expect(half.guests.hit({ x: VISIT_MARK.figure.w / 2, y }, TAP)).toBeNull();
  });

  it('seated he has the sign lower, over his own head', () => {
    const seated = { ...pose(wanderer, 200), sprite: 'kobzar.a', anim: 'play' } as const;
    const w = setup(between, { still: true, visit: visitOf('kobzar'), poses: [seated] });
    w.at(0);
    expect(w.sign.y).toBe(SKY.horizon + seated.ground - VISIT_MARK.seated);
  });

  it('another game whose visit is already heard: no glint', () => {
    const w = setup(between, { visit: visitOf('kobzar'), poses: [pose(wanderer, 200)] });
    w.at(0);
    w.game.tapped = 90;
    w.replace();
    expect(w.at(1).visitor?.tapped).toBe(true);
    expect(w.glints).toEqual([]);
  });

  it('Кобзар the hero stands in for the wandering one, in the kobzar’s visits alone (Q4)', () => {
    const only = [pose(hero, 700)];
    const inHisSlot = setup(between, { visit: visitOf('kobzar'), poses: only });
    expect(inHisSlot.at(0).visitor).toEqual({ id: 'kobzar', slot: 90, tapped: false });
    expect(inHisSlot.sign.x).toBe(700);
    const inAnother = setup(between, { visit: visitOf('chumak'), poses: only });
    expect(inAnother.at(0).visitor).toBeNull();
    expect(inAnother.sign.visible).toBe(false);
  });

  it('no visit, or nobody on the road yet: no sign and nobody to tap', () => {
    expect(setup(between, { poses: [pose(wanderer, 200)] }).at(0).visitor).toBeNull();
    const off = setup(between, { visit: visitOf('kobzar') });
    expect(off.at(0).visitor).toBeNull();
    expect(off.sign.visible).toBe(false);
  });

  it('the sign bobs a px, and stands still under «менше руху»', () => {
    const ys = (still: boolean): Set<number> => {
      const w = setup(between, { still, visit: visitOf('kobzar'), poses: [pose(wanderer, 200)] });
      return new Set(
        [0, 1, 2, 3].map((i) => {
          w.at(i * VISIT_MARK.bobS + 0.01);
          return w.sign.y;
        }),
      );
    };
    expect(ys(false).size).toBe(2);
    expect(ys(true).size).toBe(1);
  });

  it('the bird is asked first where both stand', () => {
    const w = setup(FLIGHT.start + 9000, { visit: visitOf('kobzar'), poses: [pose(wanderer, 200)] });
    w.at(0);
    const p = w.guests.middle('bird');
    if (p) expect(w.guests.hit(p, TAP)).toBe('bird');
    expect(BIRD.tapCss).toBeGreaterThanOrEqual(44);
  });
});
