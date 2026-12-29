// «Вісті дня» content (plan M6-05, Q5; SPEC §2.6, §16): ≥ 40 items, ids append-only; two answers each with a fixed
// reward from `NEWS_REWARDS`, never one strictly better than the other; whole strings in the lazy `news` area (uk, en)
// that fit the news card at 360 px (normal and larger text); every season has enough items to draw from.
import { describe, expect, it } from 'vitest';
import { NEWS_REWARDS, type NewsRewardId } from '../../../src/content/meta.ts';
import { NEWS_DRAW } from '../../../src/content/meta-time.ts';
import { SEASON_OF_MONTH, type Season } from '../../../src/content/season.ts';
import { NEWS, type NewsCardFit, type NewsDef, type NewsKey } from '../../../src/content/news.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

/** As shipped: the draw picks by index (M6-09 `pickStable`) — a later build may only append. */
const SHIPPED_NEWS = [
  'geese',
  'leakyThatch',
  'kobzarAtWell',
  'potterWheel',
  'cowInPeas',
  'maidanDrill',
  'honeyHarvest',
  'dniproFog',
  'chumakCamp',
  'laneWedding',
  'pysankaPainter',
  'steppeStorm',
  'lostTraveller',
  'biggestFish',
  'smithy',
  'firstSnow',
  'swallows',
  'tavernSong',
  'silkMerchant',
  'backwater',
  'harvestToloka',
  'obzhynky',
  'reedSheep',
  'windmill',
  'vechornytsi',
  'blizzard',
  'carollers',
  'ferryman',
  'freshBread',
  'flourPuppy',
  'oldZaporozhian',
  'lirnyk',
  'embroidery',
  'haymaking',
  'catOnRoof',
  'watermelons',
  'orchard',
  'footbridge',
  'letterWriter',
  'mushrooms',
  'horseRace',
  'mallows',
  'grandpaAdvice',
  'fairOpens',
];

const list: readonly NewsDef[] = NEWS.list;
const news = AREA_TABLES['news'];
const LANGS = ['uk', 'en'] as const;
const PARTS = ['title', 'text', 'a', 'b'] as const;
const keyOf = (id: string, part: (typeof PARTS)[number]): NewsKey => `news.${id}.${part}` as NewsKey;

/** How many lines `text` takes when its words wrap whole into `cols` columns (a word wider than a line: Infinity). */
function wrappedLines(text: string, cols: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    if (word.length > cols) return Infinity;
    if (used === 0) used = word.length;
    else if (used + 1 + word.length <= cols) used += 1 + word.length;
    else {
      lines += 1;
      used = word.length;
    }
  }
  return lines;
}

/** A string of the news table (the test below checks each is one). */
function str(lang: 'uk' | 'en', key: string): string {
  const v = news?.[lang][key];
  return typeof v === 'string' ? v : '';
}

