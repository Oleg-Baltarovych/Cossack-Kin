// «Вісті дня» (SPEC §2.6, §16; plan M6 Q5, M6-05): the pool a local day draws one item from (M6-09:
// `pickStable(hash32(seed, NEWS.salt), n)`). An item is a title, one or two sentences and two answers; each answer
// names its reward in `NEWS_REWARDS` (meta.ts) — fixed, shown before the choice and granted as shown, never random.
// Texts: the lazy `news` area (`news.<id>.{title,text,a,b}`, `NewsKey`), own text (docs/content-sources.md). Plain
// object literals only (content.md): nothing reads this module before M6-09.
import type { NewsRewardId } from './meta.ts';

export interface NewsDef {
  readonly id: string;
  /** The rewards of answers `a` and `b`: two different kinds (two buffs: two visitors), so neither is strictly better. */
  readonly answers: readonly [NewsRewardId, NewsRewardId];
}

export const NEWS = {
  /** The first game day a news item is offered (Q5, SPEC §2.4 S7); the next one comes the local day after an answer. */
  opensOnGameDay: 4,
  /** The stream of the item draw (separate from the other hash streams of one seed). */
  salt: 0x4e57,
  /**
   * The news card at 360 px (M6-15 lays it out to these): (360 − 2 × 12 sheet padding − 2 × 12 card padding) =
   * 312 css px at 12 css px a glyph (`--font-s` at 360 × 780 @2, the widest normal-text cell on a 360 phone) = 26
   * columns; an answer button has 2 × 8 px of its own padding → 24. Words wrap whole (a space = one column, more than
   * the font's half cell). Larger text may scroll the card; these hold at normal text.
   */
  card: { cols: 26, titleLines: 1, textLines: 6, answerCols: 24, answerLines: 2 },
  /** FROZEN ONCE SHIPPED: the draw picks by index (`pickStable` keeps old picks only when items are appended). */
  list: [
    { id: 'geese', answers: ['glory5', 'income15'] },
    { id: 'leakyThatch', answers: ['buffIncome', 'income10'] },
    { id: 'kobzarAtWell', answers: ['buffGlory', 'pysanka'] },
    { id: 'potterWheel', answers: ['income20', 'pysanka'] },
    { id: 'cowInPeas', answers: ['buffIncome', 'income15'] },
    { id: 'maidanDrill', answers: ['glory10', 'buffGlory'] },
    { id: 'honeyHarvest', answers: ['income20', 'glory10'] },
    { id: 'dniproFog', answers: ['buffIncome', 'glory5'] },
    { id: 'chumakCamp', answers: ['income15', 'glory5'] },
    { id: 'laneWedding', answers: ['buffGlory', 'income20'] },
    { id: 'pysankaPainter', answers: ['pysanka', 'income20'] },
    { id: 'steppeStorm', answers: ['income20', 'pysanka'] },
    { id: 'lostTraveller', answers: ['buffIncome', 'glory5'] },
    { id: 'biggestFish', answers: ['glory5', 'income15'] },
    { id: 'smithy', answers: ['buffIncome', 'glory10'] },
    { id: 'firstSnow', answers: ['income15', 'buffGlory'] },
    { id: 'swallows', answers: ['buffIncome', 'income15'] },
    { id: 'tavernSong', answers: ['buffGlory', 'income10'] },
    { id: 'silkMerchant', answers: ['income20', 'glory10'] },
    { id: 'backwater', answers: ['glory5', 'income10'] },
    { id: 'harvestToloka', answers: ['income20', 'buffIncome'] },
    { id: 'obzhynky', answers: ['pysanka', 'buffGlory'] },
    { id: 'reedSheep', answers: ['glory5', 'income10'] },
    { id: 'windmill', answers: ['buffIncome', 'income15'] },
    { id: 'vechornytsi', answers: ['income15', 'buffGlory'] },
    { id: 'blizzard', answers: ['buffIncome', 'glory10'] },
    { id: 'carollers', answers: ['glory10', 'buffGlory'] },
    { id: 'ferryman', answers: ['income20', 'glory10'] },
    { id: 'freshBread', answers: ['income10', 'glory5'] },
    { id: 'flourPuppy', answers: ['buffIncome', 'glory5'] },
    { id: 'oldZaporozhian', answers: ['buffGlory', 'income15'] },
    { id: 'lirnyk', answers: ['buffGlory', 'pysanka'] },
    { id: 'embroidery', answers: ['pysanka', 'income20'] },
    { id: 'haymaking', answers: ['income15', 'buffIncome'] },
    { id: 'catOnRoof', answers: ['glory5', 'buffIncome'] },
    { id: 'watermelons', answers: ['income20', 'glory10'] },
    { id: 'orchard', answers: ['income15', 'glory5'] },
    { id: 'footbridge', answers: ['glory10', 'income10'] },
    { id: 'letterWriter', answers: ['pysanka', 'buffIncome'] },
    { id: 'mushrooms', answers: ['income15', 'glory5'] },
    { id: 'horseRace', answers: ['glory10', 'income15'] },
    { id: 'mallows', answers: ['buffIncome', 'pysanka'] },
    { id: 'grandpaAdvice', answers: ['buffIncome', 'buffGlory'] },
    { id: 'fairOpens', answers: ['income20', 'buffGlory'] },
  ],
} as const satisfies {
  readonly opensOnGameDay: number;
  readonly salt: number;
  readonly card: {
    readonly cols: number;
    readonly titleLines: number;
    readonly textLines: number;
    readonly answerCols: number;
    readonly answerLines: number;
  };
  readonly list: readonly NewsDef[];
};
export type NewsId = (typeof NEWS.list)[number]['id'];
/** A news item's strings (lazy `news` area): its title, its text and its two answers. */
export type NewsKey = `news.${NewsId}.${'title' | 'text' | 'a' | 'b'}`;
