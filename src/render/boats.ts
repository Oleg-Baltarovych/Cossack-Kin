// Boats on the Dnipro (plan M2-11, SPEC §3.0 «ріка — човни», §6.3 «брижі від човнів»). The river is painted by the
// water passes over the base world (water.ts), so a boat in the ground layer would vanish under it: boats and their
// ripple frames live in their own container in the world's top part (after the water, before the haze/light layer).
// Graded exactly like the land:
// - the same grading filter instance (one LUT, already blended for the time of day and the weather by `gradeCycle`;
//   its only positional term, the night light map, is read at the output px in worldRT, so the container's own bounds
//   as filter area give the same colours) —
//   +2 draw calls (the filter pass) only while a boat is on screen; off screen the container is not renderable;
// - in rain, the land's wet film (ink at `wetAlpha`, light layer, after the grade) never reaches the river rows, so the
//   hulls get their own: black silhouettes of the hull frames at that alpha, after the grade (`film`, ungraded). The
//   land's film is ink 1, not black: a hull ends at most ink 1 × alpha (≤ 0.04) darker than the same colour on land.
// Ripples are water, so they get no film; at dusk/night they switch to their `night` frames (crests a step lower).
// Positions are whole px from atmosphere time: still under «менше руху» and `?freeze`.
import { Container, Sprite, type Filter, type Texture } from 'pixi.js';
import type { Boat, River } from '../content/villages/khortytsia.layout.ts';
import { BOATS } from './atmosphere/config.ts';
import type { DayCycle } from './atmosphere/dayCycle.ts';
import { emissiveLevel } from './atmosphere/emissive.ts';
import { overlapsX } from './cull.ts';
import { wetAlpha } from './layers/rainLayer.ts';

/** Ripple frames per variant (generator `ripple`). */
const RIPPLE_FRAMES = 3;
/** Emissive level from which the ripples take their night frames (dusk on). */
const NIGHT_RIPPLES = 0.5;

/** Whole-px x offset of a drifting boat at time `seconds` (0 for a moored one): a slow swing on the stream. */
export function boatDrift(boat: Pick<Boat, 'drift'>, seconds: number): number {
  if (boat.drift === 0) return 0;
  const v = boat.drift * Math.sin((2 * Math.PI * seconds) / BOATS.driftPeriod);
  return Math.sign(v) * Math.round(Math.abs(v)) + 0; // + 0: no −0
}

/** Ripple frame at time `seconds`, phase-shifted per boat so two boats do not lap in step. */
export function rippleFrame(seconds: number, index: number): number {
  return (Math.floor(seconds * BOATS.rippleFps) + index) % RIPPLE_FRAMES;
}

/** The river's ice (M6-14, land 1): the shelf's tile along the bank and the frozen bay at the river's end. */
export interface Ice {
  readonly shelf: Texture;
  readonly bay: Texture;
  /** Multiplies the ice, as the snowed ground (render/season.ts `groundLight`). */
  readonly light: number;
}

/** Where the ice pieces start: shelf tiles of `tile` px from the river's start up to the bay of `bay` px at its end. */
export function icePieces(
  river: Pick<River, 'x0' | 'x1'>,
  tile: number,
  bay: number,
): { x: number; kind: 'shelf' | 'bay' }[] {
  const end = river.x1 - bay;
  const out: { x: number; kind: 'shelf' | 'bay' }[] = [];
  // Counted back from the bay, whose edge the tile meets; the first one may start left of the river (off the world).
  for (let x = end - tile; x > river.x0 - tile; x -= tile) out.push({ x, kind: 'shelf' });
  return [...out, { x: end, kind: 'bay' }];
}

export interface BoatsFx {
  /** The graded boats (hulls + ripples). */
  readonly container: Container;
  /** The rain film over the hulls: right after `container`, ungraded. */
  readonly film: Container;
  resize(horizon: number): void;
  /**
   * `seconds` = atmosphere time (0 under «менше руху»); the view's world x range for the on-screen test; `wet` = how
   * much of the rain falls (0…1): the film's share of its alpha.
   */
  update(seconds: number, cycle: DayCycle, camX: number, viewW: number, wet: number): void;
  /** The river under ice (null: open again). No boat is out then. */
  freeze(ice: Ice | null): void;
  destroy(): void;
}

