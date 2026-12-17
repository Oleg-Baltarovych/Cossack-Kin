// M7-09: the ambience's grains (`dsp/grains.ts`) — seeded, bounded, starting and ending at silence (a buffer that
// starts or stops mid-wave would click), short enough for the click gate's onset mask where they are transients.
import { describe, expect, it } from 'vitest';
import { CLICK } from '../../../src/audio/config.ts';
import { grain, type GrainKind } from '../../../src/audio/dsp/grains.ts';
import { peak } from '../../../src/audio/dsp/metrics.ts';

const SR = 48_000;
const KINDS: readonly GrainKind[] = ['bird', 'frog', 'cricket', 'clink', 'crackle'];

describe('grain', () => {
  it.each(KINDS)('%s: |x| ≤ 1, audible, silent at both ends, the same for the same seed and variant', (kind) => {
    for (let v = 0; v < 4; v++) {
      const x = grain(kind, SR, 1, v);
      expect(x.length).toBeGreaterThan(0);
      expect(peak([x])).toBeLessThanOrEqual(1);
      expect(peak([x])).toBeGreaterThan(0.05);
      expect(x[0]).toBe(0);
      expect(x.at(-1)).toBe(0);
      expect(grain(kind, SR, 1, v)).toEqual(x);
    }
  });

  it('variants and seeds differ', () => {
    for (const kind of KINDS) {
      expect(grain(kind, SR, 1, 0)).not.toEqual(grain(kind, SR, 1, 1));
      expect(grain(kind, SR, 1, 0)).not.toEqual(grain(kind, SR, 2, 0));
    }
  });

  it('a crackle (a transient by design) lasts less than the click gate’s onset mask', () => {
    for (let v = 0; v < 8; v++) expect((grain('crackle', SR, 3, v).length / SR) * 1000).toBeLessThan(CLICK.onsetMs);
  });
});
