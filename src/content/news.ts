// «Вісті дня» (SPEC §2.6, §16; plan M6 Q5, M6-05): the pool a local day draws one item from (M6-09:
// `pickNews`, systems/meta-actions.ts: as `pickStable`, over the items of the season). An item is a title, one or two
// sentences and two answers; each answer names its reward in `NEWS_REWARDS` (meta.ts) — fixed, shown before the
// choice and granted as shown, never random. The draw's numbers (`NEWS_DRAW`) live in meta-time.ts: the start reads them,
// this pool stays lazy. Texts: the lazy `news` area (`news.<id>.{title,text,a,b}`, `NewsKey`), own text
// (docs/content-sources.md). Plain object literals only (content.md).
import type { NewsRewardId } from './meta.ts';
import type { Season } from './season.ts';

export interface NewsDef {
  readonly id: string;
  /** The rewards of answers `a` and `b`: two different kinds (two buffs: two visitors), so neither is strictly better. */
  readonly answers: readonly [NewsRewardId, NewsRewardId];
  /** Drawn only in this season (or these; `seasonAt`, ADR 026); none — any season. */
  readonly season?: Season | readonly Season[];
}

/** What a news card holds: columns of text, lines of a title / a text, columns and lines of an answer button. */
export interface NewsCardFit {
  readonly cols: number;
  readonly titleLines: number;
  readonly textLines: number;
  readonly answerCols: number;
  readonly answerLines: number;
}

export const NEWS = {
  /**
   * The news card at 360 px (M6-15 lays it out to these): (360 − 2 × 12 sheet padding − 2 × 12 card padding) =
   * 312 css px at 12 css px a glyph (`--font-s` at 360 × 780 @2, the widest normal-text cell on a 360 phone) = 26
   * columns; an answer button has 2 × 8 px of its own padding → 24. Words wrap whole (a space = one column, more than
   * the font's half cell). `large`: the larger-text pref, 16 css px a glyph → 19 / 18 columns. Past these the card
   * scrolls — no fixed heights anywhere in it; M6-15 checks by rendered extents and in `e2e:linux`.
   */
  card: {
    normal: { cols: 26, titleLines: 1, textLines: 6, answerCols: 24, answerLines: 2 },
    large: { cols: 19, titleLines: 2, textLines: 8, answerCols: 18, answerLines: 2 },
  },
  /**
   * FROZEN ONCE SHIPPED: the draw picks by index (`pickStable` keeps old picks only when items are appended). Seasonal
   * items carry `season`; every season keeps enough items for weeks without a repeat (content test).
   */
  list: [
    { id: 'geese', answers: ['glory5', 'income15'] },
    { id: 'leakyThatch', answers: ['buffIncome', 'income10'], season: ['spring', 'summer', 'autumn'] },
    { id: 'kobzarAtWell', answers: ['buffGlory', 'pysanka'] },
    { id: 'potterWheel', answers: ['income20', 'pysanka'] },
    { id: 'cowInPeas', answers: ['buffIncome', 'income15'], season: 'summer' },
    { id: 'maidanDrill', answers: ['glory10', 'buffGlory'] },
    { id: 'honeyHarvest', answers: ['income20', 'glory10'], season: 'summer' },
    { id: 'dniproFog', answers: ['buffIncome', 'glory5'] },
    { id: 'chumakCamp', answers: ['income15', 'glory5'], season: ['spring', 'summer', 'autumn'] },
    { id: 'laneWedding', answers: ['buffGlory', 'income20'] },
    { id: 'pysankaPainter', answers: ['pysanka', 'income20'], season: 'spring' },
    { id: 'steppeStorm', answers: ['income20', 'pysanka'], season: ['spring', 'summer'] },
    { id: 'lostTraveller', answers: ['buffIncome', 'glory5'] },
    { id: 'biggestFish', answers: ['glory5', 'income15'] },
    { id: 'smithy', answers: ['buffIncome', 'glory10'] },
    { id: 'firstSnow', answers: ['income15', 'buffGlory'], season: ['autumn', 'winter'] },
    { id: 'swallows', answers: ['buffIncome', 'income15'], season: 'spring' },
    { id: 'tavernSong', answers: ['buffGlory', 'income10'] },
    { id: 'silkMerchant', answers: ['income20', 'glory10'] },
    { id: 'backwater', answers: ['glory5', 'income10'], season: 'summer' },
    { id: 'harvestToloka', answers: ['income20', 'buffIncome'], season: 'summer' },
    { id: 'obzhynky', answers: ['pysanka', 'buffGlory'], season: 'summer' },
    { id: 'reedSheep', answers: ['glory5', 'income10'] },
    { id: 'windmill', answers: ['buffIncome', 'income15'] },
    { id: 'vechornytsi', answers: ['income15', 'buffGlory'], season: ['autumn', 'winter'] },
    { id: 'blizzard', answers: ['buffIncome', 'glory10'], season: 'winter' },
    { id: 'carollers', answers: ['glory10', 'buffGlory'], season: 'winter' },
    { id: 'ferryman', answers: ['income20', 'glory10'], season: ['spring', 'summer', 'autumn'] },
    { id: 'freshBread', answers: ['income10', 'glory5'] },
    { id: 'flourPuppy', answers: ['buffIncome', 'glory5'] },
    { id: 'oldZaporozhian', answers: ['buffGlory', 'income15'] },
    { id: 'lirnyk', answers: ['buffGlory', 'pysanka'] },
    { id: 'embroidery', answers: ['pysanka', 'income20'] },
    { id: 'haymaking', answers: ['income15', 'buffIncome'], season: 'summer' },
    { id: 'catOnRoof', answers: ['glory5', 'buffIncome'] },
    { id: 'watermelons', answers: ['income20', 'glory10'], season: ['summer', 'autumn'] },
    { id: 'orchard', answers: ['income15', 'glory5'], season: ['summer', 'autumn'] },
    { id: 'footbridge', answers: ['glory10', 'income10'], season: 'spring' },
    { id: 'letterWriter', answers: ['pysanka', 'buffIncome'] },
    { id: 'mushrooms', answers: ['income15', 'glory5'], season: ['summer', 'autumn'] },
    { id: 'horseRace', answers: ['glory10', 'income15'] },
    { id: 'mallows', answers: ['buffIncome', 'pysanka'], season: 'summer' },
    { id: 'grandpaAdvice', answers: ['buffIncome', 'buffGlory'] },
    { id: 'fairOpens', answers: ['income20', 'buffGlory'] },
  ],
} as const satisfies {
  readonly card: { readonly normal: NewsCardFit; readonly large: NewsCardFit };
  readonly list: readonly NewsDef[];
};
export type NewsId = (typeof NEWS.list)[number]['id'];
/** A news item's strings (lazy `news` area): its title, its text and its two answers. */
export type NewsKey = `news.${NewsId}.${'title' | 'text' | 'a' | 'b'}`;
