// Quests of M2 (SPEC §3.10; plan §0 «Квести», M2-23): «Наказ кошового» — one active step of the land's chain in the
// order of the discovery calendar (SPEC §2.4), then generated «raise the nearest building to its next milestone»;
// and chores — always one active, the next one picked by `hash32` among the chores whose system is in this build,
// at most `CHORES.maxClaimsPerDay` rewards a day (after that only the counter runs). Daily and weekly quests: M8
// (plan M8-03, ADR 022) — pools at the end of this file.
// Completion is derived (a level reached, or a counter grown by `n` since the step began — `base` in the state); the
// player takes the reward with `claimQuest`. Texts: i18n `quest.<id>.title` (`{count}` = the goal's `n`, plurals in
// the locale). Reward sizes: small and scale-free (SPEC §3.10: a step 5–15 min of income or 3–5 min of glory, chores
// 3–10 min); M2-27 (the bot claims every quest) set the chain spacing, the glory onboarding steps and chores at 3 min.
// FROZEN ONCE SHIPPED: chain step ids, chore ids and their order (saves store a chain index and a chore id; the v2 → v3
// migration walks this chain). Append only — removing, renaming or reordering one needs a save migration (the order
// was respaced in M2-27, before M2 shipped). One approved exception (owner, plan M3 Q7): `khortytsia.raid1` was
// inserted after `khortytsia.hire1` with save v4 — the v3 → v4 migration shifts the saved indices past `hire1` by one;
// and the second (plan M4 Q12): `khortytsia.culture1` after `khortytsia.tavern1` with save v5 (004 shifts past it).
// Goals and rewards may be retuned.
import type { HolidayId } from './holidays.ts';
import type { Reward } from './rewards.ts';
import type { SichBuildingId } from './sich.ts';
import type { BuildingId, LandMechanic, VillageId } from './lands.ts';

/** A building of the land (farm/suburb) or of the Sich at `level` or above. */
export type LevelGoal =
  | { readonly kind: 'building'; readonly id: BuildingId; readonly level: number }
  | { readonly kind: 'sich'; readonly id: SichBuildingId; readonly level: number };

/** The monotone counters a quest can count (`GameState.stats`). */
export type StatId =
  | 'taps'
  | 'purchases'
  | 'levelsBought'
  | 'hires'
  | 'tapIncomeSec'
  | 'raidsSent'
  | 'raidsDone'
  /** v5 (M4): culture ranks bought, all told. */
  | 'cultureRanks'
  /** v5 (M4): hero levels bought (the free first level of an arrival is not one). */
  | 'heroLevels'
  /** v6 (M5-07): nets set / hauled in land 2, all told. */
  | 'netsSet'
  | 'netsHauled'
  /** v7 (M8-04, ADR 022): building tiers reached, all told (a bulk buy over two milestones counts two). */
  | 'tiersReached'
  /**
   * v7 (M8-04): storms weathered in any land, all told (SPEC §3.10 «Пережий 5 бур»); land 1's `stormsSurvived` belongs
   * to the land and starts again on a move.
   */
  | 'storms'
  /** v9 (M6-08): storks caught, all told (an action only: time catches none). */
  | 'storks';

/** `stat` grown by `n` since the quest began. */
export interface CountGoal {
  readonly kind: 'count';
  readonly stat: StatId;
  readonly n: number;
}

export type QuestGoal = LevelGoal | CountGoal;

/**
 * Systems a quest can need that this build may not have: a chore with `requires` is offered only when its system is in
 * `BUILD_SYSTEMS` (and the game can use it now — core `choreSystems`). Raids came with M3 (plan M3-07: «Відправ
 * похід», «Заверши 2 походи»), culture and heroes with M4 (M4-08: a rank to learn / a hero to level), storks with M6
 * (M6-08: once one is caught).
 */
export type SystemId = 'raids' | 'culture' | 'heroes' | 'storks';
export const BUILD_SYSTEMS: readonly SystemId[] = ['raids', 'culture', 'heroes', 'storks'];

