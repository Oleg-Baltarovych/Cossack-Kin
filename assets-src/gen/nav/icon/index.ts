// The navigation icons 16×16 (plan M4.5 UI-07, Q5): the five tabs of the sheet's bar (Хутір, Січ, Культура, Край, Ще),
// the HUD's settings gear, «Назад» and «Про гру». Drawn like the UI icons (`../../ui/icon`: the same outline, top-left
// light, ≤ 16 colours / 4 ramps) in a DOM-only `nav` atlas of their own: the `ui` sheet does not grow (its HUD icons
// went soft at 412@3.5 when it did), and Pixi loads only the world atlases. A tab icon stands over its label on the
// dark wood bar, also dimmed (an unselected tab): each is one bold silhouette with a pale or bright core, never a fine
// detail that only reads in colour. The gear is drawn, never the ⚙ glyph (Press Start 2P has none).
import type { SpriteGenerator } from '../../lib/types.ts';
import { Icon, ICON_FRAME, ICON_MARGIN, ICON_SIZE, paint } from '../../ui/icon/index.ts';

/** The icons as drawn. */
const DRAWN = ['tab-farm', 'tab-sich', 'tab-culture', 'tab-kray', 'tab-more', 'gear', 'back', 'about'] as const;
type DrawnId = (typeof DRAWN)[number];
/**
 * Every tab icon also comes as `<id>-dim` (an unselected tab; art-director UI-07): the same pixels at full opacity, the
 * fills remapped to two stone tones by their shade, the ink kept — crisp, unlike CSS opacity or a filter.
 */
export const NAV_ICONS = [
  ...DRAWN,
  'tab-farm-dim',
  'tab-sich-dim',
  'tab-culture-dim',
  'tab-kray-dim',
  'tab-more-dim',
] as const;
export type NavIconId = (typeof NAV_ICONS)[number];
const DIM_SUFFIX = '-dim';
/** A dim icon's fill in the lighter half of its ramp turns `DIM_LIGHT`, the rest `DIM_DARK` (stone shades). */
const DIM_LIGHT = 3;
const DIM_DARK = 2;

/** Хутір: a stout sheaf of wheat (ears fanned, a straw band, the stalks splayed) standing on a strip of the field. */
function farm(i: Icon): void {
  paint(
    i,
    [
      '................',
      '......T..T......',
      '....T.tTTt.T....',
      '...TtTtTtTtTu...',
      '..TtTtTtTtTuTu..',
      '...tTtTtTtuTu...',
      '....SsSsSsds....',
      '.....SsSsdd.....',
      '.....bbbbbb.....',
      '.....SsSsdd.....',
      '....SsSsSsdd....',
      '...SsSsSsSsdd...',
      '.GGSsSsSsSsddgg.',
      '.EeEeEeEeEeEeEe.',
      '.eeeeeeeeeeeeee.',
      '................',
    ],
    {
      T: ['thatch', 6],
      t: ['thatch', 5],
      u: ['thatch', 4],
      S: ['thatch', 4],
      s: ['thatch', 3],
      d: ['thatch', 2],
      b: ['thatch', 1],
      G: ['grass', 5],
      g: ['grass', 3],
      E: ['earth', 4],
      e: ['earth', 2],
    },
  );
}

/**
 * Січ: the palisade (частокіл) of pointed stakes on a crossbeam — each stake with a light edge down its left and a lit
 * tip — and a pennant in the darker crimson over the middle stake.
 */
function sich(i: Icon): void {
  paint(
    i,
    [
      '................',
      '.......wCCCc....',
      '.......wCCc.....',
      '.......wc.......',
      '.......P........',
      '....P..LD.P.....',
      '.P..LD.LD.LD.P..',
      '.LD.LD.LD.LD.LD.',
      '.LD.LD.LD.LD.LD.',
      '.BBBBBBBBBBBBBB.',
      '.LD.LD.LD.LD.LD.',
      '.LD.LD.LD.LD.LD.',
      '.LD.LD.LD.LD.LD.',
      '.LD.LD.LD.LD.LD.',
      '.LD.LD.LD.LD.LD.',
      '................',
    ],
    {
      P: ['wood', 6],
      L: ['wood', 5],
      B: ['wood', 4],
      D: ['wood', 3],
      w: ['wood', 1],
      C: ['crimson', 3],
      c: ['crimson', 2],
    },
  );
}

