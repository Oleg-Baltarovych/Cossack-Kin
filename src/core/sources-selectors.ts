// «… — джерела» (SPEC §3.5, §9.6; plan M4-07 П3, M4-14, M6-15): where a modifier comes from and what each source does to
// the number the HUD shows. Lazy, with its windows (it left culture-selectors.ts, a start module, in M6-15). The
// breakdown reads `modifierSources`, the list the engine folds: its value is the field by construction.
import type { HolidayId } from '../content/holidays.ts';
import { landOf, type BuildingId } from '../content/lands.ts';
import { DEAL, WEATHER, type WeatherEffects, type WeatherId } from '../content/meta-time.ts';
import type { VisitorId } from '../content/visitors.ts';
import type { Big } from './big.ts';
import { shown, type ShareUnit } from './culture-selectors.ts';
import { visitorBuffView } from './guest-selectors.ts';
import {
  buildingMultOf,
  collectModifiers,
  dealBuildingAt,
  dealMultAt,
  fairMultAt,
  farmIncomeRate,
  foldSources,
  holidayMultAt,
  modifierSources,
  reducingField,
  visitorMultAt,
  weatherMultAt,
  type ModSource,
  type ModSourceRef,
  type Modifiers,
  type ScalarField,
} from './modifiers.ts';
import { effectPercent } from './percent.ts';
import type { GameState } from './state.ts';
import { armyPower, gloryRate } from './systems/army.ts';
import { dayChanges, holidayAt, weatherAt, weatherChanges } from './systems/meta-time.ts';
import { dayAt, dayStart } from './systems/quests.ts';
import { seasonAt } from './systems/season.ts';
import { isWindLand, windLookAt } from './systems/village-mechanics/wind.ts';

const MS_PER_HOUR = 3_600_000;

const FIELD_UNIT: Readonly<Record<ScalarField, ShareUnit>> = {
  incomeMult: 'percent',
  costMult: 'percent',
  cultureCostMult: 'percent',
  gloryMult: 'percent',
  powerMult: 'percent',
  offlineMult: 'percent',
  offlineCapSec: 'seconds',
  gloryCapSec: 'seconds',
  lootMult: 'percent',
  relicChanceMult: 'percent',
  raidTimeMult: 'percent',
  pysankyMult: 'percent',
  fairMult: 'percent',
};

/** A scalar field, or one farm building's multiplier. */
export type BreakdownField = ScalarField | { readonly building: BuildingId };

export interface BreakdownSource {
  readonly source: ModSourceRef;
  /** Raw, as folded (positive; a reducing field subtracts it). */
  readonly share: number;
  /** As the player reads it (percent or seconds). */
  readonly shown: number;
}

/** «Звідки цей множник» (П3, Q15): the field = base ± Σ shares (in list order), × the wind on its building. */
export interface ModifierBreakdown {
  readonly unit: ShareUnit;
  readonly reducing: boolean;
  readonly base: number;
  /** The wind of the moment on the wind's building; 1 elsewhere. */
  readonly wind: number;
  /** The fair day's multiplier on `incomeMult` while it runs (M8-06: on top of the fold, like the wind); 1 elsewhere. */
  readonly fair: number;
  /** The weather's multiplier on a building (M6-07: on top of the fold, like the fair); 1 on a scalar field. */
  readonly weather: number;
  /** The deal of the day on its building (M6-07); 1 elsewhere. */
  readonly deal: number;
  /** The holiday's multiplier on `gloryMult` (Kupala, Pokrova; M6-07); 1 elsewhere. */
  readonly holiday: number;
  /** The visitor buff on its field (income, glory, culture prices; M6-08), within `TEMPORARY_MAX`; 1 elsewhere. */
  readonly visitor: number;
  /** The field the economy uses at `lastSeen` (= `collectModifiers`). */
  readonly value: number;
  /**
   * The rows the player reads: every source of the field whose shown value is not 0. Content shares are multiples of
   * `PERCENT_STEP` (content test), so the rows add up to `shownTotal` exactly.
   */
  readonly sources: readonly BreakdownSource[];
  /** Σ shares as shown (the bonus or reduction the sources make together). */
  readonly shownTotal: number;
  /** The offline limit's 24-h ceiling when base + Σ shares pass it (SPEC §3.8: «Разом» is then the ceiling); else null. */
  readonly cut: number | null;
}

