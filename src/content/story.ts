// Story beats of the lands (SPEC §2.5; plan §0 «Віхи», M2-22, Q7, Q14). A beat is a short historical scene — a title,
// 1–3 sentences and a portrait from the sprites the game already has — that fires once, when its monotone trigger
// first holds (checked by the core after every `advance` and action, so offline too). Land 1 has the beats whose
// triggers exist in this build: «Рада на майдані» brings the otaman (M4-04, save v5), «Кобзар біля шинку» and
// «Характерник на Січі» their heroes (M4-08), «Вниз за пороги» the Bloom (M5-15; its window leads to «Край»). Texts: i18n `story.<land>.<beat>.title|text`, sources in
// docs/content-sources.md. Reward sizes: гіпотеза, kept small — 10/15/30 min pushed Майдан 10 to S2 and the session
// actions over 15 (pnpm balance, M2-22); kept in M2-27 (the retune slowed the economy instead, plan R4).
import type { HeroId } from './heroes.ts';
import type { Reward } from './rewards.ts';
import type { SichBuildingId } from './sich.ts';
import type { BuildingId, VillageId } from './lands.ts';

export const STORY_BEAT_IDS = [
  'khortytsia.shore',
  'khortytsia.messenger',
  'khortytsia.council',
  'khortytsia.pokrova',
  // M4-08 (plan M4 Q4, Q5): the heroes' beats, appended — an id once shipped is never renamed or reordered.
  'khortytsia.kobzar',
  'khortytsia.kharakternyk',
  // M5-04: land 2 (Великий Луг, SPEC §2.5), appended. A beat fires only in its own land (`dueBeats`).
  'velykyi-luh.island',
  'velykyi-luh.fishermen',
  'velykyi-luh.vechornytsi',
  'velykyi-luh.flood',
  'velykyi-luh.bloom',
  // M5-15: land 1's Bloom («Вниз за пороги», SPEC §2.5), appended.
  'khortytsia.bloom',
] as const;
export type StoryBeatId = (typeof STORY_BEAT_IDS)[number];

/** Who looks out of the beat's frame (Q14: an existing sprite ×2; 48×48 portraits are M9). */
export type PortraitId = 'kharakternyk' | 'kobzar' | 'messenger' | 'otaman';

/** The largest sprite frame a portrait box holds (atlas px); the box is twice that (plan M2-25). Cosmetic. */
export const PORTRAIT_MAX_PX = { w: 32, h: 36 } as const;

/** A monotone condition: once it holds, it holds for good (levels and counters only grow within a land). */
export type StoryTrigger =
  | { readonly kind: 'start' }
  | { readonly kind: 'building'; readonly id: BuildingId; readonly level: number }
  | { readonly kind: 'sich'; readonly id: SichBuildingId; readonly level: number }
  /** Cossacks hired, all told (`stats.hires`: a lifetime counter across lands, not reset by resettling). */
  | { readonly kind: 'hired'; readonly count: number }
  /** Storms the windmill weathered (`village.mechanic.stormsSurvived`). */
  | { readonly kind: 'storms'; readonly count: number }
  /** Catch hauled from the nets, all told (land 2: `village.mechanic.catchTotal`, M5-07). */
  | { readonly kind: 'catch'; readonly count: number }
  /** The land's mechanic reached step `step` (SPEC §2.4: three steps per land; land 2's derive from the catch). */
  | { readonly kind: 'mechanicStep'; readonly step: number }
  /**
   * Raids won in this land, all told (`stats.raidsWon`, M4-08): raised by the claim of a won raid, never by its return,
   * so only an action meets it (a hero beat may use it — rules/core.md).
   */
  | { readonly kind: 'raidsWon'; readonly count: number }
  | { readonly kind: 'bloom' };

/**
 * What a beat gives when it fires: a reward in minutes or pysanky (shared with quests), or a hero (M4, ADR 013: he
 * arrives at level 1, event `HeroJoined`; `checkStory`). Culture branches open by a derived
 * condition, not by a reward (culture.ts).
 */
export type StoryReward = Reward | { readonly kind: 'unlock'; readonly hero: HeroId };

export interface StoryBeat {
  readonly id: StoryBeatId;
  readonly land: VillageId;
  readonly trigger: StoryTrigger;
  readonly portrait: PortraitId;
  readonly reward: StoryReward | null;
  readonly titleKey: string;
  readonly textKey: string;
}