/** A sprite of `texture` at its atlas anchor (every generated frame carries one; the default is the generators'). */
function anchored(texture: Texture): Sprite {
  const s = new Sprite({ texture, roundPixels: true });
  s.anchor.copyFrom(texture.defaultAnchor ?? { x: 0.5, y: 1 });
  return s;
}

export function createBoats(
  boats: readonly Boat[],
  river: River | null,
  frame: (name: string) => Texture,
  grade: Filter,
): BoatsFx {
  const container = new Container({ label: 'boats' });
  container.filters = [grade];
  const film = new Container({ label: 'boats-wet' });
  const ripples = {
    day: Array.from({ length: RIPPLE_FRAMES }, (_, i) => frame(`ripple.day/idle/0${String(i)}`)),
    night: Array.from({ length: RIPPLE_FRAMES }, (_, i) => frame(`ripple.night/idle/0${String(i)}`)),
  };
  const placed = boats.map((boat, index) => {
    const texture = frame(`${boat.sprite}/idle/00`);
    const hull = anchored(texture);
    const ripple = anchored(frame('ripple.day/idle/00'));
    const wet = anchored(texture);
    wet.tint = 0x000000;
    container.addChild(hull, ripple);
    film.addChild(wet);
    return { boat, index, hull, ripple, wet };
  });
  let horizon = 0;
  /** The ice on the water: made when the river freezes, gone when it opens. */
  let ice: {
    readonly shelf: Texture;
    readonly sheet: Container;
    readonly spans: readonly { x: number; w: number }[];
  } | null = null;
  const show = (out: boolean): void => {
    for (const { hull, ripple, wet } of placed) hull.visible = ripple.visible = wet.visible = out;
  };
  return {
    container,
    film,
    resize: (h) => {
      horizon = h;
      if (ice) ice.sheet.y = h;
    },
    freeze: (next) => {
      if (next?.shelf !== ice?.shelf) {
        ice?.sheet.destroy({ children: true });
        ice = null;
        if (next && river) {
          const sheet = new Container({ label: 'ice' });
          const spans = icePieces(river, next.shelf.width, next.bay.width).map(({ x, kind }) => {
            const s = new Sprite({ texture: next[kind], anchor: 0, roundPixels: true });
            s.x = x;
            sheet.addChild(s);
            return { x, w: next[kind].width };
          });
          sheet.y = horizon;
          container.addChildAt(sheet, 0);
          ice = { shelf: next.shelf, sheet, spans };
        }
        show(!ice);
      }
      if (ice && next) ice.sheet.tint = next.light;
    },
    update: (seconds, cycle, camX, viewW, wet) => {
      const set = emissiveLevel(cycle) >= NIGHT_RIPPLES ? ripples.night : ripples.day;
      if (ice) {
        container.renderable = ice.spans.some((s) => overlapsX(s.x, s.w, camX, camX + viewW));
        film.renderable = false;
        return;
      }
      let any = false;
      for (const { boat, index, hull, ripple, wet: hullFilm } of placed) {
        const x = boat.x + boatDrift(boat, seconds);
        const y = horizon + boat.ground;
        hull.position.set(x, y);
        ripple.position.set(x, y);
        hullFilm.position.set(x, y);
        const texture = set[rippleFrame(seconds, index)];
        if (texture && ripple.texture !== texture) ripple.texture = texture;
        // The ripples are the widest part, centred on the pivot.
        const w = ripple.texture.orig.width;
        any ||= overlapsX(x - Math.ceil(w / 2), w, camX, camX + viewW);
      }
      // No boat on screen: skip the container and its filter pass.
      container.renderable = any;
      film.renderable = any;
      film.visible = wet > 0;
      if (film.visible) film.alpha = wetAlpha(cycle) * wet;
    },
    destroy: () => {
      container.filters = [];
      container.destroy({ children: true });
      film.destroy({ children: true });
    },
  };
}
