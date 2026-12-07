// `--seeds` of `pnpm balance`: a list (`1,2,3`), a range (`1…12`, `1..12`, `1-12`) or a mix (`1…4,9`). Pure.

const RANGE = /^(\d+)(?:…|\.\.|-)(\d+)$/;
const INTEGER = /^\d+$/;

/** The seeds `text` names, in the order written. Throws on anything else (the CLI prints the usage). */
export function parseSeeds(text: string): number[] {
  const out: number[] = [];
  for (const part of text.split(',').map((p) => p.trim())) {
    const range = RANGE.exec(part);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from > to) throw new Error(`seeds: reversed range «${part}»`);
      for (let s = from; s <= to; s += 1) out.push(s);
    } else if (INTEGER.test(part)) {
      out.push(Number(part));
    } else {
      throw new Error(`seeds: «${part}» is not a seed or a range`);
    }
  }
  return out;
}
