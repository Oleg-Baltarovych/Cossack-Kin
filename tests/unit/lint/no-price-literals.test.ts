// AC 6 (plan M8, SPEC §4.4, ADR 021): prices come only from Play (`formattedPrice`) — no money amount is written
// anywhere in `src/` (code, locale tables, styles). Pysanky prices are game numbers, not money, and carry no currency.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A currency sign or code next to a number (before or after it), or a currency code or word on its own, any case. A
 * trailing `$` counts only where a price would end (not `00$/` in a regex, not `0${…}` in a template).
 */
const PRICE = new RegExp(
  [
    String.raw`[$€£₴]\s?\d`,
    String.raw`\d(?:[.,]\d+)?\s?\$(?=$|[\s,.;:!?)'"\x60])`,
    String.raw`\d(?:[.,]\d+)?\s?(?:[€£₴]|грн|usd|uah|eur|gbp)(?![\p{L}\d])`,
    String.raw`(?<![\p{L}])(?:usd|uah|eur|грн|грив(?:ня|ні|ень|н\p{L}+)|hryvnias?|dollars?)(?![\p{L}])`,
  ].join('|'),
  'iu',
);

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(tsx?|json|css|html)$/.test(name)) yield path;
  }
}

describe('no price literal in src/ (AC 6)', () => {
  it('the pattern catches prices in the usual forms and leaves template code alone', () => {
    for (const s of [
      '$4.99',
      '$ 1',
      '4.99$',
      "'99 $'",
      '199 ₴',
      '4,99 €',
      '1.99 USD',
      '2 usd',
      'ціна 40 грн',
      '40 Грн',
      'ГРН',
      'uah',
      '199 гривень',
      '2 гривні',
      'одна гривня',
      'five dollars',
      'a dollar',
      '40 hryvnia',
      '£3',
      'UAH',
    ])
      expect(s).toMatch(PRICE);
    for (const s of [
      '`${id}.name`',
      '/idle/00$/',
      '`0${x}`',
      'quest.daily.levels50.title',
      'pysanky: 300',
      'STATUS',
      'usdt',
    ])
      expect(s).not.toMatch(PRICE);
  });

  it('every file of src/ is free of money amounts', () => {
    const hits: string[] = [];
    for (const path of files('src')) {
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (PRICE.test(line)) hits.push(`${relative('.', path)}:${String(i + 1)}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
