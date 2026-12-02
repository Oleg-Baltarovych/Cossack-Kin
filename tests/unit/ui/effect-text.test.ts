// The green of a «Культура» effect line is its delta only (M4-16a, UI audit §4 p. 8): the line splits around `after`.
import { describe, expect, it } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import type { EffectAmount, EffectPreview } from '../../../src/core/culture-selectors.ts';
import { formatBig, formatDuration, formatPrice, t } from '../../../src/i18n/index.ts';
import type { Text } from '../../../src/ui/hooks/useText.ts';
import { amountLine, amountLineParts, effectLine, effectLineParts } from '../../../src/ui/effectText.ts';
import en from '../../../src/i18n/locales/en.json';
import uk from '../../../src/i18n/locales/uk.json';

const textOf = (lang: 'uk' | 'en'): Text => ({
  lang,
  t: (key, params) => t(lang, key, params),
  num: (v) => formatBig(typeof v === 'number' ? Big.from(v) : v, lang, 'short'),
  short: (v) => formatPrice(v, lang, 'short'),
  dur: (s) => formatDuration(lang, s),
});

const power = (now: number, after: number | null): EffectPreview => ({
  kind: 'power',
  key: 'effect.power',
  unit: 'percent',
  now,
  after,
  amount: null,
});

describe('effectLineParts', () => {
  for (const lang of ['uk', 'en'] as const) {
    it(`${lang}: before + after + rest is the whole line, and after is the value after the purchase`, () => {
      const text = textOf(lang);
      const e = power(2, 4);
      const p = effectLineParts(text, e);
      expect(p.before + (p.after ?? '') + p.rest).toBe(effectLine(text, e));
      // The delta carries its sign and its unit; the parts around it keep neither.
      expect(p.after?.startsWith('+')).toBe(true);
      expect(p.after).toContain(text.num(4));
      expect(p.after).toMatch(/%$/u);
      expect(p.before).toContain(text.num(2));
      expect(p.before).not.toMatch(/\+$/u);
      expect(p.rest).not.toMatch(/^\s?%/u);
    });
  }

  it('a span of seconds: the delta is the signed duration, no percent', () => {
    const text = textOf('uk');
    const e: EffectPreview = {
      kind: 'offlineCapSec',
      key: 'effect.offlineCapSec',
      unit: 'seconds',
      now: 3600,
      after: 7200,
      amount: null,
    };
    const p = effectLineParts(text, e);
    expect(p.before + (p.after ?? '') + p.rest).toBe(effectLine(text, e));
    expect(p.after).toBe(`+${text.dur(7200)}`);
  });

  it('a change line without {after} (a careless locale): the whole line, nothing green', () => {
    const base = textOf('uk');
    const text: Text = { ...base, t: (key, params) => (key.endsWith('.change') ? 'без змін' : base.t(key, params)) };
    expect(effectLineParts(text, power(2, 4))).toEqual({
      before: effectLine(text, power(2, 4)),
      after: null,
      rest: '',
    });
  });

  it('every effect change line in uk and en has {now} and {after}', () => {
    for (const dict of [uk, en] as const) {
      const keys = Object.keys(dict).filter((k) => k.startsWith('effect.') && k.endsWith('.change'));
      expect(keys.length).toBeGreaterThan(5);
      for (const k of keys) {
        const line = (dict as Record<string, unknown>)[k];
        expect(line, k).toEqual(expect.stringContaining('{after}'));
        expect(line, k).toEqual(expect.stringContaining('{now}'));
      }
    }
  });

  for (const lang of ['uk', 'en'] as const) {
    it(`${lang}: the absolute change wraps whole — the value now, the arrow and the value after are the glue`, () => {
      const text = textOf(lang);
      const amounts: readonly EffectAmount[] = [
        { unit: 'power', now: 75.1, after: 76.2 },
        // A duration of several words («3 год 52 хв»): none of them is left behind the arrow.
        { unit: 'raidSec', tier: 'h4', now: 4 * 3600, after: 3 * 3600 + 52 * 60 },
      ];
      for (const a of amounts) {
        const p = amountLineParts(text, a);
        expect(p.head + p.glue).toBe(amountLine(text, a));
        // UI-14 art review: «сила 75,1 → 76,2» never breaks before the arrow — the value now starts the glue.
        const now = typeof a.now === 'number' && a.unit === 'raidSec' ? text.dur(a.now) : text.num(a.now);
        expect(p.glue.startsWith(now)).toBe(true);
        expect(p.glue).toContain('→');
        const after =
          a.after === null
            ? ''
            : typeof a.after === 'number' && a.unit === 'raidSec'
              ? text.dur(a.after)
              : text.num(a.after);
        expect(p.glue).toContain(after);
        expect(p.head).not.toContain('→');
      }
    });
  }

  it('the absolute at the max: the whole line, no glue', () => {
    const text = textOf('uk');
    const a: EffectAmount = { unit: 'power', now: 75.1, after: null };
    expect(amountLineParts(text, a)).toEqual({ head: amountLine(text, a), glue: '' });
  });

  it('at the max there is no delta: the whole line, no green part', () => {
    const text = textOf('uk');
    const p = effectLineParts(text, power(50, null));
    expect(p).toEqual({ before: effectLine(text, power(50, null)), after: null, rest: '' });
  });
});
