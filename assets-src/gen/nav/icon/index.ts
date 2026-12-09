// The navigation icons 16×16 (plan M4.5 UI-07, Q5): the five tabs of the sheet's bar (Хутір, Січ, Культура, Край, Ще),
// the HUD's settings gear, «Назад» and «Про гру». Drawn like the UI icons (`../../ui/icon`: the same outline, top-left
// light, ≤ 16 colours / 4 ramps) in a DOM-only `nav` atlas of their own: the `ui` sheet does not grow (its HUD icons
// went soft at 412@3.5 when it did), and Pixi loads only the world atlases. A tab icon stands over its label on the
// dark wood bar, also dimmed (an unselected tab): each is one bold silhouette with a pale or bright core, never a fine
// detail that only reads in colour. The gear is drawn, never the ⚙ glyph (Press Start 2P has none).
import type { SpriteGenerator } from '../../lib/types.ts';
import { Icon, ICON_FRAME, ICON_MARGIN, ICON_SIZE, paint } from '../../ui/icon/index.ts';

/** The icons as drawn. */
const DRAWN = [
  'tab-farm',
  'tab-sich',
  'tab-culture',
  'tab-kray',
  'tab-more',
  'gear',
  'back',
  'about',
  'power',
] as const;
type DrawnId = (typeof DRAWN)[number];
/**
 * Every tab icon also comes as `<id>-dim` (an unselected tab; art-director UI-07): the same pixels at full opacity, the
 * fills remapped to two stone tones by their shade (a crimson accent to a darker third), the ink kept — crisp, unlike
 * CSS opacity or a filter.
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
/** A dim icon's crimson accent (the Sich pennant, the kobza's tassel) turns stone 1, apart from the stakes and wood. */
const DIM_ACCENT = 1;
/**
 * A dim icon's pale line or path (plaster: the kobza's strings and pegs, the beads; earth: the steppe road) turns the
 * lightest dim tone, stone 4, so it still parts from the stone-2/3 body it crosses (art-director UI-07).
 */
export const DIM_PALE_RAMPS: ReadonlySet<string> = new Set(['plaster', 'earth']);
const DIM_PALE = 4;
/** Only their light shades are lines or paths (art-director UI-08: the Хутір soil's dark row stays a body tone). */
export const DIM_PALE_MIN = 3;
/** A dim icon's darkest fills (shade ≤ 1: the sheaf's band, a shadow) take the accent's stone 1, so a tie still reads. */
export const DIM_DARKEST_MAX = 1;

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
 * Культура: a kobza in diagonal profile (art-director UI-07: a bandura read as a skull at 16 px) — a warm wood bowl
 * (lit arc upper left, shaded crescent lower right) with one 2×2 sound hole, a 2-px neck rising to the right under a
 * pale line that is both its strings and its highlight, the pegbox bent back with two pale pegs, a crimson tassel.
 */
function culture(i: Icon): void {
  paint(
    i,
    [
      '................',
      '............PPPp',
      '............PPP.',
      '............PPPp',
      '...........sN.c.',
      '..........sN..c.',
      '..........sN..c.',
      '.........sN.....',
      '........sN......',
      '...LLBBsN.......',
      '..LBHHBsB.......',
      '..LBHHBsD.......',
      '..BBBBBsD.......',
      '...BBDD.........',
      '................',
      '................',
    ],
    {
      L: ['wood', 6],
      B: ['wood', 4],
      D: ['wood', 2],
      N: ['wood', 2],
      P: ['wood', 3],
      p: ['plaster', 6],
      s: ['plaster', 5],
      H: ['ink', 0],
      c: ['crimson', 3],
    },
  );
}

/**
 * Край: a kurhan (steppe burial mound) under a stone cross — a landmark at the box's full height (art-director M5-15:
 * the low mound alone read as a hat on its side). The mound rises from the ground band (a long lit slope to the left, a
 * short shaded one to the right), the cross is pale stone (lit left column, shaded right) so it stays light when dimmed,
 * and an earth road winds in from the front (2 px, its upper-left edge lit). A cross, not a stone baba: at 16 px she
 * read as a pole (art-director UI-07).
 */
