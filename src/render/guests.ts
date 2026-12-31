// The guests one can tap (plan M6-15, SPEC §2.6): the bird of the slot and the visitor of the visit — the bird itself,
// the sign over the visitor's head («…» until he is tapped, then a tick) and where a finger hits them. Everything is
// read: the timetables and the caught / tapped slots come from the game through `GuestFeed`; a tap is only reported
// (`WorldApp.guests`) and the UI sends the action. `Кобзар` the hero stands in for the wandering кобзар (Q4): his visit
// slots light the sign over the hero.
import { Container, Sprite, type Texture } from 'pixi.js';
import type { VillageId } from '../content/lands.ts';
import { PERCHES } from '../content/villages/guests.layout.ts';
import type { WorldLayout } from '../content/villages/khortytsia.layout.ts';
import type { VisitorId } from '../content/visitors.ts';
import { storkFlight, storkSlot, type StorkFlight } from '../core/systems/stork.ts';
import type { AgentPose, VisitNow } from './agents/sim.ts';
import { BIRD, VISIT_MARK } from './atmosphere/config.ts';
import {
  crossing,
  homing,
  inSight,
  poseSlot,
  type BirdKind,
  type BirdPose,
  type BirdSky,
  type PerchSpot,
} from './birds.ts';
import { createGameClock } from './gameClock.ts';
import type { LessMotion } from './layers/Layer.ts';
import { rampColor } from './palette.ts';
import { plotShown, type GuestFeed, type SceneState } from './scene.ts';

/** Who can be tapped now; the UI's own controls stand for the same guests. */
export interface GuestsNow {
  /** A bird in the air, not caught yet. */
  readonly bird: { readonly kind: BirdKind; readonly slot: number } | null;
  readonly visitor: { readonly id: VisitorId; readonly slot: number; readonly tapped: boolean } | null;
}

export type GuestKind = keyof GuestsNow;
export const NO_GUESTS: GuestsNow = { bird: null, visitor: null };

/** One frame, as the guests read it. */
export interface GuestFrame {
  readonly seconds: number;
  readonly scene: SceneState;
  readonly winter: boolean;
  /** `emissiveLevel`: 0 by day, 1 at night. */
  readonly night: number;
  /** How much of the low sun's colour there is in its light (`BIRD.night.warm`): 1 in the evening, less at dawn. */
  readonly warm: number;
  readonly sky: BirdSky;
  readonly visit: VisitNow | null;
  readonly poses: readonly AgentPose[];
}

/** A box in ground space (px, the far edges not included). */
export interface TapBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * The box a finger hits round a guest's middle: at least `min` px wide and high and never smaller than the guest
 * (`w` × `h`). While at least a px of him is in the view the whole box is (a half-seen guest is as easy to hit as any);
 * out of it there is none (null): what stands at the edge is tapped. `min` 0 — his figure alone, where it is.
 */
export function tapBox(
  middle: { x: number; y: number },
  w: number,
  h: number,
  min: number,
  sky: BirdSky,
): TapBox | null {
  const right = sky.x0 + sky.w;
  if (middle.x + w / 2 <= sky.x0 || middle.x - w / 2 >= right) return null;
  const bw = Math.max(w, Math.ceil(min));
  const bh = Math.max(h, Math.ceil(min));
  const own = Math.round(middle.x - bw / 2);
  const x0 = min > 0 ? Math.max(sky.x0, Math.min(right - bw, own)) : own;
  const y0 = Math.round(middle.y - bh / 2);
  return { x0, y0, x1: x0 + bw, y1: y0 + bh };
}

/** `a` toward `b` by `k` (0…1), per channel. */
function mixColor(a: number, b: number, k: number): number {
  const at = (shift: number): number => {
    const from = (a >> shift) & 0xff;
    return Math.round(from + (((b >> shift) & 0xff) - from) * k) << shift;
  };
  return at(16) | at(8) | at(0);
}

const inside = (b: TapBox | null, p: { x: number; y: number }): boolean =>
  b !== null && p.x >= b.x0 && p.x < b.x1 && p.y >= b.y0 && p.y < b.y1;

/**
 * Where a caught bird goes: a stork to the nest while it stands, else the nearest free spot of its kind; `y` from the
 * horizon's row (a turned screen moves that row, and the perch with it).
 */
export function perchOf(
  kind: BirdKind,
  land: VillageId,
  layout: Pick<WorldLayout, 'props'>,
  scene: Pick<SceneState, 'tiers' | 'variants'>,
  fromX: number,
): PerchSpot {
  if (kind === 'stork') {
    const nest = layout.props.find((p) => p.sprite === 'stork-nest');
    if (nest && plotShown(nest.plot, scene.tiers, scene.variants)) {
      const { dx, lift, facing } = PERCHES.nest;
      return { x: nest.x + dx, y: nest.ground - lift, facing };
    }
  }
  const [first, ...rest] = PERCHES[kind][land];
  const there = rest.filter((p) => p.plot === undefined || plotShown(p.plot, scene.tiers, scene.variants));
  const near = there.reduce((a, b) => (Math.abs(b.x - fromX) < Math.abs(a.x - fromX) ? b : a), first);
  return { x: near.x, y: near.ground - near.lift };
}