export const CHAIN_STEP_IDS = [
  'khortytsia.field1',
  'khortytsia.garden1',
  'khortytsia.hire1',
  'khortytsia.raid1',
  'khortytsia.field10',
  'khortytsia.apiary1',
  'khortytsia.hire3',
  'khortytsia.kurins1',
  'khortytsia.garden10',
  'khortytsia.windmill1',
  'khortytsia.apiary10',
  'khortytsia.field25',
  'khortytsia.windmill10',
  'khortytsia.potter1',
  'khortytsia.maidan1',
  'khortytsia.hire10',
  'khortytsia.smithy1',
  'khortytsia.maidan10',
  'khortytsia.potter10',
  'khortytsia.walls1',
  'khortytsia.tavern1',
  'khortytsia.culture1',
  'khortytsia.treasury1',
  'khortytsia.smithy10',
  'khortytsia.fair1',
  'khortytsia.tavern10',
  'khortytsia.kurins10',
  'khortytsia.fair10',
  'khortytsia.church1',
  'khortytsia.field50',
  // M5-04: the chain of land 2 (Великий Луг), appended. Frozen from the first build a player can reach land 2 in
  // (M5-08); M5-07 inserted the nets steps (`nets1`, `hauls5`).
  'velykyi-luh.hayfield1',
  'velykyi-luh.cattle1',
  'velykyi-luh.nets1',
  'velykyi-luh.kurins1',
  'velykyi-luh.hayfield10',
  'velykyi-luh.bort1',
  'velykyi-luh.raid1',
  'velykyi-luh.cattle10',
  'velykyi-luh.special1',
  'velykyi-luh.smokehouse1',
  'velykyi-luh.maidan1',
  'velykyi-luh.bort10',
  'velykyi-luh.hauls5',
  'velykyi-luh.hayfield25',
  'velykyi-luh.reeds1',
  'velykyi-luh.walls1',
  'velykyi-luh.smokehouse10',
  'velykyi-luh.hire5',
  'velykyi-luh.boatyard1',
  'velykyi-luh.maidan10',
  'velykyi-luh.reeds10',
  'velykyi-luh.ferry1',
  'velykyi-luh.culture1',
  'velykyi-luh.treasury1',
  'velykyi-luh.boatyard10',
  'velykyi-luh.fishmarket1',
  'velykyi-luh.special10',
  'velykyi-luh.ferry10',
  'velykyi-luh.fishmarket10',
  'velykyi-luh.church1',
  'velykyi-luh.hayfield50',
] as const;
export type ChainStepId = (typeof CHAIN_STEP_IDS)[number];

export interface ChainStep {
  readonly id: ChainStepId;
  readonly land: VillageId;
  readonly goal: QuestGoal;
  readonly reward: Reward;
  readonly titleKey: string;
}

const income = (minutes: number): Reward => ({ kind: 'incomeMinutes', minutes });
const glory = (minutes: number): Reward => ({ kind: 'gloryMinutes', minutes });
const pysanky = (n: number): Reward => ({ kind: 'pysanky', n });

/**
 * Reward sizes of the chain (SPEC §3.10: 5–15 min of income or 3–5 min of glory). The first farm steps pay glory
 * (`onboarding`): paid in income, each claim bought the next step at once and the chain ran through S1 (M2-27).
 */
const STEP = { income: income(5), glory: glory(3), onboarding: glory(5) } as const;

/** The name of a step of land L: its id without the `<land>.` prefix. */
type StepName<L extends VillageId> = ChainStepId extends infer I ? (I extends `${L}.${infer N}` ? N : never) : never;

/** Steps of one land: each id written once, without its land prefix (start bytes, M5-04 review). */
function stepOf<L extends VillageId>(land: L) {
  return (name: StepName<L>, goal: QuestGoal, reward: Reward): ChainStep => {
    // `${L}.${StepName<L>}` is a ChainStepId by StepName's construction; TS cannot narrow a template back to the union.
    const id = `${land}.${name}` as ChainStepId;
    return { id, land, goal, reward, titleKey: `quest.${id}.title` };
  };
}
const step = stepOf('khortytsia');
const luh = stepOf('velykyi-luh');
const farm = (id: BuildingId, level: number): LevelGoal => ({ kind: 'building', id, level });
const sich = (id: SichBuildingId, level: number): LevelGoal => ({ kind: 'sich', id, level });
const hired = (n: number): CountGoal => ({ kind: 'count', stat: 'hires', n });
const raidsSent = (n: number): CountGoal => ({ kind: 'count', stat: 'raidsSent', n });
const cultureRanks = (n: number): CountGoal => ({ kind: 'count', stat: 'cultureRanks', n });
const count = (stat: StatId, n: number): CountGoal => ({ kind: 'count', stat, n });

