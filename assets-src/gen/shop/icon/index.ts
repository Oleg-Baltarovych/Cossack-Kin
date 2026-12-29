// The shop's icons 16×16 (plan M8-13, «Крамниця» M8-12): the menu entry, the three pysanky sinks and the Play products,
// replacing M8-12's borrowed placeholders. Drawn like the UI icons (`../../ui/icon`: hand-shaded grids, the ink outline,
// light from the top-left, ≤ 16 colours / 4 ramps) in a DOM-only `shop` atlas of their own: the shop is a lazy page, so
// its sheet is fetched only when the page (or the «Ще» menu) first draws one — the start atlases do not grow. The
// pysanka itself stays the `ui` currency icon (prices and counts); here pysanky appear only in the baskets and the set.
//   shop          a fair stall (ятка): a striped crimson-and-white awning over a plank counter with pysanky on it.
//   raid-slot     the Sich's корогва on its pole (a third squad marches under one).
//   offline-hour  an hourglass in a turned-wood frame.
//   tailwind      a boat's sail bellied by a fair wind, gust lines behind it.
//   no-ads        a screen with its ▶ struck through in crimson, in a wicker-gold frame like the baskets' (even weight
//                 in the products' icon column, art-director M8-13).
//   starter       a folded рушник, its red-banded end hanging over the front with a fringe, a crimson pennant beside it.
//   basket-s/m/l  wicker baskets of pysanky: one and a half, three, five over the rim (L has a handle).
//   set-*         the cosmetic sets' thumbnails: starter — a hanging рушник and the корогва on a gilt pole;
//                 khortytsia — the festive wreath with its ribbons; velykyi-luh — a boat with ribbons off its stem post.
//   news          a letter: folded, blank, lying on its side, a crimson wax seal in its middle («Вісті дня», M6-15).
//   achievements  the otaman's булава: a ribbed gilt head on a wood haft with gold rings («Досягнення», M6-15).
// The products' and the sets' icons are shown ×2 (`Icon big`): drawn to read at that size.
import type { RampName } from '../../lib/buffer.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { Icon, ICON_FRAME, ICON_MARGIN, ICON_SIZE, paint } from '../../ui/icon/index.ts';

export const SHOP_ICONS = [
  'shop',
  'raid-slot',
  'offline-hour',
  'tailwind',
  'no-ads',
  'starter',
  'basket-s',
  'basket-m',
  'basket-l',
  'set-starter',
  'set-khortytsia',
  'set-velykyi-luh',
  'news',
  'achievements',
] as const;
export type ShopIconId = (typeof SHOP_ICONS)[number];

/** Ятка: a striped awning (crimson and white, darker on its fringe row) on two posts over a counter of pysanky. */
function shop(i: Icon): void {
  paint(
    i,
    [
      '................',
      '................',
      '...WWRRWWRRWW...',
      '..RWWRRWWRRWWR..',
      '.RRWWRRWWRRWWRR.',
      '.rrwwrrwwrrwwrr.',
      '.r.w..r..w..r.w.',
      '..D..........d..',
      '..D..........d..',
      '..D.PP.WW.PP.d..',
      '..D.pp.ww.pp.d..',
      '.DDDDDDDDDDDDDd.',
      '.ddddddddddddde.',
      '.eeeeeeeeeeeeee.',
      '.ddddddddddddde.',
      '..e.........e...',
    ],
    {
      R: ['crimson', 4],
      r: ['crimson', 2],
      W: ['plaster', 6],
      w: ['plaster', 4],
      P: ['crimson', 4],
      p: ['crimson', 3],
      D: ['wood', 5],
      d: ['wood', 3],
      e: ['wood', 1],
    },
  );
}

/** Корогва: a crimson swallowtail cloth with a gold cross on a wood pole with a gold finial. */
function raidSlot(i: Icon): void {
  paint(
    i,
    [
      '...GG...........',
      '...deRRRRRRRRR..',
      '...derrrrYrrrr..',
      '...derrrYYYrrr..',
      '...derrrrYrrrr..',
      '...derrrrYrrr...',
      '...derrrrrrr....',
      '...derrrrrrrr...',
      '...dessssssss...',
      '...dessssss.ss..',
      '...de...........',
      '...de...........',
      '...de...........',
      '...de...........',
      '..ddee..........',
      '................',
    ],
    {
      G: ['gold', 4],
      Y: ['gold', 4],
      d: ['wood', 4],
      e: ['wood', 2],
      R: ['crimson', 4],
      r: ['crimson', 3],
      s: ['crimson', 2],
    },
  );
}