export function modifierBreakdown(state: GameState, field: BreakdownField): ModifierBreakdown {
  const at = state.time.lastSeen;
  const mods = collectModifiers(state, at);
  const land = landOf(state.village.id);
  const bare = foldSources([], land, 1);
  const mine = (s: ModSource): boolean =>
    typeof field === 'string' ? s.field === field : s.field === 'buildingMult' && s.building === field.building;
  const list = modifierSources(state).filter(mine);
  const unit = typeof field === 'string' ? FIELD_UNIT[field] : 'percent';
  let total = 0;
  for (const s of list) total += s.share;
  const common = {
    unit,
    sources: list
      .map((s) => ({ source: s.source, share: s.share, shown: shown(unit, s.share) }))
      .filter((s) => s.shown !== 0),
    shownTotal: shown(unit, total),
    cut: null,
  };
  if (typeof field === 'string') {
    const fair = field === 'incomeMult' ? fairMultAt(state, at) : 1;
    const holiday = field === 'gloryMult' ? holidayMultAt(state, at, 'gloryMult') : 1;
    const base = bare[field];
    const cut = field === 'offlineCapSec' && base + total > mods[field] ? mods[field] : null;
    const reducing = reducingField(field);
    const visitor = visitorMultAt(state, at, field);
    return { ...common, cut, reducing, base, wind: 1, fair, weather: 1, deal: 1, holiday, visitor, value: mods[field] };
  }
  const wind =
    isWindLand(land) && field.building === land.mechanic.building ? windLookAt(state.seed, at, land).windmillMult : 1;
  return {
    ...common,
    reducing: false,
    base: buildingMultOf(bare, field.building),
    wind,
    fair: 1,
    weather: weatherMultAt(state, at, field.building),
    deal: dealMultAt(state, at, field.building),
    holiday: 1,
    visitor: 1,
    value: buildingMultOf(mods, field.building),
  };
}

/** A field whose sources window shows the number it moves (income/s, glory/s, power). */
export type AmountField = 'incomeMult' | 'gloryMult' | 'powerMult';

/** A bonus of the day that runs now, over the sources (SPEC §2.6, §3.9, §4.3; ADR 026) — one row of the window. */
export type TemporaryRow = TemporaryKind & {
  /** What it gives, %: of the buildings it lifts (weather, the deal) or of the whole number. */
  readonly percent: number;
  /** What it adds to the number now, over the rows before it. */
  readonly gain: Big;
  /** A visitor's buff that adds nothing: the day already gives the most (`TEMPORARY_MAX`). */
  readonly idle: boolean;
  readonly until: number;
};
type TemporaryKind =
  /** `to`: what it lifts; `snow` — the winter look of rain. */
  | {
      readonly kind: 'weather';
      readonly id: WeatherId;
      readonly snow: boolean;
      readonly to: BuildingId | 'foodBuildings';
    }
  | { readonly kind: 'deal'; readonly building: BuildingId }
  | { readonly kind: 'fair' }
  | { readonly kind: 'holiday'; readonly id: HolidayId }
  | { readonly kind: 'visitor'; readonly id: VisitorId };

/**
 * The number the sources move: without them and the day's bonuses, the rows of those bonuses, and as it is now (the
 * HUD's). `without` × (1 + Σ shares) + Σ `temporary` gains = `now` (test).
 */
export type SourcesAmount =
  | {
      readonly unit: 'ducatsPerSec' | 'gloryPerSec';
      readonly without: Big;
      readonly temporary: readonly TemporaryRow[];
      readonly now: Big;
    }
  | { readonly unit: 'power'; readonly without: number; readonly now: number };

/**
 * «Без цих бонусів 28,2 млн/с … Тепер 43,2 млн/с» (M4-14 review): the HUD's own functions on its own fold, once as it
 * is and once with `field` at 1 and no bonus of the day (M6-15: those have rows of their own).
 */