function kray(i: Icon): void {
  paint(
    i,
    [
      '................',
      '.......Aa.......',
      '.....AAAaaa.....',
      '.......Aa.......',
      '.......Aa.......',
      '......TVVm......',
      '.....TVVVVm.....',
      '....TVVVVVmd....',
      '...TVVVVVVVmd...',
      '..TVVVVVVVVVmd..',
      '.TVVVVVVVVVVVmd.',
      'GGGGGLGGGGGGGGGG',
      'gggLRggggggggggg',
      'ggLRgggggggggggg',
      'eLReeeeeeeeeeeee',
      '................',
    ],
    {
      A: ['plaster', 6],
      a: ['plaster', 4],
      T: ['grass', 6],
      V: ['grass', 5],
      m: ['grass', 3],
      d: ['grass', 2],
      G: ['grass', 5],
      g: ['grass', 3],
      e: ['grass', 1],
      L: ['earth', 5],
      R: ['earth', 4],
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

/**
 * Сила (the HUD's army power, UI-09; art-director review): two crossed shablias. Each blade runs 1:1 from its hilt and
 * flares outward at the tip: its last 3 px stand 1 px past the straight diagonal, so the tips spread apart (a sabre's
 * bend in the silhouette, not a «×»); light steel on its outer edge, mid-grey on the inner, the left-to-right blade on
 * top (the other darkens where it passes under). Dark-iron crossguards (3-px bars, 2 px thick, lit top row); 2-px
 * wooden grips with one light-brown px at their top left, an ink line down both sides (they part from the brown bar)
 * and a 2×1 light-brown pommel at the end. No gold (ADR 014); steel on the ink outline like the defence shield.
 */
function power(i: Icon): void {
  paint(
    i,
    [
      '................',
      '.S............S.',
      '.Sm..........mS.',
      '...Sm......mS...',
      '....Sm....mS....',
      '.....Sm..mS.....',
      '......SdmS......',
      '.......mS.......',
      '......mSdm......',
      '.....mS..Sm.....',
      '....GGG..GGG....',
      '....ggg..ggg....',
      '...HW......HW...',
      '..Ww........Ww..',
      '.Ww..........Ww.',
      'PP............PP',
    ],
    {
      S: ['stone', 6],
      m: ['stone', 4],
      d: ['stone', 2],
      G: ['stone', 2],
      g: ['stone', 1],
      H: ['wood', 5],
      W: ['wood', 3],
      w: ['wood', 2],
      P: ['wood', 6],
    },
  );
  // The grips' ink sides: outline px (not solid, so `finish` lays no second ring around them).
  for (const [x, y] of [
    [2, 12],
    [5, 12],
    [1, 13],
    [4, 13],
    [0, 14],
    [3, 14],
    [10, 12],
    [13, 12],
    [11, 13],
    [14, 13],
    [12, 14],
    [15, 14],
  ] as const)
    i.set(x, y, 'ink', 1, { flat: true, solid: false });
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
  power,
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
      const shade =
        !dim || p.ramp === 'ink'
          ? p.shade
          : p.ramp === 'crimson'
            ? DIM_ACCENT
            : DIM_PALE_RAMPS.has(p.ramp) && p.shade >= DIM_PALE_MIN
              ? DIM_PALE
              : p.shade <= DIM_DARKEST_MAX
                ? DIM_ACCENT
                : p.shade * 2 >= rampSize(p.ramp) - 1
                  ? DIM_LIGHT
                  : DIM_DARK;
      buffer.set(ICON_MARGIN + (k % ICON_SIZE), ICON_MARGIN + Math.floor(k / ICON_SIZE), {
        ramp: dim && p.ramp !== 'ink' ? 'stone' : p.ramp,
        shade,
      });
    }
  },
};

export default icon;