/** Пісочний годинник: two glass bulbs (lit left edge) between turned-wood ends, the sand running down. */
function offlineHour(i: Icon): void {
  paint(
    i,
    [
      '................',
      '..DDDDDDDDDDDD..',
      '..deeeeeeeeeed..',
      '...dWSSSSSSwd...',
      '...d.WSSSSw.d...',
      '...d..WSSw..d...',
      '...d...Ws...d...',
      '...d...ws...d...',
      '...d..W.s.w.d...',
      '...d.W..s..wd...',
      '...dW.SSSs.wd...',
      '...dWSSSSSSwd...',
      '...dWsssssswd...',
      '..DDDDDDDDDDDD..',
      '..deeeeeeeeeed..',
      '................',
    ],
    {
      D: ['wood', 5],
      d: ['wood', 3],
      e: ['wood', 1],
      W: ['plaster', 6],
      w: ['plaster', 4],
      S: ['thatch', 5],
      s: ['thatch', 3],
    },
  );
}

/** Попутний вітер: a sail bellied to the right on a mast with a pennant, gust lines behind, the boat under it. */
function tailwind(i: Icon): void {
  paint(
    i,
    [
      '.......MR.......',
      '.......MRR......',
      '.......MWWWWW...',
      '.www...MWWWWWW..',
      '.......MwWWWWWw.',
      '...www.MwWWWWWw.',
      '.......MwwWWWWw.',
      '.ww....MwwwWWww.',
      '.......Mwwwwww..',
      '.......M........',
      '.DDDDDDDDDDDDDD.',
      '..dddddddddddd..',
      '...eeeeeeeeee...',
      '................',
      '................',
      '................',
    ],
    {
      M: ['wood', 4],
      R: ['crimson', 4],
      W: ['plaster', 6],
      w: ['plaster', 4],
      D: ['wood', 5],
      d: ['wood', 3],
      e: ['wood', 1],
    },
  );
}

/** Без реклами: a wicker-gold-framed screen, its pale ▶ struck through by a crimson bar from the top left. */
function noAds(i: Icon): void {
  for (let x = 2; x <= 13; x++) {
    i.set(x, 2, 'thatch', 5, { flat: true });
    i.set(x, 13, 'thatch', 3, { flat: true });
  }
  for (let y = 3; y <= 12; y++) {
    i.set(1, y, 'thatch', 4, { flat: true });
    i.set(14, y, 'thatch', 2, { flat: true });
    for (let x = 2; x <= 13; x++) i.set(x, y, 'ink', 2, { flat: true });
  }
  // ▶: rows 4–11, widest (4 px) in the middle.
  for (let y = 4; y <= 11; y++) {
    const w = 4 - Math.abs(2 * y - 15) / 2;
    for (let x = 6; x < 6 + Math.floor(w); x++) i.set(x, y, 'plaster', x === 6 ? 6 : 5, { flat: true });
  }
  // The strike: 2 px wide, corner to corner, over the frame too.
  for (let k = 0; k <= 11; k++) {
    i.set(2 + k, 2 + k, 'crimson', 4, { flat: true });
    i.set(3 + k, 2 + k, 'crimson', 3, { flat: true });
  }
}

/** One pysanka: an egg 4 wide × 5 tall at (x, y), its colour and a zigzag band of the other. */
function egg(i: Icon, x: number, y: number, ramp: RampName, band: RampName): void {
  const rows: readonly (readonly [number, number])[] = [
    [1, 2],
    [0, 4],
    [0, 4],
    [0, 4],
    [1, 2],
  ];
  rows.forEach(([dx, w], r) => {
    for (let c = 0; c < w; c++) {
      const lit = r <= 1 && c === 0;
      const isBand = r === 2 && (c + x) % 2 === 0;
      const rmp = isBand ? band : ramp;
      const shade = rmp === 'plaster' ? (lit ? 6 : 5) : lit ? 4 : r >= 3 ? 2 : 3;
      i.set(x + dx + c, y + r, rmp, shade, { flat: true });
    }
  });
}

/** A wicker basket from column x0 to x1 between rows `rim` and `bottom` (narrowing a px every 2 rows down). */
function basket(i: Icon, x0: number, x1: number, rim: number, bottom: number): void {
  for (let y = rim; y <= bottom; y++) {
    const inset = Math.floor((y - rim) / 2);
    for (let x = x0 + inset; x <= x1 - inset; x++) {
      const shade = y === rim ? 5 : y === bottom ? 2 : (x + y) % 2 === 0 ? 4 : 3;
      i.set(x, y, 'thatch', x === x0 + inset && y !== rim ? Math.min(5, shade + 1) : shade, { flat: true });
    }
  }
}