describe('the news pool (Q5; SPEC §2.6)', () => {
  it('at least 40 items; ids unique and shipped ids only appended to', () => {
    expect(list.length).toBeGreaterThanOrEqual(40);
    const ids = list.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, SHIPPED_NEWS.length)).toEqual(SHIPPED_NEWS);
  });

  it('opens on a later game day; the card limits are whole, the large card no wider and no shorter', () => {
    const opens: number = NEWS_DRAW.opensOnGameDay;
    expect(Number.isInteger(opens) && opens > 1).toBe(true);
    const { normal, large }: { normal: NewsCardFit; large: NewsCardFit } = NEWS.card;
    for (const fit of [normal, large])
      for (const v of Object.values(fit)) expect(Number.isInteger(v) && v > 0).toBe(true);
    expect(large.cols).toBeLessThan(normal.cols);
    expect(large.answerCols).toBeLessThan(normal.answerCols);
    expect(large.textLines).toBeGreaterThanOrEqual(normal.textLines);
  });

  /**
   * One item a day at most (the next comes the day after an answer): 25 items of a season — the seasonal ones plus the
   * untagged — cover more than 3 weeks of daily answers before the draw can repeat itself (a season lasts ~13 weeks).
   */
  const SEASON_MIN = 25;
  const SEASONS: readonly Season[] = [...new Set(SEASON_OF_MONTH)];
  const seasonsOf = (n: NewsDef): readonly Season[] =>
    n.season === undefined ? SEASONS : typeof n.season === 'string' ? [n.season] : n.season;

  it('a seasonal item names real seasons, not every one (that is untagged); every season has ≥ 25 items to draw', () => {
    expect([...SEASONS].sort()).toEqual(['autumn', 'spring', 'summer', 'winter']);
    for (const n of list) {
      if (n.season === undefined) continue;
      const own = seasonsOf(n);
      expect(own.length, n.id).toBeGreaterThan(0);
      expect(own.length, n.id).toBeLessThan(SEASONS.length);
      expect(new Set(own).size, n.id).toBe(own.length);
      for (const se of own) expect(SEASONS, n.id).toContain(se);
    }
    for (const se of SEASONS)
      expect(list.filter((n) => seasonsOf(n).includes(se)).length, se).toBeGreaterThanOrEqual(SEASON_MIN);
  });

  it('the winter items stay out of summer and the harvest out of winter', () => {
    const inSeason = (se: Season): string[] => list.filter((n) => seasonsOf(n).includes(se)).map((n) => n.id);
    for (const id of ['firstSnow', 'blizzard', 'carollers']) expect(inSeason('summer')).not.toContain(id);
    for (const id of ['watermelons', 'haymaking', 'obzhynky', 'orchard', 'swallows', 'footbridge'])
      expect(inSeason('winter')).not.toContain(id);
  });
});

describe('answers: fixed rewards, real choices (Q5)', () => {
  const rewardOf = (id: NewsRewardId) => NEWS_REWARDS[id];
  const minutes = (kind: 'incomeMinutes' | 'gloryMinutes'): number[] =>
    Object.values(NEWS_REWARDS).flatMap((r) => (r.kind === kind ? [r.minutes] : []));
  /** A pysanka is weighed only against a top answer: the most minutes of income or glory, or a buff. */
  const top = (id: NewsRewardId): boolean => {
    const r = rewardOf(id);
    if (r.kind === 'buff') return true;
    if (r.kind === 'pysanky') return false;
    return r.minutes === Math.max(...minutes(r.kind));
  };

  it('each answer names a reward of the table', () => {
    for (const n of list) for (const a of n.answers) expect(Object.keys(NEWS_REWARDS), n.id).toContain(a);
  });

  it('the two answers of an item differ in kind (two buffs: two visitors), so neither is strictly better', () => {
    for (const n of list) {
      const [a, b] = n.answers.map(rewardOf);
      expect(a, n.id).toBeDefined();
      expect(b, n.id).toBeDefined();
      if (a === undefined || b === undefined) continue;
      if (a.kind === b.kind) {
        expect(a.kind, n.id).toBe('buff');
        expect(a, n.id).not.toEqual(b);
      }
    }
  });

  it('a pysanka faces a top answer; pysanky in at most a quarter of the items; every reward is used', () => {
    for (const n of list) {
      const [a, b] = n.answers;
      if (a === 'pysanka') expect(top(b), n.id).toBe(true);
      if (b === 'pysanka') expect(top(a), n.id).toBe(true);
    }
    const withPysanka = list.filter((n) => n.answers.includes('pysanka')).length;
    expect(withPysanka).toBeGreaterThan(0);
    expect(withPysanka).toBeLessThanOrEqual(list.length / 4);
    const used = new Set(list.flatMap((n) => n.answers));
    expect([...used].sort()).toEqual(Object.keys(NEWS_REWARDS).sort());
  });

  it('the guard sees a pysanka against a small answer (a check that passes everything is no check)', () => {
    expect(top('income10')).toBe(false);
    expect(top('income20')).toBe(true);
    expect(top('buffGlory')).toBe(true);
  });
});

