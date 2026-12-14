// Святкові корогви — the shop's banners (plan M8-13, SPEC §4.2 «Набори косметики краю», §16: crimson and gold, no state
// symbols — a cross, the sun, stars, a river wave, nothing else). Each one swaps the Sich's `banner` cloth where it
// hangs: the same canvas, anchor (the hoist's top px) and 4 wind frames (`bannerOffset`), so the walls' gate (II–IV,
// `GATE_BANNER`) and the maidan's flagpole (III–IV, `FLAGPOLE_BANNER`) take it with no new numbers. `still` is the cloth
// without a wave, laid over the gate's painted корогва at walls I (it covers every px of that cloth — tested).
//   starter     «Святкова корогва» (the starter pack): the Host's cross, a gold edge along the top and a gold fringe on
//               the hem.
//   khortytsia  «Святковий хутір»: the cross with a gold sun at the hoist and three stars toward the free end.
// Land 2's «Рибальське свято» banner is `luh-festive-banner` (its own atlas, this painter).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import banner, { BANNER_CLOTH, BANNER_CROSS, BANNER_PAD, bannerOffset } from '../banner/index.ts';

export type FestiveBannerKind = 'starter' | 'khortytsia' | 'velykyi-luh';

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
export function paintFestiveBanner(cloth: Plot, kind: FestiveBannerKind, wave: (c: number) => number): void {
  const { w, h } = BANNER_CLOTH;
  const inNotch = (c: number, r: number): boolean =>
    c >= w - 3 && r > h / 2 - 1 && Math.abs(r - h * 0.75) < c - (w - 3) + 0.5;
  for (let c = 0; c < w; c++) {
    const dy = wave(c);
    const slope = wave(c + 1) - dy;
    for (let r = 0; r < h; r++) {
      if (inNotch(c, r)) continue;
      const fold = slope < 0 ? 4 : slope > 0 ? 2 : 3;
      let shade = r === h - 1 ? 2 : c === 0 ? 4 : fold;
      let ramp: 'crimson' | 'gold' = 'crimson';
      if (kind === 'starter' && r === 0) [ramp, shade] = ['gold', c === 0 ? 4 : 3];
      // The fringe: gold tassels on every other column of the hem, the hem's own crimson between.
      if (kind === 'starter' && r === h - 1 && c % 2 === 1) [ramp, shade] = ['gold', 2];
      // Land 2: a river wave across the cloth's lower third, under the cross.
      if (kind === 'velykyi-luh' && r === h - 3 + (c % 4 < 2 ? 0 : 1)) [ramp, shade] = ['gold', 3];
      cloth.set(c, BANNER_PAD + r + dy, ramp, shade);
    }
  }
  // The Host's cross, as the Sich banner draws it: one wave offset for the whole cross, so the crossbar stays a row.
  emblem(cloth, wave, BANNER_CROSS, [
    ...[-2, -1, 0, 1, 2].map((k) => [0, k, 'gold', k < 0 ? 4 : 3] as const),
    ...[-1, 1].map((k) => [k, -1, 'gold', 4] as const),
  ]);
  if (kind === 'khortytsia') {
    // The sun at the hoist: a 3×3 disc with a lit core; three stars toward the free end, above the notch.
    emblem(cloth, wave, { x: 2, y: 2 }, [
      [0, -1, 'gold', 4],
      [-1, 0, 'gold', 4],
      [0, 0, 'gold', 5],
      [1, 0, 'gold', 3],
      [0, 1, 'gold', 3],
    ]);
    for (const at of [
      { x: 9, y: 1 },
      { x: 11, y: 3 },
      { x: 9, y: 6 },
    ])
      emblem(cloth, wave, at, [[0, 0, 'gold', 4]]);
  }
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
      paintFestiveBanner(cloth, kind, (c) => (anim === 'still' ? 0 : bannerOffset(c, frame)));
      compose(buffer, [cloth.part(1, 1)], rampSize, { light: false, occlusion: false });
    },
  };
}

export default festiveBanner('khortytsia', 'festive-banner', ['starter', 'khortytsia']);