/** The starter pack: a folded рушник (white folds, its red-banded end over the front, a fringe) and a pennant. */
function starter(i: Icon): void {
  paint(
    i,
    [
      '................',
      '..........d.....',
      '..........dPP...',
      '..........dPPPP.',
      '..........dPPp..',
      '..........dp....',
      '..........d.....',
      '.WWWWWWWW.d.....',
      '.Wwwwwwww.d.....',
      '.WWWWWWWW.d.....',
      '.RRRRRRRR.d.....',
      '.RkRRkRRk.d.....',
      '.RRRRRRRR.d.....',
      '.WWWWWWWW.dd....',
      '.r.r.r.r........',
      '................',
    ],
    {
      W: ['plaster', 6],
      w: ['plaster', 4],
      R: ['crimson', 4],
      k: ['crimson', 2],
      r: ['crimson', 3],
      P: ['crimson', 4],
      p: ['crimson', 3],
      d: ['wood', 4],
    },
  );
}

/** The starter set: a рушник hanging (white, red bands, a fringe) and the корогва with a gold cross on a gilt pole. */
function setStarter(i: Icon): void {
  paint(
    i,
    [
      '................',
      '........G.......',
      '........gRRRRRR.',
      '........gRRYRRR.',
      '........gRYYYRR.',
      '.WWWWW..gRRYRRR.',
      '.WRRRW..gRRYRR..',
      '.WWWWW..grrrrr..',
      '.WRWRW..grr.rr..',
      '.WWWWW..g.......',
      '.WRRRW..g.......',
      '.WWWWW..g.......',
      '.WRRRW..g.......',
      '.WWWWW..g.......',
      '.r.r.r..gg......',
      '................',
    ],
    {
      W: ['plaster', 6],
      R: ['crimson', 4],
      r: ['crimson', 3],
      Y: ['gold', 4],
      G: ['gold', 5],
      g: ['gold', 3],
    },
  );
}

/** «Святковий хутір»: the festive wreath — a leafy ring lit from the top-left, field flowers, ribbons under it. */
function setKhortytsia(i: Icon): void {
  // The ring: between radii 3 and 6 around (7.5, 5.5), in quarter-px units (× 4) so the test is whole numbers.
  for (let y = 0; y <= 11; y++) {
    for (let x = 0; x < 16; x++) {
      const q = (2 * x - 15) * (2 * x - 15) + (2 * y - 11) * (2 * y - 11);
      if (q < 36 || q > 144) continue;
      const t = x + y;
      const rim = q > 110 && t > 15;
      i.set(x, y, 'grass', rim ? 1 : t < 9 ? 5 : t < 15 ? (t % 2 === 0 ? 4 : 3) : 2, { flat: true });
    }
  }
  for (const [x, y, ramp, shade] of [
    [4, 1, 'crimson', 4],
    [9, 0, 'gold', 5],
    [12, 3, 'crimson', 4],
    [2, 6, 'gold', 4],
    [13, 7, 'crimson', 3],
    [4, 10, 'crimson', 4],
    [10, 10, 'gold', 4],
  ] as const)
    i.set(x, y, ramp, shade, { flat: true });
  // Ribbons from the ring's foot, drifting right.
  for (let k = 0; k < 4; k++) {
    const dx = k >= 2 ? 1 : 0;
    i.set(6 + dx, 12 + k, 'crimson', k === 3 ? 3 : 4, { flat: true });
    i.set(7 + dx, 12 + k, 'gold', k === 3 ? 3 : 4, { flat: true });
    if (k < 3) i.set(9 + dx, 12 + k, 'crimson', 3, { flat: true });
  }
}

/** «Рибальське свято»: a boat, crimson and gold ribbons streaming off its stem post. */
function setVelykyiLuh(i: Icon): void {
  paint(
    i,
    [
      '................',
      '................',
      '..P.............',
      '..PRRRR.........',
      '..PYYYYYY.......',
      '..P.RRRR.RR.....',
      '..P..YYY..Y.....',
      '..P.............',
      '..P.............',
      '.DPDDDDDDDDDDDD.',
      '.ddddddddddddddd',
      '..dddddddddddde.',
      '...eeeeeeeeeee..',
      '................',
      '................',
      '................',
    ],
    {
      P: ['wood', 5],
      D: ['wood', 5],
      d: ['wood', 3],
      e: ['wood', 1],
      R: ['crimson', 4],
      Y: ['gold', 4],
    },
  );
}