/**
 * Land 1, in the order of the calendar (SPEC §2.4 S1…S8). The first five are the onboarding (SPEC §10, M9). Spaced in
 * M2-27 so that a goal takes real play: the cheap level-1 steps (windmill, potter, maidan) sit behind level-10/25 goals.
 */
export const QUEST_CHAIN: readonly ChainStep[] = [
  step('field1', farm('field', 1), STEP.onboarding),
  step('garden1', farm('garden', 1), STEP.onboarding),
  step('hire1', hired(1), STEP.glory),
  // Q7: the first raid right after the first Cossack (SPEC §10 «… відправ у розвідку»); inserted with save v4.
  step('raid1', raidsSent(1), STEP.glory),
  step('field10', farm('field', 10), STEP.onboarding),
  step('apiary1', farm('apiary', 1), STEP.onboarding),
  step('hire3', hired(3), STEP.glory),
  step('kurins1', sich('kurins', 1), STEP.glory),
  step('garden10', farm('garden', 10), STEP.income),
  step('windmill1', farm('windmill', 1), STEP.income),
  step('apiary10', farm('apiary', 10), STEP.income),
  step('field25', farm('field', 25), STEP.income),
  step('windmill10', farm('windmill', 10), STEP.income),
  step('potter1', farm('potter', 1), STEP.income),
  step('maidan1', sich('maidan', 1), STEP.glory),
  step('hire10', hired(10), STEP.glory),
  step('smithy1', farm('smithy', 1), STEP.income),
  step('maidan10', sich('maidan', 10), STEP.glory),
  step('potter10', farm('potter', 10), STEP.income),
  step('walls1', sich('walls', 1), STEP.glory),
  step('tavern1', farm('tavern', 1), STEP.income),
  // Q12 (plan M4): the first culture rank once «Музика» opens with the tavern (its root «Кобзарські думи» is the one
  // node then within reach); inserted with save v5. Paid in glory, the currency culture costs.
  step('culture1', cultureRanks(1), STEP.glory),
  step('treasury1', sich('treasury', 1), STEP.glory),
  step('smithy10', farm('smithy', 10), STEP.income),
  step('fair1', farm('fair', 1), pysanky(2)),
  step('tavern10', farm('tavern', 10), STEP.income),
  step('kurins10', sich('kurins', 10), STEP.glory),
  step('fair10', farm('fair', 10), STEP.income),
  // The church can be bought once every farm building is at 25 (SPEC §3.2.1): this step waits for that.
  step('church1', sich('church', 1), pysanky(3)),
  step('field50', farm('field', 50), STEP.income),
];

/**
 * Land 2 (M5-04; SPEC §2.4 S11–S14 on): the shape of land 1's chain over the floodplain's buildings — the first steps
 * onboard the new land (glory: the purse starts small again), «Рибальські коші» early (its «Вечорниці» beat at 10).
 * Goals and rewards: гіпотеза for M5-10.
 */
