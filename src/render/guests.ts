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
import { storkAt, storkSlot, type StorkFlight } from '../core/systems/stork.ts';
import type { AgentPose, VisitNow } from './agents/sim.ts';
import { BIRD, VISIT_MARK } from './atmosphere/config.ts';
import { crossing, homing, type BirdKind, type BirdPose, type BirdSky, type PerchSpot } from './birds.ts';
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
 * (`w` × `h`); near the edge of the view it moves in, so that a half-seen guest is as easy to hit as any.
 */
export function tapBox(middle: { x: number; y: number }, w: number, h: number, min: number, sky: BirdSky): TapBox {
  const bw = Math.max(w, Math.ceil(min));
  const bh = Math.max(h, Math.ceil(min));
  const x0 = Math.max(sky.x0, Math.min(sky.x0 + sky.w - bw, Math.round(middle.x - bw / 2)));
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

/** Where a caught bird goes: a stork to the nest while it stands, else the nearest free spot of its kind. */
export function perchOf(
  kind: BirdKind,
  land: VillageId,
  layout: Pick<WorldLayout, 'props'>,
  scene: Pick<SceneState, 'tiers' | 'variants'>,
  fromX: number,
  horizon: number,
): PerchSpot {
  if (kind === 'stork') {
    const nest = layout.props.find((p) => p.sprite === 'stork-nest');
    if (nest && plotShown(nest.plot, scene.tiers, scene.variants)) {
      const { dx, lift, facing } = PERCHES.nest;
      return { x: nest.x + dx, y: horizon + nest.ground - lift, facing };
    }
  }
  const [first, ...rest] = PERCHES[kind][land];
  const there = rest.filter((p) => p.plot === undefined || plotShown(p.plot, scene.tiers, scene.variants));
  const near = there.reduce((a, b) => (Math.abs(b.x - fromX) < Math.abs(a.x - fromX) ? b : a), first);
  return { x: near.x, y: horizon + near.ground - near.lift };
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
}

const frames = (frame: (name: string) => Texture, stem: string, n: number): Texture[] =>
  Array.from({ length: n }, (_, i) => frame(`${stem}/${String(i).padStart(2, '0')}`));

export function createGuests({ land, layout, frame, lessMotion, frozen, onChange, onTaken }: GuestsOptions): Guests {
  const birdFrames = (kind: BirdKind) => ({
    fly: frames(frame, `${kind}/fly`, 4),
    landing: frames(frame, `${kind}/landing`, BIRD.landFrames),
  });
  const textures = { stork: birdFrames('stork'), magpie: birdFrames('magpie') };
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
  const agentOf = new Map<VisitorId, number>();
  let hero = -1;
  layout.agents.forEach((a, i) => {
    if (a.routine === 'visitor') agentOf.set(a.visitor, i);
    if (a.routine === 'hero' && a.hero === 'kobzar') hero = i;
  });

  const clock = createGameClock(frozen);
  let feed: GuestFeed | null = null;
  /** The free bird of the last frame. */
  let flying: { slot: number; pose: BirdPose; kind: BirdKind } | null = null;
  /** The caught one: from where and when (game ms) it went to its perch. */
  let caught: { slot: number; kind: BirdKind; from: { x: number; y: number }; at: number; spot: PerchSpot } | null =
    null;
  let now: GuestsNow = NO_GUESTS;
  let birdBox: BirdPose | null = null;
  let guestPose: AgentPose | null = null;
  let sky: BirdSky = { x0: 0, w: 0, top: 0, horizon: 0 };

  const showBird = (kind: BirdKind, pose: BirdPose | null, tint: number): void => {
    const texture = pose ? textures[kind][pose.anim][pose.frame] : undefined;
    bird.visible = texture !== undefined;
    if (!texture || !pose) return;
    bird.texture = texture;
    bird.tint = tint;
    bird.anchor.copyFrom(texture.defaultAnchor ?? { x: 0.5, y: 1 });
    bird.position.set(pose.x, pose.y);
    // The frames face left.
    bird.scale.x = -pose.facing;
  };

  const birdNow = (f: GuestFrame, from: GuestFeed, t: number): GuestsNow['bird'] => {
    birdBox = null;
    const still = lessMotion();
    const flight: StorkFlight | null = storkAt(from.seed, t);
    const done = from.caught() >= storkSlot(t);
    if (flight && !done) {
      const kind: BirdKind = f.winter ? 'magpie' : 'stork';
      const pose = crossing(kind, flight.slot, (t - flight.start) / 1000, f.sky, still);
      flying = { slot: flight.slot, pose, kind };
      caught = null;
      showBird(kind, pose, mixColor(0xffffff, night.free, f.night));
      birdBox = pose;
      return { kind, slot: flight.slot };
    }
    // Caught on this screen: off to its perch from where it was. A catch this screen did not see (a load) leaves none.
    if (done && flying?.slot === storkSlot(t)) {
      const { slot, kind, pose } = flying;
      caught = { slot, kind, from: pose, at: t, spot: perchOf(kind, land, layout, f.scene, pose.x, f.sky.horizon) };
      if (!frozen) onTaken(pose.x, pose.y - BIRD.body);
    }
    flying = null;
    // On a frozen clock it stands on its perch at once.
    const pose = caught && homing(caught.kind, caught.from, caught.spot, (t - caught.at) / 1000, still || frozen);
    if (!pose) caught = null;
    showBird(caught?.kind ?? 'stork', pose, mixColor(0xffffff, night.home, f.night));
    return null;
  };

  const visitorNow = (f: GuestFrame, from: GuestFeed): GuestsNow['visitor'] => {
    const v = f.visit;
    const of = (id: number | undefined): AgentPose | undefined => f.poses.find((p) => p.id === id);
    // The wandering кобзар may still finish a visit he took up before the hero came.
    const pose = v ? (of(agentOf.get(v.visitor)) ?? (v.visitor === 'kobzar' ? of(hero) : undefined)) : undefined;
    guestPose = pose ?? null;
    sign.visible = pose !== undefined;
    if (!v || !pose) return null;
    const tapped = from.tapped() >= v.slot;
    if (tapped && now.visitor?.slot === v.slot && !now.visitor.tapped && !frozen)
      onTaken(pose.x, f.sky.horizon + pose.ground - VISIT_MARK.lift);
    const up = !tapped && !lessMotion() && Math.floor(f.seconds / VISIT_MARK.bobS) % 2 === 1 ? 1 : 0;
    sign.texture = tapped ? signs.done : signs.ask;
    sign.position.set(pose.x, f.sky.horizon + pose.ground - VISIT_MARK.lift - up);
    const last = now.visitor;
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
      if (from !== feed) {
        feed = from;
        flying = null;
        caught = null;
      }
      if (!feed) {
        bird.visible = false;
        sign.visible = false;
        birdBox = null;
        guestPose = null;
      }
      const seen = feed && birdNow(f, feed, clock(feed, f.seconds));
      const next: GuestsNow = {
        bird: seen && now.bird?.slot === seen.slot && now.bird.kind === seen.kind ? now.bird : seen,
        visitor: feed && visitorNow(f, feed),
      };
      if (next.bird === now.bird && next.visitor === now.visitor) return;
      now = next;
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