/**
 * Культура: the bandura upright — a round body 11 px tall bulging to the treble (right) side, a 1-px wood rim lit upper
 * left round a plaster soundboard, a short neck and head in its upper left with a crimson ribbon, five ink strings
 * fanning from the neck to the bridge and a 2×2 ink rosette. No gold (ADR 014: gold = buy/claim only).
 */
function culture(i: Icon): void {
  const rows: readonly (readonly [number, number, number])[] = [
    [4, 6, 10],
    [5, 4, 12],
    [6, 3, 13],
    [7, 3, 13],
    [8, 2, 13],
    [9, 2, 13],
    [10, 2, 13],
    [11, 2, 13],
    [12, 3, 12],
    [13, 4, 11],
    [14, 6, 9],
  ];
  const inBody = (x: number, y: number): boolean => rows.some(([ry, x0, x1]) => ry === y && x >= x0 && x <= x1);
  for (const [y, x0, x1] of rows)
    for (let x = x0; x <= x1; x++) {
      const rim = !inBody(x - 1, y) || !inBody(x + 1, y) || !inBody(x, y - 1) || !inBody(x, y + 1);
      if (rim) i.set(x, y, 'wood', x + y < 16 ? 4 : 2, { flat: true });
      else i.set(x, y, 'plaster', x + y < 13 ? 6 : x + y > 19 ? 4 : 5, { flat: true });
    }
  // The neck (3 px: lit edge, shade edge) into the body's upper left, the 2-px head, the crimson ribbon.
  for (let y = 3; y <= 5; y++) {
    i.set(3, y, 'wood', 4, { flat: true });
    i.set(4, y, 'wood', 2, { flat: true });
  }
  for (const [x, y] of [
    [2, 1],
    [3, 1],
    [2, 2],
    [3, 2],
  ] as const)
    i.set(x, y, 'wood', x === 2 ? 4 : 2, { flat: true });
  i.set(5, 3, 'crimson', 3, { flat: true });
  // Five strings fanning from the neck to the bridge (a dark wedge at the neck, spread at the bridge), the bridge, and
  // the 2×2 rosette on the treble shoulder, clear of the strings.
  for (const end of [4, 6, 8, 10, 12])
    for (let y = 6; y <= 11; y++) i.set(4 + Math.round(((end - 4) * (y - 6)) / 5), y, 'ink', 1, { flat: true });
  for (let x = 4; x <= 12; x++) i.set(x, 12, 'wood', 2, { flat: true });
  for (const [x, y] of [
    [10, 6],
    [11, 6],
    [10, 7],
    [11, 7],
  ] as const)
    i.set(x, y, 'ink', 2, { flat: true });
}

/**
 * Край: a steppe kurgan — a low, wide grassy mound (lit upper left) on the ground line, a stone baba (кам'яна баба) on its
 * crown: 3 px wide, a notch between head and shoulders, a plaster highlight down her left.
 */
function kray(i: Icon): void {
  paint(
    i,
    [
      '................',
      '................',
      '................',
      '................',
      '................',
      '.......phs......',
      '.......phs......',
      '........h.......',
      '.......phs......',
      '.......phs......',
      '.......phs......',
      '....WWWVVggg....',
      '..WWVVVVVVggff..',
      '.WVVVVVVVVgggff.',
      '.eeeeeeeeeeeeee.',
      '................',
    ],
    {
      p: ['plaster', 5],
      h: ['stone', 4],
      s: ['stone', 2],
      W: ['grass', 6],
      V: ['grass', 5],
      g: ['grass', 4],
      f: ['grass', 3],
      e: ['grass', 2],
    },
  );
}

/** One bead of «Ще»: 4×4 without its corners; a plaster highlight at the top left, a wood px at the bottom right. */
const BEAD = ['.bb.', 'bHbb', 'bbWb', '.bb.'] as const;

/** Ще: three pale beads (the «more» of every menu, drawn, not typed), 2 px apart across the full 16-px width. */
function more(i: Icon): void {
  for (const x0 of [0, 6, 12])
    BEAD.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) {
        const c = row.charAt(dx);
        if (c === 'H') i.set(x0 + dx, 6 + dy, 'plaster', 6, { flat: true });
        else if (c === 'W') i.set(x0 + dx, 6 + dy, 'wood', 6, { flat: true });
        else if (c === 'b') i.set(x0 + dx, 6 + dy, 'plaster', 5, { flat: true });
      }
    });
}