const LUH_CHAIN: readonly ChainStep[] = [
  luh('hayfield1', farm('hayfield', 1), STEP.onboarding),
  luh('cattle1', farm('cattle', 1), STEP.onboarding),
  // The nets on entry (SPEC §2.4 step 1); a handful of hauls toward step 2 in the middle of the land.
  luh('nets1', count('netsSet', 1), STEP.glory),
  luh('kurins1', sich('kurins', 1), STEP.glory),
  luh('hayfield10', farm('hayfield', 10), STEP.onboarding),
  luh('bort1', farm('bort', 1), STEP.onboarding),
  luh('raid1', raidsSent(1), STEP.glory),
  luh('cattle10', farm('cattle', 10), STEP.income),
  luh('special1', sich('special', 1), STEP.glory),
  luh('smokehouse1', farm('smokehouse', 1), STEP.income),
  luh('maidan1', sich('maidan', 1), STEP.glory),
  luh('bort10', farm('bort', 10), STEP.income),
  luh('hauls5', count('netsHauled', 5), STEP.income),
  luh('hayfield25', farm('hayfield', 25), STEP.income),
  luh('reeds1', farm('reeds', 1), STEP.income),
  luh('walls1', sich('walls', 1), STEP.glory),
  luh('smokehouse10', farm('smokehouse', 10), STEP.income),
  luh('hire5', hired(5), STEP.glory),
  luh('boatyard1', farm('boatyard', 1), STEP.income),
  luh('maidan10', sich('maidan', 10), STEP.glory),
  luh('reeds10', farm('reeds', 10), STEP.income),
  luh('ferry1', farm('ferry', 1), STEP.income),
  luh('culture1', cultureRanks(1), STEP.glory),
  luh('treasury1', sich('treasury', 1), STEP.glory),
  luh('boatyard10', farm('boatyard', 10), STEP.income),
  luh('fishmarket1', farm('fishmarket', 1), pysanky(2)),
  luh('special10', sich('special', 10), STEP.glory),
  luh('ferry10', farm('ferry', 10), STEP.income),
  luh('fishmarket10', farm('fishmarket', 10), STEP.income),
  luh('church1', sich('church', 1), pysanky(3)),
  luh('hayfield50', farm('hayfield', 50), STEP.income),
];

/** Each land's listed chain (the chain state belongs to `village.id`). */
export const QUEST_CHAINS: { readonly [L in VillageId]: readonly ChainStep[] } = {
  khortytsia: QUEST_CHAIN,
  'velykyi-luh': LUH_CHAIN,
};

/** After the list: generated steps (SPEC §3.10). The reward follows the building's currency. */
export const CHAIN = {
  generated: {
    reward: { building: income(5), sich: glory(3) },
    /** `{building}` = the building's name, `{level}` = the target level. */
    titleKey: 'quest.chain.generated.title',
  },
} as const satisfies { generated: { reward: Readonly<Record<LevelGoal['kind'], Reward>>; titleKey: string } };

export const CHORE_IDS = [
  'chore.taps50',
  'chore.taps200',
  'chore.tapIncome60',
  'chore.levels10',
  'chore.levels25',
  'chore.purchases10',
  'chore.hire3',
  'chore.hire10',
  // M3-07: appended (never reorder) — they join the rotation by the reservoir pick (CHORES.moduloCount).
  'chore.raid1',
  'chore.raids2',
  // M4-08: appended (never reorder), offered while there is something to buy (plan M4 §0 «Квести»).
  'chore.culture1',
  'chore.hero1',
] as const;
export type ChoreId = (typeof CHORE_IDS)[number];

export interface ChoreDef {
  readonly id: ChoreId;
  /** A chore repeats: it can only count (a level, once reached, stays reached). */
  readonly goal: CountGoal;
  readonly reward: Reward;
  /** Offered only when this system is in the build (`BUILD_SYSTEMS`). */
  readonly requires?: SystemId;
  readonly titleKey: string;
}

function chore(id: ChoreId, stat: StatId, n: number, reward: Reward, requires?: SystemId): ChoreDef {
  const def: ChoreDef = { id, goal: { kind: 'count', stat, n }, reward, titleKey: `quest.${id}.title` };
  return requires === undefined ? def : { ...def, requires };
}

/** Every chore pays the SPEC §3.10 floor (3 min): ten a day are already ~30 min of income (M2-27). */
const CHORE_MINUTES = 3;