describe('news strings (SPEC §11, §16)', () => {
  it('every item has its title, text and both answers in the lazy news table (uk, en), none in the start table; no other news keys', () => {
    const keys = list.flatMap((n) => PARTS.map((p) => keyOf(n.id, p)));
    for (const lang of LANGS) {
      expect(
        Object.keys(news?.[lang] ?? {})
          // The window's own words (M6-15) are `ui.news.*`.
          .filter((k) => !k.startsWith('ui.news.'))
          .sort(),
        lang,
      ).toEqual([...keys].sort());
      for (const k of keys) expect(MAIN_TABLES[lang], k).not.toHaveProperty([k]);
    }
  });

  it('whole strings, never parts to glue: trimmed, capitalised, no placeholders; a title and an answer are one phrase, a text one or two sentences', () => {
    for (const n of list)
      for (const lang of LANGS) {
        for (const p of PARTS) {
          const s = str(lang, keyOf(n.id, p));
          const at = `${lang} ${keyOf(n.id, p)}`;
          expect(s.length, at).toBeGreaterThan(0);
          expect(s, at).toBe(s.trim());
          expect(s, at).not.toMatch(/ {2}|\{|\}|\+/);
          expect(s, at).toMatch(/^[\p{Lu}«"]/u);
          expect(s.normalize('NFC'), at).toBe(s);
          // The pixel font has « » and the straight quote; no curly ones (ui.md).
          expect(s, at).not.toMatch(/[“”„]/u);
        }
        for (const p of ['title', 'a', 'b'] as const)
          expect(str(lang, keyOf(n.id, p)), `${lang} ${n.id}.${p}`).not.toMatch(/[.:;,]$/);
        const text = str(lang, keyOf(n.id, 'text'));
        expect(text, `${lang} ${n.id}`).toMatch(/[.!?…][»"]?$/u);
        const sentences = text.split(/(?<=[.!?…][»"]?)\s+(?=[\p{Lu}«"])/u);
        expect(sentences.length, `${lang} ${n.id}`).toBeLessThanOrEqual(2);
      }
  });

  it.each(['normal', 'large'] as const)(
    'fits the card at 360 px, %s text: title, text and each answer within their lines',
    (size) => {
      const { cols, titleLines, textLines, answerCols, answerLines }: NewsCardFit = NEWS.card[size];
      const over: string[] = [];
      for (const n of list)
        for (const lang of LANGS) {
          const fits = (p: (typeof PARTS)[number], c: number, max: number): void => {
            const lines = wrappedLines(str(lang, keyOf(n.id, p)), c);
            if (lines > max) over.push(`${lang} ${n.id}.${p}: ${String(lines)} > ${String(max)}`);
          };
          fits('title', cols, titleLines);
          fits('text', cols, textLines);
          fits('a', answerCols, answerLines);
          fits('b', answerCols, answerLines);
        }
      expect(over).toEqual([]);
    },
  );

  it('the wrap counts lines as the card would (guard)', () => {
    expect(wrappedLines('aaaa bbbb', 9)).toBe(1);
    expect(wrappedLines('aaaa bbbbb', 9)).toBe(2);
    expect(wrappedLines('aaaaaaaaaa', 9)).toBe(Infinity);
  });

  /**
   * A tripwire, not the gate: the owner's tone review of the texts is the real check (§16). Each stem starts a word;
   * «кров» skips «кровля», «кровельний».
   */
  const grim =
    /(?<!\p{L})(смерт|помер|вбив|убит|загин|кров(?!е?л)|кривав|війн|бій|боїв|битв|зброя|зброї|сабл|шабл|полон|рабств|death|dead|die[sd]?(?!\p{L})|kill|blood|weapon|war(?!\p{L})|battle|captiv|slave)/iu;

  it('the tripwire sees grim stems at a word start, not roofs or words that only contain one', () => {
    for (const w of ['Битва', 'кривавий', 'зброя', 'шабля', 'сабля', 'bloody', 'weapons', 'кров', 'war']) {
      expect(w, w).toMatch(grim);
    }
    for (const w of ['кровельний', 'кровля', 'Покрова', 'загубитися', 'warm', 'reward', 'diet']) {
      expect(w, w).not.toMatch(grim);
    }
  });

  it('warm and light (§16): no death, blood, war, weapons or captivity in any line', () => {
    for (const n of list)
      for (const lang of LANGS)
        for (const p of PARTS) expect(str(lang, keyOf(n.id, p)), `${lang} ${n.id}.${p}`).not.toMatch(grim);
  });
});
