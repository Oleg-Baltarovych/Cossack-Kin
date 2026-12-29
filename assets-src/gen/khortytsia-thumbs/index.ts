// Land 1's building pictures (lib/thumbs.ts): each building at a middle tier, framed on what names it.
import apiary from '../khortytsia/apiary/index.ts';
import banner from '../khortytsia/banner/index.ts';
import hut from '../khortytsia/apiary-hut/index.ts';
import brama from '../khortytsia/brama/index.ts';
import campfire from '../khortytsia/campfire/index.ts';
import cannon from '../khortytsia/cannon/index.ts';
import fair from '../khortytsia/fair/index.ts';
import field from '../khortytsia/field/index.ts';
import flagpole from '../khortytsia/flagpole/index.ts';
import garden from '../khortytsia/garden/index.ts';
import hive from '../khortytsia/hive/index.ts';
import kazan from '../khortytsia/kazan/index.ts';
import khata from '../khortytsia/khata/index.ts';
import kurin from '../khortytsia/kurin/index.ts';
import millSails from '../khortytsia/mill-sails/index.ts';
import mill from '../khortytsia/mill/index.ts';
import pokrova from '../khortytsia/pokrova/index.ts';
import smithy from '../khortytsia/smithy/index.ts';
import stall from '../khortytsia/stall/index.ts';
import tavern from '../khortytsia/tavern/index.ts';
import treasury from '../khortytsia/treasury/index.ts';
import watchtower from '../khortytsia/watchtower/index.ts';
import { thumbSheet } from '../lib/thumbs.ts';

export default thumbSheet('khortytsia', {
  field: [{ gen: field, variant: 't4', x: -28, y: 6 }],
  garden: [{ gen: garden, variant: 't3', x: -48, y: -6 }],
  apiary: [
    { gen: hut, x: 14, y: 12 },
    { gen: apiary, variant: 't3', x: -24, y: 8 },
    { gen: hive, variant: 'log', x: 4, y: 30 },
    { gen: hive, variant: 'stump', x: 22, y: 34 },
    { gen: hive, variant: 'log', x: 40, y: 31 },
  ],
  windmill: [
    { gen: mill, variant: 't3', x: -22, y: -34 },
    { gen: millSails, variant: 'm', x: -19, y: -29 },
  ],
  potter: [{ gen: khata, variant: 't3', x: -10, y: -2 }],
  smithy: [{ gen: smithy, variant: 't3', x: -28, y: -18 }],
  tavern: [{ gen: tavern, variant: 't3', x: -38, y: -18 }],
  fair: [
    { gen: stall, variant: 'a', x: -8, y: 6 },
    { gen: stall, variant: 'c', x: 24, y: 6 },
    { gen: fair, variant: 't3', x: -36, y: 7 },
  ],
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
    { gen: campfire, x: 2, y: 20 },
  ],
  special: [{ gen: watchtower, variant: 't3', x: 4, y: -6 }],
});