const CHORE_POOL: readonly ChoreDef[] = [
  chore('chore.taps50', 'taps', 50, income(CHORE_MINUTES)),
  chore('chore.taps200', 'taps', 200, income(CHORE_MINUTES)),
  // Seconds of income by taps: each tap adds TAP.incomeShare (0.3 s), so 60 s ≈ 200 taps.
  chore('chore.tapIncome60', 'tapIncomeSec', 60, income(CHORE_MINUTES)),
  chore('chore.levels10', 'levelsBought', 10, income(CHORE_MINUTES)),
  chore('chore.levels25', 'levelsBought', 25, income(CHORE_MINUTES)),
  chore('chore.purchases10', 'purchases', 10, income(CHORE_MINUTES)),
  chore('chore.hire3', 'hires', 3, glory(CHORE_MINUTES)),
  chore('chore.hire10', 'hires', 10, glory(CHORE_MINUTES)),
  // Raids (M3-07; SPEC §3.10 «Відправ похід»): a start moves `raidsSent`, a claim `raidsDone`. Army chores pay glory.
  chore('chore.raid1', 'raidsSent', 1, glory(CHORE_MINUTES), 'raids'),
  chore('chore.raids2', 'raidsDone', 2, glory(CHORE_MINUTES), 'raids'),
  // Culture and heroes (M4-08): one rank, one hero level bought (a hero's free arrival is not one). They cost glory, so
  // they pay glory.
  chore('chore.culture1', 'cultureRanks', 1, glory(CHORE_MINUTES), 'culture'),
  chore('chore.hero1', 'heroLevels', 1, glory(CHORE_MINUTES), 'heroes'),
];

export const CHORES = {
  /** Rewards a day (SPEC §3.10); the day is the local one of `maxSeen` (SPEC §3.9, plan Q9). */
  maxClaimsPerDay: 10,
  /** Keys the `hash32` stream of the chore picks; frozen (the active chore is stored, but the rotation should stay). */
  salt: 0xc407,
  /**
   * FROZEN: the first `moduloCount` chores of the pool (the M2 eight) keep the M2-23 pick, `hash32 % options`, so the
   * rotation of a shipped seed stays. Every chore appended after them joins by a reservoir step in pool order: the
   * `k`-th offered takes the pick with chance 1 / (offered so far), so each chore is as likely as any other and adding
   * one moves a pick only onto itself (core `nextChore`, test M3-07).
   */
  moduloCount: 8,
  /** In the order of CHORE_IDS. */
  pool: CHORE_POOL,
} as const;

// Daily and weekly quests (SPEC §3.10, plan M8 §0, M8-03, ADR 022; owner Q17 = default). Each day 3 dailies, each week
// (from Monday, monotone — SPEC §3.9) 3 weeklies, picked by `hash32` among the pool entries the game can do that day
// (`requires`; ids stored, like the chores). Goals are only `count` over monotone `stats`, never a land's building, so
// resettling carries them as they are. Completion is derived (`base` in the state). The rewards are the pool's, not
// the quest's: each daily pays `DAILY.reward`, all three `DAILY.bonus`; a weekly is ticked off, the chest
// (`WEEKLY.chest`) opens after all three. Titles: the lazy `daily` area table (`quest.<id>.title`, `{count}` = `n`).
// Goal sizes are a first pass («гіпотеза») for the M8-09 bot.
// FROZEN ONCE SHIPPED: the ids and their order (a stored pick names them; the hash picks by position) — append only.

/**
 * What a pool quest may need: a system, as a chore (`BUILD_SYSTEMS`), the current land's mechanic (its `kind`), or the
 * holiday of the day (M6-07: Easter's rows).
 */
export type PoolNeed = SystemId | LandMechanic['kind'] | HolidayId;

export interface PoolQuestDef<Id extends string = string> {
  readonly id: Id;
  readonly goal: { readonly kind: 'count'; readonly stat: StatId; readonly n: number };
  /**
   * Offered only on a day the game can do it: the system is ready (as a chore), the land's mechanic is this, or the
   * day is this holiday.
   */
  readonly requires?: PoolNeed;
  readonly titleKey: string;
}

export const DAILY_QUEST_IDS = [
  'daily.levels50',
  'daily.levels80',
  'daily.purchases20',
  'daily.purchases25',
  'daily.taps100',
  'daily.tapIncome120',
  'daily.hire5',
  'daily.raids2',
  'daily.raid2',
  'daily.culture2',
  'daily.hero1',
  'daily.nets3',
  'daily.hauls3',
  'daily.easterTaps150',
  'daily.easterPurchases30',
  'daily.easterLevels60',
  'daily.storks2',
] as const;
export type DailyQuestId = (typeof DAILY_QUEST_IDS)[number];

