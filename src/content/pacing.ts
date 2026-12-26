// The target pace (SPEC §2.3, §12.3; plan M1-03): the corridor `pnpm balance --check` holds land 1 to (M1-14).
// The bot plays `sessionsPerDay` sessions of `sessionSec` (plan Q10: one MAX press on the best target = one action).

export const PACING = {
  /** First purchase within this many seconds of a new game. */
  firstPurchaseMaxSec: 15,
  /** Bloom of land 1 within [min, max] days at the session rhythm below. */
  bloomDays: { min: 4, max: 6 },
  /** Each next land takes 30–50 % longer (checked from land 2, M5). */
  nextLandSlowdown: { min: 1.3, max: 1.5 },
  /** «Відчутні» purchases (new tier, new building, new Sich tier, new unit type) bought from 8 h of offline income. */
  offline8hNoticeable: { min: 2, max: 4 },
  /** Economy actions (purchase presses, hires) per session (median), from S2 on: S1 is onboarding (owner 2026-11-22).
   * Raid starts and claims are counted apart (`raidActionsMax`, owner 2026-11-24). */
  sessionActions: { min: 5, max: 15 },
  /** Report only: actions in S1 (the M2-27 tune runs ~35 there). */
  s1MaxActions: 40,
  /** First raid (the 5-min scouting) within this many seconds of a new game (SPEC §2.3 «< 3 хв»; M3-08). */
  firstRaidMaxSec: 180,
  /** Raid starts + claims per session, from S2 — a gate of its own, apart from `sessionActions` (owner 2026-11-24). */
  raidActionsMax: 4,
  /** Profile `ads` (every rewarded placement at its limit): each land's Bloom no sooner than free's days / this (§2.3). */
  adsMaxSpeedup: 1.5,
  /** Profile `payer` (ads + starter + basket M monthly + every pysanka into the sinks): the same bound, 1.75 (§2.3, M8-15). */
  payerMaxSpeedup: 1.75,
  /** Profile free (M8, Q6): pysanky earned a day, the mean over the days up to the last Bloom (SPEC §2.3 «≈ 15–25»). */
  pysankyPerDay: { min: 15, max: 25 },
  /** The same gate for a game started at Koliada, two weeks of ×2 once a year (owner 2026-12-27, M6-11). */
  pysankyPerDayKoliada: { min: 15, max: 30 },
  /** Profile free: the 3rd raid slot bought by this day of the run (SPEC §2.3 «до дня ~14»). */
  raidSlotMaxDay: 14,
  /** Report only: share of the ducats earned that came from raid loot (plan M3 §4: ≈ 5–15 %). */
  raidLootShare: { min: 0.05, max: 0.15 },
  /** The bot's day. */
  sessionsPerDay: 2,
  sessionSec: 7 * 60,
  /** The bot taps the world every this many seconds during a session (SPEC §12.3). */
  tapEverySec: 2,
  /** Hours (UTC) the two daily sessions start at; the gaps between them are offline. */
  sessionStartHours: [8, 20],
  /** Novelty (SPEC §2.3–2.4, ADR 009): sessions in a row with nothing new, week 1 (14 sessions); days, days 8–60. */
  // Week 1 counts only up to the bloom session (after bloom the move is the novelty, M5). M1 allowed 1 empty session;
  // back to 0 with the story beats and «Наказ кошового» of M2 (owner, 2026-11-19; M2-27).
  novelty: { week1Sessions: 14, maxSessionsWithoutNovelty: 0, maxDaysWithoutNovelty: 0 },
} as const;

/** A novelty the simulator logs (what exists in the core). A step of «Наказ кошового» is new, a chore is not (plan Q6). */
export type NoveltyKind =
  | 'firstPurchase'
  | 'building'
  | 'tier'
  | 'sichBuilding'
  | 'sichTier'
  | 'firstHire'
  | 'churchOpen'
  | 'firstStorm'
  | 'bloom'
  /** A story beat fired (ref: the beat id, SPEC §2.5). */
  | 'storyBeat'
  /** A step of «Наказ кошового» claimed (ref: the step id; generated: `generated:<id>@<level>`, SPEC §3.10). */
  | 'chainStep'
  /** The first raid sent (SPEC §2.4, M3-08). */
  | 'firstRaid'
  /** A relic found, each new one (ref: the relic id). */
  | 'firstRelic'
  /** The first start of a raid tier (ref: the tier id). */
  | 'raidTier'
  /** A hero joined (ref: the hero id; M4-09). */
  | 'heroJoined'
  /** A culture branch opened (ref: the branch id). */
  | 'cultureBranch'
  /** The first rank of a culture node (ref: the node id). */
  | 'cultureNode'
  /** The move to the next land (M5-10, SPEC §2.4). */
  | 'resettle'
  /** A land entered (ref: the land id). */
  | 'landEntered'
  /** The first rank of a legacy-tree node (ref: the node id). */
  | 'legacyNode'
  /** A step of the land's mechanic opened (ref: `step<n>`; step 1 is the land's entry). */
  | 'mechanicStep'
  /** The first net set in land 2. */
  | 'netsFirst';