export interface Guests {
  /** The bird and the sign, both after the grade: seen at night as by day (the bird with a night of its own). */
  readonly container: Container;
  readonly update: (frame: GuestFrame) => void;
  readonly now: () => GuestsNow;
  /** Whom ground-space point `p` hits: `min` px is the least a target measures. A tapped visitor only by his figure. */
  readonly hit: (p: { x: number; y: number }, min: number) => GuestKind | null;
  /** The middle of a guest one can see now, ground space. */
  readonly middle: (guest: GuestKind) => { x: number; y: number } | null;
  readonly destroy: () => void;
}

export interface GuestsOptions {
  readonly land: VillageId;
  readonly layout: WorldLayout;
  readonly frame: (name: string) => Texture;
  readonly lessMotion: LessMotion;
  readonly frozen: boolean;
  /** `who` can be tapped changed. */
  readonly onChange: (now: GuestsNow) => void;
  /** A guest was just caught or tapped, at ground-space `x`, `y`: the glint (never on a frozen clock). */
  readonly onTaken: (x: number, y: number) => void;
  /**
   * A bird came into view at ground-space `x`: its cry (M6-16; never on a frozen clock). A world built
   * anew during the flight tells it again: `slot` names the flight.
   */
  readonly onSeen: (kind: BirdKind, x: number, slot: number) => void;
}

const frames = (frame: (name: string) => Texture, stem: string, n: number): Texture[] =>
  Array.from({ length: n }, (_, i) => frame(`${stem}/${String(i).padStart(2, '0')}`));

