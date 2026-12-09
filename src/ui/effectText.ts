// Effect lines of the «Культура» cards (plan M4-12/M4-13, §0.1 П4): a share of a hero or a culture node «зараз →
// після» through the shared `effect.<kind>` keys, and the absolute number under it. Formatting only: every number comes
// from a core view (`heroesView`, `cultureView`).
import '../i18n/areas/culture.ts';
import type { Big } from '../core/big.ts';
import type { EffectAmount, EffectPreview } from '../core/culture-selectors.ts';
import { NBSP } from '../i18n/index.ts';
import type { Text } from './hooks/useText.ts';

/** A share as shown: a percent (`effectPercent` already applied by the view) or a span of seconds. */
function shareText(text: Text, e: EffectPreview, v: number): string {
  return e.unit === 'percent' ? text.num(v) : text.dur(v);
}

/** «+2 % → +4 % сили війська»; at the cap only «+50 % сили війська». */
export function effectLine(text: Text, e: EffectPreview): string {
  return e.after === null
    ? text.t(e.key, { value: shareText(text, e, e.now) })
    : text.t(`${e.key}.change`, { now: shareText(text, e, e.now), after: shareText(text, e, e.after) });
}

/** An effect line around its delta (M4-16a: green only on the delta, never on the whole sentence). */
export interface EffectLineParts {
  readonly before: string;
  /** The value after the purchase with its sign and unit («+4 %»); null at the max (no delta). */
  readonly after: string | null;
  readonly rest: string;
}

const AFTER_MARK = '\u{E000}';

/** `effectLine` split around the `after` value, with its sign before it and a «%» after it (word order: the locale's). */
export function effectLineParts(text: Text, e: EffectPreview): EffectLineParts {
  if (e.after === null) return { before: effectLine(text, e), after: null, rest: '' };
  const line = text.t(`${e.key}.change`, { now: shareText(text, e, e.now), after: AFTER_MARK });
  const at = line.indexOf(AFTER_MARK);
  // A locale whose change line has no `{after}`: the line as a whole, nothing green.
  if (at < 0) return { before: effectLine(text, e), after: null, rest: '' };
  const head = line.slice(0, at);
  const tail = line.slice(at + AFTER_MARK.length);
  const sign = /\S*$/u.exec(head)?.[0] ?? '';
  const unit = /^\s?%/u.exec(tail)?.[0] ?? '';
  return {
    before: head.slice(0, head.length - sign.length),
    // The «%» joins its number with a no-break space, as every filled line has it (i18n `fill`).
    after: sign + shareText(text, e, e.after) + (unit === '' ? '' : `${NBSP}%`),
    rest: tail.slice(unit.length),
  };
}

/** `line` split before its last word (with the space after it): `["+2 % ", "→ "]` of «+2 % → ». */
export function lastToken(line: string): readonly [string, string] {
  const tail = /\S+\s*$/u.exec(line)?.[0] ?? '';
  return [line.slice(0, line.length - tail.length), tail];
}

const DURATION: ReadonlySet<EffectAmount['unit']> = new Set(['offlineCapSec', 'gloryCapSec', 'raidSec']);

/** An absolute number as shown: a duration for the spans of seconds, else `formatBig`. */
function amountText(text: Text, a: EffectAmount, v: Big | number): string {
  return typeof v === 'number' && DURATION.has(a.unit) ? text.dur(v) : text.num(v);
}

/** The `ui.amount.<unit>` line of `a` with `after` filled by `after` (the change form) or none (at the max). */
function amountWith(text: Text, a: EffectAmount, after: string | null): string {
  const tier = a.unit === 'raidSec' ? { tier: text.t(`raid.tier.${a.tier}.name`) } : {};
  return after === null
    ? text.t(`ui.amount.${a.unit}`, { ...tier, value: amountText(text, a, a.now) })
    : text.t(`ui.amount.${a.unit}.change`, { ...tier, now: amountText(text, a, a.now), after });
}

/**
 * The absolute line (П4): «Дохід: 1,2тис./с → 1,3тис./с»; at the max only the number now. A raid's time names the raid
 * it measures, the map's suggested one (M4-14): «Похід: 4 год → 3 год 52 хв».
 */
export function amountLine(text: Text, a: EffectAmount): string {
  return amountWith(text, a, a.after === null ? null : amountText(text, a, a.after));
}

const NOW_MARK = '\u{E001}';

/**
 * `amountLine` split so its change wraps whole: `glue` runs from the value now through the arrow and the value after to
 * the end of the line — «75,1 → 76,2» never breaks before the arrow (UI-14 art review) and «→ 3 год 52 хв» never
 * leaves a word of a duration behind. At the max (or a locale whose change line lacks `{now}` before `{after}`) the
 * whole line is `head`.
 */
export function amountLineParts(text: Text, a: EffectAmount): ChangeParts {
  const tier = a.unit === 'raidSec' ? { tier: text.t(`raid.tier.${a.tier}.name`) } : {};
  const after = a.after === null ? null : amountText(text, a, a.after);
  return changeLineParts(text, `ui.amount.${a.unit}`, tier, amountText(text, a, a.now), after);
}

/** A «now → after» line cut before its change (`glue`); `head` alone at the max. */
export interface ChangeParts {
  readonly head: string;
  readonly glue: string;
}

/**
 * Any «now → after» line split as `amountLineParts` splits it (M5-16: the legacy tree's own amounts): `key` filled with
 * `{value}` at the max (`after` null), its `.change` form with `{now}`/`{after}` otherwise — the values already shown.
 */
export function changeLineParts(
  text: Text,
  key: string,
  vars: Readonly<Record<string, string>>,
  now: string,
  after: string | null,
): ChangeParts {
  if (after === null) return { head: text.t(key, { ...vars, value: now }), glue: '' };
  const whole = { head: text.t(`${key}.change`, { ...vars, now, after }), glue: '' };
  const line = text.t(`${key}.change`, { ...vars, now: NOW_MARK, after: AFTER_MARK });
  const n = line.indexOf(NOW_MARK);
  const at = line.indexOf(AFTER_MARK);
  if (n < 0 || at < n) return whole;
  const glue = now + line.slice(n + NOW_MARK.length, at) + after + line.slice(at + AFTER_MARK.length);
  return { head: line.slice(0, n), glue };
}

export const sameBig = (a: Big | null, b: Big | null): boolean => (a === null || b === null ? a === b : a.eq(b));

const sameValue = (a: Big | number | null, b: Big | number | null): boolean =>
  a === null || b === null || typeof a === 'number' || typeof b === 'number' ? a === b : a.eq(b);

const sameAmount = (a: EffectAmount | null, b: EffectAmount | null): boolean =>
  a === null || b === null
    ? a === b
    : a.unit === b.unit &&
      sameValue(a.now, b.now) &&
      sameValue(a.after, b.after) &&
      (a.unit !== 'raidSec' || (b.unit === 'raidSec' && a.tier === b.tier));

/** Equal lines, absolute numbers included. */
export const sameEffects = (a: readonly EffectPreview[], b: readonly EffectPreview[]): boolean =>
  a.length === b.length &&
  a.every((e, i) => {
    const o = b[i];
    return (
      o !== undefined && e.kind === o.kind && e.now === o.now && e.after === o.after && sameAmount(e.amount, o.amount)
    );
  });
