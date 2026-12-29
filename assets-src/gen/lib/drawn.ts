// Small figures drawn px by px: rows of characters, each a ramp step of `legend` ('.' = nothing). For things too small
// for shapes and passes (a bird in the air, a bubble over a head), where every px is a decision.
import type { RampName } from './buffer.ts';
import { Plot } from './plot.ts';

export type Legend = Readonly<Record<string, readonly [RampName, number]>>;

/** `rows` as a Plot, its top-left px at (`dx`, `dy`); a character out of `legend` is a mistake in the drawing. */
export function drawn(rows: readonly string[], legend: Legend, dx = 0, dy = 0): Plot {
  const plot = new Plot();
  rows.forEach((row, y) => {
    Array.from(row).forEach((c, x) => {
      if (c === '.') return;
      const tone = legend[c];
      if (!tone) throw new Error(`drawn: "${c}" at ${String(x)},${String(y)} is not in the legend`);
      plot.set(x + dx, y + dy, ...tone);
    });
  });
  return plot;
}