export function createGuests({
  land,
  layout,
  frame,
  lessMotion,
  frozen,
  onChange,
  onTaken,
  onSeen,
}: GuestsOptions): Guests {
  const birdFrames = (id: string) => ({
    fly: frames(frame, `${id}/fly`, 4),
    landing: frames(frame, `${id}/landing`, BIRD.landFrames),
  });
  const textures = { stork: birdFrames('stork'), magpie: birdFrames('magpie') };
  /** The magpie is mostly black: at night it has frames of its own, moonlit. */
  const moonlit = { ...textures, magpie: birdFrames('magpie-night') };
  const signs = { ask: frame('visit-mark.ask/idle/00'), done: frame('visit-mark.done/idle/00') };
  const add = (into: Container, texture: Texture): Sprite => {
    const s = new Sprite({ texture, roundPixels: true, visible: false });
    s.anchor.copyFrom(texture.defaultAnchor ?? { x: 0.5, y: 1 });
    into.addChild(s);
    return s;
  };
  const container = new Container({ label: 'guests' });
  const sign = add(container, signs.ask);
  const bird = add(container, textures.stork.fly[0] ?? signs.ask);
  const night = { free: rampColor(...BIRD.night.free), home: rampColor(...BIRD.night.home) };
  const golden = rampColor(...BIRD.night.golden);
  const signNight = rampColor(...VISIT_MARK.night);
  const agentOf = new Map<VisitorId, number>();
  let hero = -1;
  layout.agents.forEach((a, i) => {
    if (a.routine === 'visitor') agentOf.set(a.visitor, i);
    if (a.routine === 'hero' && a.hero === 'kobzar') hero = i;
  });

  // Nearer to the game's clock than the visitors': one catches only a bird that flies by the game's.
  const clock = createGameClock(frozen, BIRD.rebaseMs);
  let feed: GuestFeed | null = null;
  /** The flight of the slot (looked up once a slot). */
  let flight: StorkFlight | null = null;
  /** The bird last seen free, and where: the next catch of its slot is its own, however late the frame that hears it. */
  const free = poseSlot();
  let seen: { slot: number; kind: BirdKind } | null = null;
  /** The caught one: from where (`y` from the horizon's row) and when (game ms) it went to its perch. */
  let caught: { kind: BirdKind; from: { x: number; y: number }; at: number; spot: PerchSpot } | null = null;
  const home = poseSlot();
  let now: GuestsNow = NO_GUESTS;
  let birdBox: BirdPose | null = null;
  let guestPose: AgentPose | null = null;
  let sky: BirdSky = { x0: 0, w: 0, top: 0, horizon: 0 };

  const showBird = (kind: BirdKind, pose: BirdPose | null, level: number, tint: number): void => {
    const texture = pose ? (level < BIRD.night.moonlit ? textures : moonlit)[kind][pose.anim][pose.frame] : undefined;
    bird.visible = texture !== undefined;
    if (!texture || !pose) return;
    bird.texture = texture;
    bird.tint = tint;
    bird.anchor.copyFrom(texture.defaultAnchor ?? { x: 0.5, y: 1 });
    bird.position.set(pose.x, pose.y);
    // The frames face left.
    bird.scale.x = -pose.facing;
  };

  /** The bird's light: white by day, warm while the sun is low, `dark` at full night. */
  const birdTint = ({ night: level, warm }: GuestFrame, dark: number): number => {
    const { from } = BIRD.night;
    const low = mixColor(0xffffff, golden, warm);
    return level < from ? mixColor(0xffffff, low, level / from) : mixColor(low, dark, (level - from) / (1 - from));
  };

  const birdNow = (f: GuestFrame, from: GuestFeed, t: number): GuestsNow['bird'] => {
    birdBox = null;
    const still = lessMotion();
    const slot = storkSlot(t);
    if (flight?.slot !== slot) flight = storkFlight(from.seed, slot);
    const s = (t - flight.start) / 1000;
    const taken = from.caught();
    if (inSight(s) && taken < slot) {
      const kind: BirdKind = f.winter ? 'magpie' : 'stork';
      const came = seen?.slot !== slot;
      if (came || seen?.kind !== kind) seen = { slot, kind };
      caught = null;
      birdBox = crossing(kind, slot, s, f.sky, still, free);
      if (came && !frozen) onSeen(kind, birdBox.x, slot);
      showBird(kind, birdBox, f.night, birdTint(f, night.free));
      const { bird } = now;
      return bird?.slot === slot && bird.kind === kind ? bird : { kind, slot };
    }
    // Caught on this screen: off to its perch from where it was. A catch this screen did not see (a load) leaves none.
    if (seen?.slot === taken) {
      const { kind } = seen;
      const { horizon } = f.sky;
      caught = {
        kind,
        from: { x: free.x, y: free.y - horizon },
        at: t,
        spot: perchOf(kind, land, layout, f.scene, free.x),
      };
      seen = null;
      if (!frozen) onTaken(free.x, free.y - BIRD.body);
    }
    // On a frozen clock it stands on its perch at once.
    const pose = caught && homing(caught.kind, caught.from, caught.spot, (t - caught.at) / 1000, still || frozen, home);
    if (pose) home.y += f.sky.horizon;
    else caught = null;
    showBird(caught?.kind ?? 'stork', pose, f.night, birdTint(f, night.home));
    return null;
  };

  const poseOf = (poses: readonly AgentPose[], id: number | undefined): AgentPose | null => {
    if (id !== undefined) for (const p of poses) if (p.id === id) return p;
    return null;
  };

  /** `fresh`: the first frame of a game — what is heard already was heard before it. */
  const visitorNow = (f: GuestFrame, from: GuestFeed, fresh: boolean): GuestsNow['visitor'] => {
    const v = f.visit;
    // The wandering кобзар may still finish a visit he took up before the hero came.
    const pose =
      v && (poseOf(f.poses, agentOf.get(v.visitor)) ?? (v.visitor === 'kobzar' ? poseOf(f.poses, hero) : null));
    guestPose = pose;
    sign.visible = pose !== null;
    if (!v || !pose) return null;
    const last = now.visitor;
    const tapped = from.tapped() >= v.slot;
    const lift = pose.anim === 'play' || pose.anim === 'sit-smoke' ? VISIT_MARK.seated : VISIT_MARK.lift;
    if (tapped && !fresh && last?.slot === v.slot && !last.tapped && !frozen)
      onTaken(pose.x, f.sky.horizon + pose.ground - lift);
    const up = !tapped && !lessMotion() && Math.floor(f.seconds / VISIT_MARK.bobS) % 2 === 1 ? 1 : 0;
    sign.tint = mixColor(0xffffff, signNight, f.night);
    sign.texture = tapped ? signs.done : signs.ask;
    sign.position.set(pose.x, f.sky.horizon + pose.ground - lift - up);
    return last?.slot === v.slot && last.tapped === tapped && last.id === v.visitor
      ? last
      : { id: v.visitor, slot: v.slot, tapped };
  };

  const middle = (guest: GuestKind): { x: number; y: number } | null => {
    if (guest === 'bird') return birdBox && { x: birdBox.x, y: birdBox.y - BIRD.body };
    return guestPose && { x: guestPose.x, y: sky.horizon + guestPose.ground - VISIT_MARK.figure.h / 2 };
  };

  return {
    container,
    middle,
    now: () => now,
    update: (f) => {
      sky = f.sky;
      const from = f.scene.guests ?? null;
      // Another game: its flight, its catch, its visit.
      const fresh = from !== feed;
      if (fresh) {
        feed = from;
        flight = null;
        seen = null;
        caught = null;
      }
      if (!feed) {
        bird.visible = false;
        sign.visible = false;
        birdBox = null;
        guestPose = null;
      }
      const flyer = feed && birdNow(f, feed, clock(feed, f.seconds));
      const visitor = feed && visitorNow(f, feed, fresh);
      if (flyer === now.bird && visitor === now.visitor) return;
      now = { bird: flyer, visitor };
      onChange(now);
    },
    hit: (p, min) => {
      const bird = middle('bird');
      if (bird && inside(tapBox(bird, 2 * BIRD.half, 2 * BIRD.body, min, sky), p)) return 'bird';
      const visitor = middle('visitor');
      const { w, h } = VISIT_MARK.figure;
      if (visitor && now.visitor && inside(tapBox(visitor, w, h, now.visitor.tapped ? 0 : min, sky), p))
        return 'visitor';
      return null;
    },
    destroy: () => {
      container.destroy({ children: true });
    },
  };
}