export const WEEKLY_QUEST_IDS = [
  'weekly.levels300',
  'weekly.purchases100',
  'weekly.tiers20',
  'weekly.taps1000',
  'weekly.hire25',
  'weekly.raids10',
  'weekly.culture5',
  'weekly.heroes3',
  'weekly.storms5',
  'weekly.hauls20',
] as const;
export type WeeklyQuestId = (typeof WEEKLY_QUEST_IDS)[number];

// Plain literals (no helper calls): nothing in the start scripts reads the pools yet, and a literal tree-shakes.
const DAILY_POOL: readonly PoolQuestDef<DailyQuestId>[] = [
  {
    id: 'daily.levels50',
    goal: { kind: 'count', stat: 'levelsBought', n: 50 },
    titleKey: 'quest.daily.levels50.title',
  },
  {
    id: 'daily.levels80',
    goal: { kind: 'count', stat: 'levelsBought', n: 80 },
    titleKey: 'quest.daily.levels80.title',
  },
  {
    id: 'daily.purchases20',
    goal: { kind: 'count', stat: 'purchases', n: 20 },
    titleKey: 'quest.daily.purchases20.title',
  },
  {
    id: 'daily.purchases25',
    goal: { kind: 'count', stat: 'purchases', n: 25 },
    titleKey: 'quest.daily.purchases25.title',
  },
  { id: 'daily.taps100', goal: { kind: 'count', stat: 'taps', n: 100 }, titleKey: 'quest.daily.taps100.title' },
  {
    id: 'daily.tapIncome120',
    goal: { kind: 'count', stat: 'tapIncomeSec', n: 120 },
    titleKey: 'quest.daily.tapIncome120.title',
  },
  { id: 'daily.hire5', goal: { kind: 'count', stat: 'hires', n: 5 }, titleKey: 'quest.daily.hire5.title' },
  // SPEC §3.10 «Заверши 2 походи»: raids only once the army can start the lowest tier (`raidReady`, as the chores).
  {
    id: 'daily.raids2',
    goal: { kind: 'count', stat: 'raidsDone', n: 2 },
    requires: 'raids',
    titleKey: 'quest.daily.raids2.title',
  },
  {
    id: 'daily.raid2',
    goal: { kind: 'count', stat: 'raidsSent', n: 2 },
    requires: 'raids',
    titleKey: 'quest.daily.raid2.title',
  },
  {
    id: 'daily.culture2',
    goal: { kind: 'count', stat: 'cultureRanks', n: 2 },
    requires: 'culture',
    titleKey: 'quest.daily.culture2.title',
  },
  {
    id: 'daily.hero1',
    goal: { kind: 'count', stat: 'heroLevels', n: 1 },
    requires: 'heroes',
    titleKey: 'quest.daily.hero1.title',
  },
  // The nets: only in a land of nets (land 2).
  {
    id: 'daily.nets3',
    goal: { kind: 'count', stat: 'netsSet', n: 3 },
    requires: 'nets',
    titleKey: 'quest.daily.nets3.title',
  },
  {
    id: 'daily.hauls3',
    goal: { kind: 'count', stat: 'netsHauled', n: 3 },
    requires: 'nets',
    titleKey: 'quest.daily.hauls3.title',
  },
  // Easter week (Q1, M6-07): 3 rows only its days may pick — outside `needs` on any other day, so no pick moves.
  {
    id: 'daily.easterTaps150',
    goal: { kind: 'count', stat: 'taps', n: 150 },
    requires: 'easter',
    titleKey: 'quest.daily.easterTaps150.title',
  },
  {
    id: 'daily.easterPurchases30',
    goal: { kind: 'count', stat: 'purchases', n: 30 },
    requires: 'easter',
    titleKey: 'quest.daily.easterPurchases30.title',
  },
  {
    id: 'daily.easterLevels60',
    goal: { kind: 'count', stat: 'levelsBought', n: 60 },
    requires: 'easter',
    titleKey: 'quest.daily.easterLevels60.title',
  },
  // «Злови лелеку» (SPEC §3.10, M6-08): only once the first stork is caught (`systemReady`).
  {
    id: 'daily.storks2',
    goal: { kind: 'count', stat: 'storks', n: 2 },
    requires: 'storks',
    titleKey: 'quest.daily.storks2.title',
  },
];

