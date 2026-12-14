// Святкові корогви — the shop's banners (plan M8-13, SPEC §4.2 «Набори косметики краю», §16: crimson and gold, no state
// symbols — a cross, the sun and the moon, a river wave, nothing else; no stars: a gold sun with stars on red read as a
// state flag at game scale, art-director M8-13). Each one swaps the Sich's `banner` cloth where it
// hangs: the same canvas, anchor (the hoist's top px) and 4 wind frames (`bannerOffset`), so the walls' gate (II–IV,
// `GATE_BANNER`) and the maidan's flagpole (III–IV, `FLAGPOLE_BANNER`) take it with no new numbers. `still` is the cloth
// without a wave, laid over the gate's painted корогва at walls I (it covers every px of that cloth — tested).
// Each one's cue (art-director M8-13), readable on the walls where it is small:
//   starter     «Святкова корогва» (the starter pack): the Host's cross, a gold edge along the top, a gold fringe on
//               the hem.
//   khortytsia  «Святковий хутір»: a gold hoist edge, the cross between a gold sun (at the hoist) and a crescent, horns
//               up (above the swallowtail), a twisted gold-and-white streamer at the finial.
//   velykyi-luh «Рибальське свято» (`luh-festive-banner`, its own atlas, this painter): a gold river wave under the
//               cross, the same streamer, the upper tail cut short so the gold-tipped lower tail flies longer (M8-14).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { finialStreamers } from '../../lib/recipes-festive.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import banner, { BANNER_CLOTH, BANNER_CROSS, BANNER_PAD, bannerOffset } from '../banner/index.ts';

export type FestiveBannerKind = 'starter' | 'khortytsia' | 'velykyi-luh';

/** Columns the land-2 banner's upper tail is cut short by (its lower tail flies longer). */
const LUH_TAIL_CUT = 2;

/** A small rigid emblem (cloth-local px) riding one column's wave, so it never breaks across a fold. */
function emblem(
  cloth: Plot,
  wave: (c: number) => number,
  at: { readonly x: number; readonly y: number },
  px: readonly (readonly [number, number, 'gold', number])[],
): void {
  const lift = wave(at.x);
  for (const [dx, dy, ramp, shade] of px) cloth.set(at.x + dx, BANNER_PAD + at.y + dy + lift, ramp, shade);
}

/**
 * Paints a festive banner's cloth into `cloth` (canvas px: the hoist column 0, the cloth's top at `BANNER_PAD`), each
 * column `wave(c)` rows off: the Sich banner's crimson folds, swallowtail and gold cross, then the kind's own gold.
 */
export function paintFestiveBanner(
  cloth: Plot,
  kind: FestiveBannerKind,
  wave: (c: number) => number,
  frame: number,
): void {
  const { w, h } = BANNER_CLOTH;
  const inNotch = (c: number, r: number): boolean =>
    c >= w - 3 && r > h / 2 - 1 && Math.abs(r - h * 0.75) < c - (w - 3) + 0.5;
  for (let c = 0; c < w; c++) {
    const dy = wave(c);
    const slope = wave(c + 1) - dy;
    for (let r = 0; r < h; r++) {
      if (inNotch(c, r)) continue;
      // «Рибальське свято» (art-director M8-14: at phone scale it read as the starter's): the upper tail cut 2 columns
      // short, so the lower tail flies longer, its end gold-tipped — a silhouette the starter's square fly lacks.
      if (kind === 'velykyi-luh' && c >= w - LUH_TAIL_CUT && r < h / 2 - 1) continue;
      const fold = slope < 0 ? 4 : slope > 0 ? 2 : 3;
      let shade = r === h - 1 ? 2 : c === 0 ? 4 : fold;
      let ramp: 'crimson' | 'gold' = 'crimson';
      if (kind === 'starter' && r === 0) [ramp, shade] = ['gold', c === 0 ? 4 : 3];
      // «Святковий хутір»: a gold hoist edge (a step darker than the sun beside it, so the two stay apart).
      if (kind === 'khortytsia' && c === 0) [ramp, shade] = ['gold', 2];
      // The fringe: gold tassels on every other column of the hem, the hem's own crimson between.
      if (kind === 'starter' && r === h - 1 && c % 2 === 1) [ramp, shade] = ['gold', 2];
      // Land 2: a river wave across the cloth's lower third, under the cross.
      if (kind === 'velykyi-luh' && r === h - 3 + (c % 4 < 2 ? 0 : 1)) [ramp, shade] = ['gold', 3];
      if (kind === 'velykyi-luh' && c === w - 1 && r > h / 2) [ramp, shade] = ['gold', 4];
      cloth.set(c, BANNER_PAD + r + dy, ramp, shade);
    }
  }
  // The Host's cross, as the Sich banner draws it: one wave offset for the whole cross, so the crossbar stays a row.
  emblem(cloth, wave, BANNER_CROSS, [
    ...[-2, -1, 0, 1, 2].map((k) => [0, k, 'gold', k < 0 ? 4 : 3] as const),
    ...[-1, 1].map((k) => [k, -1, 'gold', 4] as const),
  ]);
  if (kind === 'khortytsia') {
    // The sun at the hoist: a full 3×3 disc (a plus would read as a second cross), lit core, darker lower right; its
    // rows 0–2 keep it a diagonal px off the crossbar (row 3).
    emblem(cloth, wave, { x: 2, y: 1 }, [
      [-1, -1, 'gold', 3],
      [0, -1, 'gold', 4],
      [1, -1, 'gold', 3],
      [-1, 0, 'gold', 4],
      [0, 0, 'gold', 5],
      [1, 0, 'gold', 3],
      [-1, 1, 'gold', 3],
      [0, 1, 'gold', 3],
      [1, 1, 'gold', 2],
    ]);
    // The crescent, horns up, over the swallowtail: riding column 10's wave it stays on the cloth in every frame
    // (its columns 9–12 move up to 2 rows apart: at rows 2–3 every px stays inside the cloth, above the notch, in all 4 frames).
    emblem(cloth, wave, { x: 10, y: 2 }, [
      [-1, 0, 'gold', 4],
      [2, 0, 'gold', 4],
      [0, 1, 'gold', 3],
      [1, 1, 'gold', 3],
    ]);
  }
  if (kind !== 'starter') finialStreamers(cloth, frame);
}

/** A festive banner generator: the Sich banner's canvas and anchor, its 4 wind frames and the flat `still` cloth. */
export function festiveBanner(
  atlas: string,
  id: string,
  kinds: readonly FestiveBannerKind[],
  single?: FestiveBannerKind,
): SpriteGenerator {
  return {
    atlas,
    id,
    size: banner.size,
    frames: { idle: 4, still: 1 },
    ...(single === undefined ? { variants: kinds } : {}),
    ...(banner.anchor ? { anchor: banner.anchor } : {}),
    generate(_rng, { variant, anim, frame, buffer, rampSize }) {
      const kind = single ?? kinds.find((k) => k === variant);
      if (!kind) throw new Error(`${id}: unknown variant ${String(variant)}`);
      const cloth = new Plot();
      paintFestiveBanner(
        cloth,
        kind,
        (c) => (anim === 'still' ? 0 : bannerOffset(c, frame)),
        anim === 'still' ? 0 : frame,
      );
      compose(buffer, [cloth.part(1, 1)], rampSize, { light: false, occlusion: false });
    },
  };
}

export default festiveBanner('khortytsia', 'festive-banner', ['starter', 'khortytsia']);
