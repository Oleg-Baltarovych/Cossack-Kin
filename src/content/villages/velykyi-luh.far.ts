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
    willows: [60, 210, 380, 560, 640],
  },
  // Томаківка, the isle-hill (≈ 80 m over the floodplain): one wooded dome on the Sich's side, a low second isle.
  {
    kind: 'isle',
    layer: 'far',
    depth: 1.3,
    seed: 43,
    hills: [
      [430, 640, 34],
      [150, 230, 12],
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
    willows: [40, 120, 260, 330, 520, 610, 800, 900, 1080],
  },
];
