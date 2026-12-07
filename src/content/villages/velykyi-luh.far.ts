// Far planes of Великий Луг (plan M5-11, SPEC §3.7 «плавні, протоки, острів-гора»; ART-BIBLE §8.4), painted by
// render/atmosphere/landscapePaint.ts in the sky's colours like land 1's. Land 2's world layout (M5-14) takes them as
// its `farPlanes`; until then only the tests and the preview tool read this file (not in the start bundle).
// Units: px of the plane's own layer (far 0.2 ≈ 695 px, mid 0.5 ≈ 1140 px on a 1920-px world, like land 1).
import type { FarPlane } from './khortytsia.layout.ts';

export const LUH_FAR_PLANES: readonly FarPlane[] = [
  // The far bank: the плавні to the horizon — long reed beds, open water between them, a few lone willows.
  {
    kind: 'reeds',
    layer: 'far',
    depth: 0.7,
    seed: 41,
    beds: [
      [0, 120],
      [134, 300],
      [310, 470],
      [492, 700],
    ],
    willows: [52, 61, 230, 402, 590],
  },
  // Томаківка, the isle-hill: a low, flat-topped wooded mound (flanks ≤ 1:5 — a peak doubled by its reflection read
  // as a kite, art-director M5-11) on the Sich's side, and a lower second isle.
  {
    kind: 'isle',
    layer: 'far',
    depth: 1.9,
    seed: 43,
    hills: [
      [380, 660, 12],
      [150, 230, 6],
    ],
  },
  // Nearer: reed beds and willows along the channels, the mid plane (land 1's groves stand here).
  {
    kind: 'reeds',
    layer: 'mid',
    depth: 2.1,
    seed: 47,
    beds: [
      [0, 160],
      [190, 420],
      [450, 700],
      [740, 980],
      [1010, 1140],
    ],
    willows: [40, 47, 260, 330, 337, 610, 800, 1080],
  },
];