/** One entry of the discovery calendar (SPEC §2.4) the M1 simulator can measure: first seen within [min, max] sessions. */
export interface CalendarEntry {
  readonly id: string;
  readonly kind: NoveltyKind;
  /**
   * `building` / `sichBuilding` / `storyBeat` / `chainStep` / `raidTier` / `heroJoined` / `cultureBranch` / `cultureNode`: an id; `tier` / `sichTier`: `<id>@<level>`;
   * otherwise empty. An empty ref matches the first novelty of the kind, whatever its ref (`firstRelic`: any relic).
   */
  readonly ref: string;
  /**
   * The window in sessions: absolute (S1 = the first session of the run), or — with `fromEntry` — counted from the
   * session the land was entered in (1 = that session), for the entries of a land after the first.
   */
  readonly sessions: { readonly min: number; readonly max: number };
  readonly fromEntry?: true;
}

/** Land 1, week 1: the bold (M1-measurable) rows of SPEC §2.4 and the story beats of M2 (Q7; a beat's window is the
 * one of its trigger's row). Windows are targets, not a script. */
export const CALENDAR_LAND1: readonly CalendarEntry[] = [
  { id: 'first-purchase', kind: 'firstPurchase', ref: '', sessions: { min: 1, max: 1 } },
  { id: 'garden', kind: 'building', ref: 'garden', sessions: { min: 1, max: 2 } },
  { id: 'apiary', kind: 'building', ref: 'apiary', sessions: { min: 1, max: 2 } },
  { id: 'first-cossack', kind: 'firstHire', ref: '', sessions: { min: 1, max: 2 } },
  { id: 'beat-shore', kind: 'storyBeat', ref: 'khortytsia.shore', sessions: { min: 1, max: 1 } },
  { id: 'beat-messenger', kind: 'storyBeat', ref: 'khortytsia.messenger', sessions: { min: 1, max: 3 } },
  { id: 'kurins', kind: 'sichBuilding', ref: 'kurins', sessions: { min: 1, max: 2 } },
  { id: 'field-10', kind: 'tier', ref: 'field@10', sessions: { min: 1, max: 2 } },
  { id: 'windmill', kind: 'building', ref: 'windmill', sessions: { min: 1, max: 3 } },
  { id: 'potter', kind: 'building', ref: 'potter', sessions: { min: 2, max: 4 } },
  { id: 'first-storm', kind: 'firstStorm', ref: '', sessions: { min: 2, max: 6 } },
  { id: 'smithy', kind: 'building', ref: 'smithy', sessions: { min: 3, max: 5 } },
  { id: 'maidan-10', kind: 'sichTier', ref: 'maidan@10', sessions: { min: 3, max: 5 } },
  { id: 'beat-council', kind: 'storyBeat', ref: 'khortytsia.council', sessions: { min: 3, max: 5 } },
  { id: 'tavern', kind: 'building', ref: 'tavern', sessions: { min: 4, max: 6 } },
  { id: 'fair', kind: 'building', ref: 'fair', sessions: { min: 5, max: 8 } },
  { id: 'church', kind: 'churchOpen', ref: '', sessions: { min: 6, max: 9 } },
  { id: 'beat-pokrova', kind: 'storyBeat', ref: 'khortytsia.pokrova', sessions: { min: 6, max: 9 } },
  { id: 'bloom', kind: 'bloom', ref: '', sessions: { min: 8, max: 12 } },
  // M5-15: «Вниз за пороги» fires with the Bloom.
  { id: 'beat-down', kind: 'storyBeat', ref: 'khortytsia.bloom', sessions: { min: 8, max: 12 } },
  // M3 (SPEC §2.4, plan M3-08): the scouting in S1 (≤ firstRaidMaxSec), the first relic S2–S5 (the pity, Q5), 4 h S6–S10.
  { id: 'first-raid', kind: 'firstRaid', ref: '', sessions: { min: 1, max: 1 } },
  { id: 'first-relic', kind: 'firstRelic', ref: '', sessions: { min: 2, max: 5 } },
  { id: 'raid-4h', kind: 'raidTier', ref: 'h4', sessions: { min: 6, max: 10 } },
  // M4-08 (SPEC §2.4, plan M4 Q4/Q5): the heroes' beats — the Кобзар with tavern 10, the Характерник after the raids won of his beat.
  { id: 'beat-kobzar', kind: 'storyBeat', ref: 'khortytsia.kobzar', sessions: { min: 5, max: 8 } },
  { id: 'beat-kharakternyk', kind: 'storyBeat', ref: 'khortytsia.kharakternyk', sessions: { min: 8, max: 12 } },
  // M4-09 (SPEC §2.4, §12.3): each hero as he joins (the moment of his beat, measured as the system's own novelty) and
  // each culture branch as it opens.
  { id: 'hero-otaman', kind: 'heroJoined', ref: 'otaman', sessions: { min: 3, max: 5 } },
  { id: 'branch-music', kind: 'cultureBranch', ref: 'music', sessions: { min: 4, max: 6 } },
  { id: 'hero-kobzar', kind: 'heroJoined', ref: 'kobzar', sessions: { min: 5, max: 8 } },
  { id: 'branch-customs', kind: 'cultureBranch', ref: 'customs', sessions: { min: 6, max: 9 } },
  { id: 'hero-kharakternyk', kind: 'heroJoined', ref: 'kharakternyk', sessions: { min: 8, max: 12 } },
];