export function sourcesAmount(state: GameState, field: AmountField): SourcesAmount {
  const at = state.time.lastSeen;
  const mods = collectModifiers(state, at);
  if (field === 'powerMult')
    return { unit: 'power', without: armyPower(state, { ...mods, powerMult: 1 }), now: armyPower(state, mods) };
  const rate = field === 'incomeMult' ? farmIncomeRate : gloryRate;
  const land = landOf(state.village.id);
  // The sources and the wind of the moment: the steady rate each bonus of the day is laid over, in turn.
  const steady = foldSources(
    modifierSources(state),
    land,
    isWindLand(land) ? windLookAt(state.seed, at, land).windmillMult : 1,
  );
  return {
    unit: field === 'incomeMult' ? 'ducatsPerSec' : 'gloryPerSec',
    without: rate(state, { ...steady, [field]: 1 }),
    temporary: (field === 'incomeMult' ? incomeDays : gloryDays)(state, at, steady),
    now: rate(state, mods),
  };
}

/** `mods` with every building × `mult` of it. */
function lifted(state: GameState, mods: Modifiers, mult: (id: BuildingId) => number): Modifiers {
  const buildingMult: Partial<Record<BuildingId, number>> = {};
  for (const id of landOf(state.village.id).buildingIds) buildingMult[id] = buildingMultOf(mods, id) * mult(id);
  return { ...mods, buildingMult };
}

function incomeDays(state: GameState, at: number, steady: Modifiers): readonly TemporaryRow[] {
  const tz = state.settings.tzOffsetMin;
  const rows: TemporaryRow[] = [];
  let mods = steady;
  /** Lays the next bonus over the ones before it and gives what it added. */
  const over = (next: Modifiers): Big => {
    const gain = farmIncomeRate(state, next).sub(farmIncomeRate(state, mods));
    mods = next;
    return gain;
  };
  const id = weatherAt(state.seed, at);
  const effects: WeatherEffects = WEATHER.effects[state.village.id];
  const e = effects[id];
  if (e) {
    const gain = over(lifted(state, mods, (b) => weatherMultAt(state, at, b)));
    // A weather that lifts only what does not stand yet is no bonus.
    if (gain.gt(0))
      rows.push({
        kind: 'weather',
        id,
        snow: id === 'rain' && seasonAt(at, tz) === 'winter',
        to: e.to === 'building' ? e.building : e.to,
        percent: effectPercent(e.mult - 1),
        gain,
        idle: false,
        until: nextChange(at, (to) => weatherChanges(state.seed, at, to)),
      });
  }
  const building = dealBuildingAt(state, at);
  if (building !== null) {
    const gain = over(lifted(state, mods, (b) => dealMultAt(state, at, b)));
    if (gain.gt(0))
      rows.push({
        kind: 'deal',
        building,
        percent: effectPercent(DEAL.mult - 1),
        gain,
        idle: false,
        until: dayStart(dayAt(at, tz) + 1, tz),
      });
  }
  const fair = fairMultAt(state, at, steady);
  if (fair !== 1)
    rows.push({
      kind: 'fair',
      percent: effectPercent(fair - 1),
      gain: over({ ...mods, incomeMult: mods.incomeMult * fair }),
      idle: false,
      until: state.boosts.fairUntil,
    });
  const buff = visitorBuffView(state);
  if (buff?.id === 'hanchar')
    rows.push({
      kind: 'visitor',
      ...buff,
      gain: over({ ...mods, incomeMult: mods.incomeMult * visitorMultAt(state, at, 'incomeMult') }),
    });
  return rows;
}

function gloryDays(state: GameState, at: number, steady: Modifiers): readonly TemporaryRow[] {
  const tz = state.settings.tzOffsetMin;
  const rows: TemporaryRow[] = [];
  const holiday = holidayMultAt(state, at, 'gloryMult');
  const base = gloryRate(state, steady);
  const id = holidayAt(at, tz);
  if (id !== null && holiday !== 1)
    rows.push({
      kind: 'holiday',
      id,
      percent: effectPercent(holiday - 1),
      gain: base.mul(holiday - 1),
      idle: false,
      until: nextChange(at, (to) => dayChanges(at, to, tz).filter((t) => holidayAt(t, tz) !== id)),
    });
  const buff = visitorBuffView(state);
  if (buff?.id === 'kobzar')
    rows.push({
      kind: 'visitor',
      ...buff,
      gain: base.mul(holiday * (visitorMultAt(state, at, 'gloryMult') - 1)),
    });
  return rows;
}

/** The first time `changes` finds after `from`: its span doubles from one hour (the content's spans all end). */
export function nextChange(from: number, changes: (to: number) => readonly number[]): number {
  for (let span = MS_PER_HOUR; ; span *= 2) {
    const [first] = changes(from + span);
    if (first !== undefined) return first;
  }
}
