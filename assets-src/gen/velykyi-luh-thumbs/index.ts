// Land 2's building pictures (lib/thumbs.ts): each building at a middle tier, framed on what names it.
import boatyard from '../velykyi-luh/boatyard/index.ts';
import bort from '../velykyi-luh/bort/index.ts';
import cattle from '../velykyi-luh/cattle/index.ts';
import ferry from '../velykyi-luh/ferry/index.ts';
import fishmarket from '../velykyi-luh/fishmarket/index.ts';
import hayfield from '../velykyi-luh/hayfield/index.ts';
import koshi from '../velykyi-luh/koshi/index.ts';
import banner from '../velykyi-luh/luh-banner/index.ts';
import brama from '../velykyi-luh/luh-brama/index.ts';
import cannon from '../velykyi-luh/luh-cannon/index.ts';
import cow from '../velykyi-luh/luh-cow/index.ts';
import flagpole from '../velykyi-luh/luh-flagpole/index.ts';
import kazan from '../velykyi-luh/luh-kazan/index.ts';
import kurin from '../velykyi-luh/luh-kurin/index.ts';
import pokrova from '../velykyi-luh/luh-pokrova/index.ts';
import treasury from '../velykyi-luh/luh-treasury/index.ts';
import reeds from '../velykyi-luh/reeds/index.ts';
import smokehouse from '../velykyi-luh/smokehouse/index.ts';
import { thumbSheet } from '../lib/thumbs.ts';

export default thumbSheet('velykyi-luh', {
  hayfield: [{ gen: hayfield, variant: 't3', x: -36, y: -6 }],
  cattle: [
    { gen: cattle, variant: 't3', x: -50, y: -22 },
    { gen: cow, variant: 'a', x: 14, y: 30 },
  ],
  bort: [{ gen: bort, variant: 't3', x: -46, y: -38 }],
  smokehouse: [{ gen: smokehouse, variant: 't3', x: -40, y: -22 }],
  reeds: [{ gen: reeds, variant: 't3', x: -46, y: -14 }],
  boatyard: [{ gen: boatyard, variant: 't3', x: -60, y: -26 }],
  ferry: [{ gen: ferry, variant: 't3', x: -56, y: -26 }],
  fishmarket: [{ gen: fishmarket, variant: 't3', x: -70, y: -18 }],
  kurins: [{ gen: kurin, x: -28, y: -2 }],
  maidan: [
    { gen: flagpole, x: 6, y: 2 },
    { gen: banner, x: 13, y: 6 },
    { gen: cannon, x: 22, y: 36 },
  ],
  walls: [{ gen: brama, variant: 't2', x: -12, y: -58 }],
  treasury: [{ gen: treasury, variant: 't3', x: -12, y: 5 }],
  church: [{ gen: pokrova, variant: 't3', x: -28, y: -32 }],
  cannonry: [
    { gen: cannon, x: 26, y: 22 },
    { gen: cannon, x: 22, y: 38 },
    { gen: kazan, x: 2, y: 10 },
  ],
  special: [{ gen: koshi, variant: 't3', x: 0, y: -2 }],
});