/**
 * Land 2 (Великий Луг; M5-10, SPEC §2.4 «Край 2 у M5», §2.5): the move and the entry in the windows of land 1's Bloom row,
 * every other entry counted from the session the land was entered in (`fromEntry`). Windows are targets, not a script.
 */
export const CALENDAR_LAND2: readonly CalendarEntry[] = [
  { id: 'resettle', kind: 'resettle', ref: '', sessions: { min: 8, max: 12 } },
  // Q18: the move is on the Bloom step, so the entry shares the Bloom / move window (S8–S12, SPEC §2.4 rows S9–S10).
  { id: 'land-entered', kind: 'landEntered', ref: 'velykyi-luh', sessions: { min: 8, max: 12 } },
  // The land's first novelties — «Острів серед плавнів» and the first net — come with the entry, so they are counted
  // from it (owner 2026-12-27, M6-11: S11–S14 refused the moves on S8–S10 the entry's own window allows).
  { id: 'beat-island', kind: 'storyBeat', ref: 'velykyi-luh.island', sessions: { min: 1, max: 2 }, fromEntry: true },
  { id: 'legacy-node', kind: 'legacyNode', ref: '', sessions: { min: 1, max: 1 }, fromEntry: true },
  { id: 'nets-first', kind: 'netsFirst', ref: '', sessions: { min: 1, max: 2 }, fromEntry: true },
  {
    id: 'beat-fishermen',
    kind: 'storyBeat',
    ref: 'velykyi-luh.fishermen',
    sessions: { min: 1, max: 2 },
    fromEntry: true,
  },
  // «Вечорниці» = the fishing camps (Sich special) at 10: the glory carried from land 1 brings them early.
  {
    id: 'beat-vechornytsi',
    kind: 'storyBeat',
    ref: 'velykyi-luh.vechornytsi',
    sessions: { min: 2, max: 8 },
    fromEntry: true,
  },
  // The steps (SPEC §2.4: on entry — in the middle — before the Bloom): the catch of 30 and 60 of the nets' own pace.
  { id: 'step-2', kind: 'mechanicStep', ref: 'step2', sessions: { min: 6, max: 10 }, fromEntry: true },
  { id: 'step-3', kind: 'mechanicStep', ref: 'step3', sessions: { min: 9, max: 13 }, fromEntry: true },
  { id: 'beat-flood', kind: 'storyBeat', ref: 'velykyi-luh.flood', sessions: { min: 9, max: 13 }, fromEntry: true },
  // The Bloom: 1.3–1.5 × land 1's 8–12 sessions (§2.3).
  { id: 'bloom-2', kind: 'bloom', ref: 'velykyi-luh', sessions: { min: 12, max: 17 }, fromEntry: true },
  { id: 'beat-sea', kind: 'storyBeat', ref: 'velykyi-luh.bloom', sessions: { min: 12, max: 17 }, fromEntry: true },
];

/**
 * The M6 records of SPEC §2.4: the session the run first meets each (the stork's first catch, the weather's first
 * bonus, a visitor's buff, the deal of the day, the news), and the first achievement. The balance report shows them
 * against these windows; none is a gate, and none counts as a novelty of the gates above.
 */
export const RECORDS_M6 = [
  { id: 'stork', sessions: { min: 1, max: 2 } },
  { id: 'weather', sessions: { min: 1, max: 4 } },
  { id: 'visitor', sessions: { min: 1, max: 5 } },
  { id: 'deal', sessions: { min: 5, max: 8 } },
  { id: 'news', sessions: { min: 7, max: 8 } },
  { id: 'achievement', sessions: null },
] as const;
