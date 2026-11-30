// The navigation icons 16×16 (plan M4.5 UI-07, Q5): the five tabs of the sheet's bar (Хутір, Січ, Культура, Край, Ще),
// the HUD's settings gear, «Назад» and «Про гру». Drawn like the UI icons (`../../ui/icon`: the same outline, top-left
// light, ≤ 16 colours / 4 ramps) in a DOM-only `nav` atlas of their own: the `ui` sheet does not grow (its HUD icons
// went soft at 412@3.5 when it did), and Pixi loads only the world atlases. A tab icon stands over its label on the
// dark wood bar, also dimmed (an unselected tab): each is one bold silhouette with a pale or bright core, never a fine
// detail that only reads in colour. The gear is drawn, never the ⚙ glyph (Press Start 2P has none).
import type { SpriteGenerator } from '../../lib/types.ts';
import { Icon, ICON_FRAME, ICON_MARGIN, ICON_SIZE, paint } from '../../ui/icon/index.ts';

export const NAV_ICONS = [
  'tab-farm',
  'tab-sich',
  'tab-culture',
  'tab-kray',
  'tab-more',
  'gear',
  'back',
  'about',
] as const;
export type NavIconId = (typeof NAV_ICONS)[number];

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

/** Січ: the palisade (частокіл) of pointed stakes on a crossbeam, the crimson pennant over the middle stake. */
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
      P: ['wood', 5],
      L: ['wood', 4],
      B: ['wood', 3],
      D: ['wood', 2],
      w: ['wood', 1],
      C: ['crimson', 4],
      c: ['crimson', 2],
    },
  );
}

/**
 * Культура: the bandura upright — a pear-shaped body (rim dark, face light oak, lit upper left), the straight neck in its
 * upper left with a curled head and brass pegs, dark strings fanning from the neck to a low bridge, and the
 * приструнки (short treble strings) as dark dots along the right shoulder.
 */
function culture(i: Icon): void {
  const rows: readonly (readonly [number, number, number])[] = [
    [4, 5, 8],
    [5, 4, 10],
    [6, 3, 11],
    [7, 3, 12],
    [8, 3, 12],
    [9, 3, 12],
    [10, 3, 12],
    [11, 4, 11],
    [12, 5, 10],
    [13, 6, 9],
  ];
  const inBody = (x: number, y: number): boolean => rows.some(([ry, x0, x1]) => ry === y && x >= x0 && x <= x1);
  for (const [y, x0, x1] of rows)
    for (let x = x0; x <= x1; x++) {
      const lit = x + y < 15;
      const rim = !inBody(x - 1, y) || !inBody(x + 1, y) || !inBody(x, y - 1) || !inBody(x, y + 1);
      i.set(x, y, 'wood', rim ? (lit ? 3 : 1) : lit ? 5 : 4, { flat: true });
    }
  // The neck (lit edge, shade edge) down into the body; its curled head; two brass pegs.
  for (let y = 1; y <= 4; y++) {
    i.set(4, y, 'wood', 4, { flat: true });
    i.set(5, y, 'wood', 2, { flat: true });
  }
  i.set(3, 1, 'wood', 2, { flat: true });
  i.set(3, 2, 'wood', 2, { flat: true });
  i.set(6, 2, 'gold', 4, { flat: true });
  i.set(6, 3, 'gold', 3, { flat: true });
  // Three strings from the neck to the bridge; the low bridge; the приструнки on the treble shoulder.
  for (const end of [6, 8, 10])
    for (let y = 5; y <= 10; y++) i.set(5 + Math.round(((end - 5) * (y - 5)) / 5), y, 'wood', 1, { flat: true });
  for (let x = 6; x <= 10; x++) i.set(x, 11, 'wood', 1, { flat: true });
  for (const [x, y] of [
    [9, 5],
    [11, 7],
  ] as const)
    i.set(x, y, 'wood', 1, { flat: true });
}

/**
 * Край: a steppe kurgan — a low grassy dome (lit upper left) on the ground line, a stone baba (кам'яна баба) on its
 * crown: the land beyond the farm.
 */
function kray(i: Icon): void {
  paint(
    i,
    [
      '................',
      '................',
      '................',
      '.......Hh.......',
      '.......hs.......',
      '......HHhs......',
      '......HHss......',
      '......Hhss......',
      '.......Hs.......',
      '.....WWWVVg.....',
      '...WWVVVVVggg...',
      '..WVVVVVVVggfg..',
      '.WVVVVVVVVgggff.',
      '.VVVVVVVVggggff.',
      '.eeeeeeeeeeeeee.',
      '................',
    ],
    {
      H: ['stone', 5],
      h: ['stone', 4],
      s: ['stone', 3],
      W: ['grass', 6],
      V: ['grass', 5],
      g: ['grass', 4],
      f: ['grass', 3],
      e: ['earth', 2],
    },
  );
}

/** Ще: three pale beads (the «more» of every menu, drawn, not typed): 4×4 squares lit upper left, the outline rounds them. */
function more(i: Icon): void {
  const SHADE = [
    [6, 6, 5, 5],
    [6, 5, 5, 4],
    [5, 5, 4, 3],
    [5, 4, 3, 3],
  ] as const;
  for (const x0 of [1, 6, 11])
    SHADE.forEach((row, dy) => {
      row.forEach((s, dx) => {
        i.set(x0 + dx, 6 + dy, 'plaster', s, { flat: true });
      });
    });
}

/**
 * Налаштування: an iron gear — a round body with eight square teeth (straight and diagonal) and a hole at the hub,
 * shaded by the top-left gradient and edge light (the outline fills the hole). Px-centre distances only (no trig).
 */
function gear(i: Icon): void {
  i.fill(
    (x, y) => {
      const dx = x - 8;
      const dy = y - 8;
      const d2 = dx * dx + dy * dy;
      if (d2 <= 1.6 * 1.6) return false;
      if (d2 <= 4.6 * 4.6) return true;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      return d2 <= 7 * 7 && (ax < 1.6 || ay < 1.6 || Math.abs(ax - ay) < 1.2);
    },
    'stone',
    4,
    { cx: 8, cy: 8, r: 7 },
  );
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

const DRAW: Readonly<Record<NavIconId, (i: Icon) => void>> = {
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
    const shape = new Icon();
    DRAW[id](shape);
    for (const [k, p] of shape.finish(rampSize))
      buffer.set(ICON_MARGIN + (k % ICON_SIZE), ICON_MARGIN + Math.floor(k / ICON_SIZE), {
        ramp: p.ramp,
        shade: p.shade,
      });
  },
};

export default icon;