/**
 * Налаштування: an iron gear — a round body with eight 2×2 teeth (straight and diagonal) and a round hole at the hub.
 * The mask is symmetric across both axes and both diagonals; the shading is lit upper left (the outline fills the hole).
 */
const GEAR = [
  '................',
  '.......##.......',
  '.......##.......',
  '...##.####.##...',
  '...##########...',
  '....########....',
  '...####..####...',
  '.#####....#####.',
  '.#####....#####.',
  '...####..####...',
  '....########....',
  '...##########...',
  '...##.####.##...',
  '.......##.......',
  '.......##.......',
  '................',
] as const;

function gear(i: Icon): void {
  // `fill` passes px centres (x + 0.5).
  i.fill((x, y) => GEAR[Math.floor(y)]?.charAt(Math.floor(x)) === '#', 'stone', 4, { cx: 8, cy: 8, r: 7 });
}

/** Назад: a bold pale arrow pointing left (a wide head, a 4-px shaft). */
function back(i: Icon): void {
  const rows: readonly (readonly [number, number, number])[] = [
    [2, 6, 6],
    [3, 5, 6],
    [4, 4, 6],
    [5, 3, 6],
    [6, 2, 13],
    [7, 1, 13],
    [8, 1, 13],
    [9, 2, 13],
    [10, 3, 6],
    [11, 4, 6],
    [12, 5, 6],
    [13, 6, 6],
  ];
  for (const [y, x0, x1] of rows)
    for (let x = x0; x <= x1; x++) i.set(x, y, 'plaster', y <= 6 ? 6 : y >= 9 ? 4 : 5, { flat: true });
}

/** Про гру: a blue medallion with a pale «і» (the info mark of every app, drawn, not typed). */
function about(i: Icon): void {
  i.disc(8, 8, 6.6, 'water', 4);
  for (const [x, y, s] of [
    [7, 4, 6],
    [8, 4, 6],
    [7, 5, 5],
    [8, 5, 5],
    [6, 7, 6],
    [7, 7, 6],
    [8, 7, 6],
    [7, 8, 6],
    [8, 8, 5],
    [7, 9, 6],
    [8, 9, 5],
    [7, 10, 6],
    [8, 10, 5],
    [6, 11, 6],
    [7, 11, 6],
    [8, 11, 5],
    [9, 11, 5],
  ] as const)
    i.set(x, y, 'plaster', s, { flat: true });
}

const DRAW: Readonly<Record<DrawnId, (i: Icon) => void>> = {
  'tab-farm': farm,
  'tab-sich': sich,
  'tab-culture': culture,
  'tab-kray': kray,
  'tab-more': more,
  gear,
  back,
  about,
};

const icon: SpriteGenerator = {
  atlas: 'nav',
  // Frames `nav-icon.<id>/idle/00` (src/ui/icons.ts reads that prefix); generator ids are unique (load.ts).
  id: 'nav-icon',
  size: { w: ICON_FRAME, h: ICON_FRAME },
  frames: { idle: 1 },
  variants: NAV_ICONS,
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, buffer, rampSize }) {
    const id = NAV_ICONS.find((x) => x === variant);
    if (!id) throw new Error(`nav icon: unknown variant ${String(variant)}`);
    const dim = id.endsWith(DIM_SUFFIX);
    const base = dim ? id.slice(0, -DIM_SUFFIX.length) : id;
    const drawn = DRAWN.find((x) => x === base);
    if (!drawn) throw new Error(`nav icon: nothing drawn for ${id}`);
    const shape = new Icon();
    DRAW[drawn](shape);
    for (const [k, p] of shape.finish(rampSize)) {
      const shade = dim && p.ramp !== 'ink' ? (p.shade * 2 >= rampSize(p.ramp) - 1 ? DIM_LIGHT : DIM_DARK) : p.shade;
      buffer.set(ICON_MARGIN + (k % ICON_SIZE), ICON_MARGIN + Math.floor(k / ICON_SIZE), {
        ramp: dim && p.ramp !== 'ink' ? 'stone' : p.ramp,
        shade,
      });
    }
  },
};

export default icon;