/** Вісті дня: a sealed letter lying on its side — a folded flap, no writing (the quest is the sheet with lines). */
function news(i: Icon): void {
  paint(
    i,
    [
      '................',
      '................',
      '................',
      '.WWWWWWWWWWWWWW.',
      '.WTwwwwwwwwwwTt.',
      '.WWTwwwwwwwwTWt.',
      '.WWWTwwwwwwTWWt.',
      '.WWWWTwRRwTWWWt.',
      '.WWWWWRRrrWWWWt.',
      '.WWWWTRrrrTWWWt.',
      '.WWWTWWrrWWTWWt.',
      '.WWTWWWWWWWWTWt.',
      '.WTWWWWWWWWWWTt.',
      '.tttttttttttttt.',
      '................',
      '................',
    ],
    {
      W: ['plaster', 6],
      w: ['plaster', 5],
      t: ['plaster', 4],
      T: ['plaster', 3],
      R: ['crimson', 4],
      r: ['crimson', 3],
    },
  );
}

/**
 * Досягнення: the булава of glory (`ui/icon`) laid on the slant — a round gilt head with dark ribs along the haft's
 * axis, a finial, a dark collar.
 */
function achievements(i: Icon): void {
  paint(
    i,
    [
      '................',
      '..............G.',
      '........YYhG.G..',
      '.......YYhGGh...',
      '......YYhGGhGG..',
      '......YhGGhGGh..',
      '......hGGhGGhg..',
      '......GGhGGhgg..',
      '.....cchGGhgg...',
      '.....DccGhgg....',
      '....Ddec........',
      '...Dde..........',
      '..Dde...........',
      '.Dde............',
      '..e.............',
      '................',
    ],
    {
      Y: ['gold', 5],
      G: ['gold', 4],
      g: ['gold', 3],
      h: ['gold', 2],
      c: ['gold', 1],
      D: ['wood', 5],
      d: ['wood', 4],
      e: ['wood', 2],
    },
  );
}

function basketS(i: Icon): void {
  egg(i, 6, 6, 'crimson', 'plaster');
  basket(i, 3, 12, 10, 14);
}

function basketM(i: Icon): void {
  egg(i, 2, 6, 'crimson', 'plaster');
  egg(i, 6, 6, 'plaster', 'crimson');
  egg(i, 10, 6, 'crimson', 'plaster');
  basket(i, 1, 14, 10, 14);
}

function basketL(i: Icon): void {
  // The handle: a wicker arc over the eggs.
  for (const [x, y] of [
    [3, 6],
    [3, 5],
    [4, 4],
    [4, 3],
    [5, 2],
    [6, 1],
    [7, 1],
    [8, 1],
    [9, 1],
    [10, 2],
    [11, 3],
    [11, 4],
    [12, 5],
    [12, 6],
  ] as const)
    i.set(x, y, 'thatch', y <= 2 ? 5 : x < 8 ? 4 : 3, { flat: true });
  // Two in the back, three in front (alternating colours, so each egg parts from its neighbours).
  egg(i, 4, 5, 'plaster', 'crimson');
  egg(i, 8, 5, 'crimson', 'plaster');
  egg(i, 2, 7, 'crimson', 'plaster');
  egg(i, 6, 7, 'plaster', 'crimson');
  egg(i, 10, 7, 'crimson', 'plaster');
  basket(i, 1, 14, 10, 14);
}

const DRAW: Readonly<Record<ShopIconId, (i: Icon) => void>> = {
  shop,
  'raid-slot': raidSlot,
  'offline-hour': offlineHour,
  tailwind,
  'no-ads': noAds,
  starter,
  'basket-s': basketS,
  'basket-m': basketM,
  'basket-l': basketL,
  'set-starter': setStarter,
  'set-khortytsia': setKhortytsia,
  'set-velykyi-luh': setVelykyiLuh,
  news,
  achievements,
};

const icon: SpriteGenerator = {
  atlas: 'shop',
  // Frames `shop-icon.<id>/idle/00` (src/ui/shopIcons.ts reads that prefix); generator ids are unique (load.ts).
  id: 'shop-icon',
  size: { w: ICON_FRAME, h: ICON_FRAME },
  frames: { idle: 1 },
  variants: SHOP_ICONS,
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, buffer, rampSize }) {
    const id = SHOP_ICONS.find((x) => x === variant);
    if (!id) throw new Error(`shop icon: unknown variant ${String(variant)}`);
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