/** In the order of the discovery calendar (SPEC §2.4); several beats due at once fire in this order. */
export const STORY_BEATS: readonly StoryBeat[] = [
  {
    id: 'khortytsia.shore',
    land: 'khortytsia',
    trigger: { kind: 'start' },
    portrait: 'kobzar',
    reward: null,
    titleKey: 'story.khortytsia.shore.title',
    textKey: 'story.khortytsia.shore.text',
  },
  {
    id: 'khortytsia.messenger',
    land: 'khortytsia',
    trigger: { kind: 'hired', count: 3 },
    portrait: 'messenger',
    reward: { kind: 'gloryMinutes', minutes: 5 },
    titleKey: 'story.khortytsia.messenger.title',
    textKey: 'story.khortytsia.messenger.text',
  },
  {
    id: 'khortytsia.council',
    land: 'khortytsia',
    trigger: { kind: 'sich', id: 'maidan', level: 10 },
    portrait: 'otaman',
    // Q16 (plan M4): the otaman himself is the reward (the 2 min of glory before M4-04 are gone).
    reward: { kind: 'unlock', hero: 'otaman' },
    titleKey: 'story.khortytsia.council.title',
    textKey: 'story.khortytsia.council.text',
  },
  {
    id: 'khortytsia.pokrova',
    land: 'khortytsia',
    // «Церква відкрита» = the church stands (level 1); it can be bought once every farm building is at 25.
    trigger: { kind: 'sich', id: 'church', level: 1 },
    portrait: 'kobzar',
    reward: { kind: 'gloryMinutes', minutes: 3 },
    titleKey: 'story.khortytsia.pokrova.title',
    textKey: 'story.khortytsia.pokrova.text',
  },
  {
    id: 'khortytsia.kobzar',
    land: 'khortytsia',
    // Q5 (plan M4): the tavern at 10 (S5–S8); «Музика» opened with its first level, the Кобзар comes to sing there.
    trigger: { kind: 'building', id: 'tavern', level: 10 },
    portrait: 'kobzar',
    reward: { kind: 'unlock', hero: 'kobzar' },
    titleKey: 'story.khortytsia.kobzar.title',
    textKey: 'story.khortytsia.kobzar.text',
  },
  {
    id: 'khortytsia.kharakternyk',
    land: 'khortytsia',
    // Q4 (plan M4): fifteen raids won (S8–S12; tuned from ten, which fired at S5–S7).
    trigger: { kind: 'raidsWon', count: 15 },
    portrait: 'kharakternyk',
    reward: { kind: 'unlock', hero: 'kharakternyk' },
    titleKey: 'story.khortytsia.kharakternyk.title',
    textKey: 'story.khortytsia.kharakternyk.text',
  },
  // Land 2 (M5-04, SPEC §2.5). Rewards: гіпотеза (M5-10) — «Вечорниці» 10 min of glory as Q11 says.
  {
    id: 'velykyi-luh.island',
    land: 'velykyi-luh',
    trigger: { kind: 'start' },
    portrait: 'otaman',
    reward: null,
    titleKey: 'story.velykyi-luh.island.title',
    textKey: 'story.velykyi-luh.island.text',
  },
  {
    id: 'velykyi-luh.fishermen',
    land: 'velykyi-luh',
    // «Перша сіть»: the first haul brings fishermen to the camp.
    trigger: { kind: 'catch', count: 1 },
    portrait: 'messenger',
    reward: { kind: 'incomeMinutes', minutes: 10 },
    titleKey: 'story.velykyi-luh.fishermen.title',
    textKey: 'story.velykyi-luh.fishermen.text',
  },
  {
    id: 'velykyi-luh.vechornytsi',
    land: 'velykyi-luh',
    // The land's special building is «Рибальські коші».
    trigger: { kind: 'sich', id: 'special', level: 10 },
    portrait: 'kobzar',
    reward: { kind: 'gloryMinutes', minutes: 10 },
    titleKey: 'story.velykyi-luh.vechornytsi.title',
    textKey: 'story.velykyi-luh.vechornytsi.text',
  },
  {
    id: 'velykyi-luh.flood',
    land: 'velykyi-luh',
    // Step 3 of the nets opens the flood («весняна» is an image: the water is a function of time, SPEC §3.7).
    trigger: { kind: 'mechanicStep', step: 3 },
    portrait: 'otaman',
    reward: { kind: 'pysanky', n: 3 },
    titleKey: 'story.velykyi-luh.flood.title',
    textKey: 'story.velykyi-luh.flood.text',
  },
  {
    id: 'velykyi-luh.bloom',
    land: 'velykyi-luh',
    // «Шлях до моря» (Q9): the end of the MVP road; its call to action leads to «Край».
    trigger: { kind: 'bloom' },
    portrait: 'kobzar',
    reward: null,
    titleKey: 'story.velykyi-luh.bloom.title',
    textKey: 'story.velykyi-luh.bloom.text',
  },
  {
    id: 'khortytsia.bloom',
    land: 'khortytsia',
    // «Вниз за пороги» (SPEC §2.5): the Bloom — access, not a bonus; its call to action leads to «Край».
    trigger: { kind: 'bloom' },
    portrait: 'otaman',
    reward: null,
    titleKey: 'story.khortytsia.bloom.title',
    textKey: 'story.khortytsia.bloom.text',
  },
];