const WEEKLY_POOL: readonly PoolQuestDef<WeeklyQuestId>[] = [
  {
    id: 'weekly.levels300',
    goal: { kind: 'count', stat: 'levelsBought', n: 300 },
    titleKey: 'quest.weekly.levels300.title',
  },
  {
    id: 'weekly.purchases100',
    goal: { kind: 'count', stat: 'purchases', n: 100 },
    titleKey: 'quest.weekly.purchases100.title',
  },
  // SPEC §3.10 «20 тірів», «10 походів», «Пережий 5 бур» (the storms only in a land of the wind).
  {
    id: 'weekly.tiers20',
    goal: { kind: 'count', stat: 'tiersReached', n: 20 },
    titleKey: 'quest.weekly.tiers20.title',
  },
  { id: 'weekly.taps1000', goal: { kind: 'count', stat: 'taps', n: 1000 }, titleKey: 'quest.weekly.taps1000.title' },
  { id: 'weekly.hire25', goal: { kind: 'count', stat: 'hires', n: 25 }, titleKey: 'quest.weekly.hire25.title' },
  {
    id: 'weekly.raids10',
    goal: { kind: 'count', stat: 'raidsDone', n: 10 },
    requires: 'raids',
    titleKey: 'quest.weekly.raids10.title',
  },
  {
    id: 'weekly.culture5',
    goal: { kind: 'count', stat: 'cultureRanks', n: 5 },
    requires: 'culture',
    titleKey: 'quest.weekly.culture5.title',
  },
  {
    id: 'weekly.heroes3',
    goal: { kind: 'count', stat: 'heroLevels', n: 3 },
    requires: 'heroes',
    titleKey: 'quest.weekly.heroes3.title',
  },
  {
    id: 'weekly.storms5',
    goal: { kind: 'count', stat: 'storms', n: 5 },
    requires: 'wind',
    titleKey: 'quest.weekly.storms5.title',
  },
  {
    id: 'weekly.hauls20',
    goal: { kind: 'count', stat: 'netsHauled', n: 20 },
    requires: 'nets',
    titleKey: 'quest.weekly.hauls20.title',
  },
];

/** Dailies (SPEC §3.10, Q17): 2 pysanky each (pysanky only, owner 2026-12-13), 2 pysanky more for all three. Rerolls: `ADS`/`SINKS`. */
export const DAILY = {
  count: 3,
  /** Keys the `hash32` stream of the daily picks; frozen once shipped (a seed's schedule must stay). */
  salt: 0xda17,
  reward: [{ kind: 'pysanky', n: 2 }],
  bonus: [{ kind: 'pysanky', n: 2 }],
  pool: DAILY_POOL,
} as const satisfies {
  count: number;
  salt: number;
  reward: readonly Reward[];
  bonus: readonly Reward[];
  pool: unknown;
};

/** Weeklies (SPEC §3.10, Q17): the chest after all three — 30 pysanky (pysanky only); «▶ ×2» once a week. */
export const WEEKLY = {
  count: 3,
  /** Keys the `hash32` stream of the weekly picks; frozen once shipped. */
  salt: 0x3eec,
  /** The week starts on Monday (`Date#getUTCDay` numbering of the local day; SPEC §3.10). */
  weekStartsOn: 1,
  chest: [{ kind: 'pysanky', n: 30 }],
  pool: WEEKLY_POOL,
} as const satisfies { count: number; salt: number; weekStartsOn: number; chest: readonly Reward[]; pool: unknown };

/** The 7-day calendar (SPEC §3.9, Q11; plan M8-03; re-exported by monetization.ts). */
export const CALENDAR = {
  /** Pysanky of each step of the 7-day cycle; the 7th is the chest. A missed day does not reset the step. */
  pysanky: [4, 4, 6, 6, 10, 10, 25],
  /** The calendar opens on the game's 2nd local day (day 1 = the day of the first launch; no modal — Q11). */
  opensOnGameDay: 2,
} as const satisfies { pysanky: readonly number[]; opensOnGameDay: number };
