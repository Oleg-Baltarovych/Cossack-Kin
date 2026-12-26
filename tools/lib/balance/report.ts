// Balance report and corridor check (SPEC §2.3, §12.3; plan M1-14). Pure: simulation results in, checks and text out
// (byte-stable — no clock, no locale formatting).
import { CALENDAR_LAND1, CALENDAR_LAND2, PACING, RECORDS_M6, type CalendarEntry } from '../../../src/content/pacing.ts';
import type { DayLog, SimResult } from './sim.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { AD_PLACEMENTS, ADS } from '../../../src/content/monetization.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { PRODUCTS } from '../../../src/content/products.ts';
import { BASKET_PERIOD_MS, PYSANKY_SOURCES, SINK_ORDER, type Profile } from './monetization-policy.ts';

const DAY_SEC = 86_400;
const DAY_MS = DAY_SEC * 1000;
const SESSIONS_PER_DAY = PACING.sessionsPerDay;
const DIGITS = 2;

interface Range {
  readonly min: number;
  readonly max: number;
}

/** The corridor the check holds the run to: src/content/pacing.ts by default (a test can pass a harder one). */
export interface Corridor {
  readonly firstPurchaseMaxSec: number;
  readonly bloomDays: Range;
  /** Land 2's days (from the move to its Bloom) over land 1's days (SPEC §2.3: each next land +30–50 %). */
  readonly nextLandSlowdown: Range;
  readonly sessionActions: Range;
  readonly offline8hNoticeable: Range;
  readonly s1MaxActions: number;
  readonly firstRaidMaxSec: number;
  readonly raidActionsMax: number;
  readonly raidLootShare: Range;
  readonly adsMaxSpeedup: number;
  readonly payerMaxSpeedup: number;
  readonly pysankyPerDay: Range;
  readonly raidSlotMaxDay: number;
  readonly novelty: {
    readonly week1Sessions: number;
    readonly maxSessionsWithoutNovelty: number;
    readonly maxDaysWithoutNovelty: number;
  };
}

export interface Check {
  readonly seed: number;
  readonly id: string;
  readonly target: string;
  readonly actual: string;
  readonly ok: boolean;
  /** Report-only checks never fail `--check` (SPEC §12.3: days 8–60 of novelty). */
  readonly gate: boolean;
  /** What the gate takes the median of over the seeds (`gateRows`; null: it never came). Without it: a cap every seed holds. */
  readonly median?: { readonly value: number | null; readonly range: Range };
}

/** One row of the gate over all seeds. */
export interface GateRow {
  readonly id: string;
  readonly target: string;
  readonly actual: string;
  readonly ok: boolean;
  /** The seeds out of the window on their own: shown, not failed. */
  readonly outside: readonly number[];
}

const inside = (v: number | null, r: Range): boolean => v !== null && v >= r.min && v <= r.max;

/**
 * The gate (owner 2026-12-27, M6-11): a run is one player's luck, so a row holds when its median over the seeds is in
 * the window and no seed is without a value; a row without a median (a cap) holds on every seed.
 */
export function gateRows(checks: readonly Check[]): GateRow[] {
  const byId = new Map<string, Check[]>();
  for (const c of checks) if (c.gate) byId.set(c.id, [...(byId.get(c.id) ?? []), c]);
  return [...byId].map(([id, cs]) => {
    const outside = cs.filter((c) => !c.ok).map((c) => c.seed);
    const values = cs.flatMap((c) => (typeof c.median?.value === 'number' ? [c.median.value] : []));
    const range = cs[0]?.median?.range;
    const mid = median(values);
    return {
      id,
      target: cs[0]?.target ?? '',
      actual:
        range === undefined
          ? cs.map((c) => c.actual).join(', ')
          : `${fmt(mid)} (${cs.map((c) => c.actual).join(', ')})`,
      ok: range === undefined ? outside.length === 0 : values.length === cs.length && inside(mid, range),
      outside,
    };
  });
}

/** Longest run of zeros in `counts`. */
export function longestZeroRun(counts: readonly number[]): number {
  let best = 0;
  let run = 0;
  for (const c of counts) {
    run = c === 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

const fmt = (n: number | null): string => (n === null ? '—' : String(Number(n.toFixed(DIGITS))));

/** Novelties per session (1..n), of the kinds `include` lets through (all by default). */
export function noveltiesPerSession(
  r: SimResult,
  n: number,
  include: (kind: SimResult['novelties'][number]['kind']) => boolean = () => true,
): number[] {
  const counts = Array.from({ length: n }, () => 0);
  for (const nv of r.novelties)
    if (nv.session >= 1 && nv.session <= n && include(nv.kind))
      counts[nv.session - 1] = (counts[nv.session - 1] ?? 0) + 1;
  return counts;
}

/** Session in which each calendar entry first happened (null = never); an empty ref takes any ref of the kind. */
export function calendarSessions(r: SimResult, calendar: readonly CalendarEntry[]): (number | null)[] {
  return calendar.map((c) => {
    const at = r.novelties.find((n) => n.kind === c.kind && (c.ref === '' || n.ref === c.ref))?.session ?? null;
    // `fromEntry`: counted from the session the last land was entered in (1 = that session).
    const entered = r.lands.at(-1)?.enteredSession ?? 1;
    return at === null || c.fromEntry !== true ? at : at - entered + 1;
  });
}

/** The days of each land: land 1 from the start of the run, a later land from its entry (null: no Bloom yet). */
export function landDays(r: SimResult): readonly (number | null)[] {
  return r.lands.map((l) => (l.bloomSec === null ? null : (l.bloomSec - l.enteredSec) / DAY_SEC));
}

/** Land 2's days over land 1's (null: the run did not move, or a land did not bloom). */
export function nextLandRatio(r: SimResult): number | null {
  const [one, two] = landDays(r);
  return one != null && two != null && one > 0 ? two / one : null;
}

/**
 * Days of the land's life: up to the day of the bloom session (every day without bloom). Biased a little high: the
 * whole bloom day counts, so a bloom in its morning session brings that evening's (post-bloom) raids and income in too.
 */
function liveDays(r: SimResult): SimResult['dayLog'] {
  const last = r.bloomSession === null ? Infinity : Math.ceil(r.bloomSession / SESSIONS_PER_DAY);
  return r.dayLog.filter((d) => d.day <= last);
}

/**
 * Share of each land's ducats, from its entry to its Bloom, that came from raid loot (null: nothing earned). Per land:
 * the move resets the lifetime, so a whole-run sum over days mixed two economies (M6-02).
 */
export function raidLootShares(
  r: SimResult,
): { readonly land: SimResult['lands'][number]['id']; readonly share: number | null }[] {
  return r.lands.map((l) => ({ land: l.id, share: l.earnedDucats > 0 ? l.raidDucats / l.earnedDucats : null }));
}

export function evaluate(
  results: readonly SimResult[],
  pacing: Corridor = PACING,
  calendar: readonly CalendarEntry[] = CALENDAR_LAND1,
  calendar2: readonly CalendarEntry[] = CALENDAR_LAND2,
): Check[] {
  const checks: Check[] = [];
  for (const r of results) {
    // The corridor is the free profile's (SPEC §2.3): another profile's rows are reported, not gated.
    const add = (id: string, target: string, actual: string, ok: boolean, gate = true): void => {
      checks.push({ seed: r.seed, id, target, actual, ok, gate: gate && r.profile === 'free' });
    };
    /** A row the gate takes the median of. */
    const measure = (
      id: string,
      target: string,
      value: number | null,
      range: Range,
      actual = fmt(value),
      gate = true,
    ): void => {
      const ok = inside(value, range);
      checks.push({
        seed: r.seed,
        id,
        target,
        actual,
        ok,
        gate: gate && r.profile === 'free',
        median: { value, range },
      });
    };
    const upToMax = (max: number): Range => ({ min: 0, max });
    measure(
      'firstPurchaseSec',
      `≤ ${String(pacing.firstPurchaseMaxSec)}`,
      r.firstPurchaseSec,
      upToMax(pacing.firstPurchaseMaxSec),
    );
    measure('firstRaidSec', `≤ ${String(pacing.firstRaidMaxSec)}`, r.firstRaidSec, upToMax(pacing.firstRaidMaxSec));
    const bloomDays = r.bloomSec === null ? null : r.bloomSec / DAY_SEC;
    measure(
      'bloomDays',
      `${String(pacing.bloomDays.min)}–${String(pacing.bloomDays.max)}`,
      bloomDays,
      pacing.bloomDays,
    );
    // Session metrics over the land's life: up to the bloom session (or every session without bloom).
    const upTo = r.bloomSession ?? r.sessions.length;
    const live = r.sessions.filter((s) => s.index <= upTo);
    // S1 is onboarding (owner 2026-11-22, SPEC §2.3): the corridor counts from S2; S1 is reported on its own.
    const actions = median(live.filter((s) => s.index > 1).map((s) => s.actions));
    measure(
      'sessionActions (median, S2+)',
      `${String(pacing.sessionActions.min)}–${String(pacing.sessionActions.max)}`,
      actions,
      pacing.sessionActions,
    );
    const atOpen = median(live.filter((s) => s.index > 1).map((s) => s.noticeableAtOpen));
    measure(
      'offline8hNoticeable (median)',
      `${String(pacing.offline8hNoticeable.min)}–${String(pacing.offline8hNoticeable.max)}`,
      atOpen,
      pacing.offline8hNoticeable,
    );
    const s1 = r.sessions[0]?.actions ?? null;
    add('s1Actions', `≤ ${String(pacing.s1MaxActions)}`, fmt(s1), s1 !== null && s1 <= pacing.s1MaxActions, false);
    // Gated (owner 2026-11-24, SPEC §2.3): raid starts + claims of every session from S2, apart from the economy's
    // 5–15 (S1 is onboarding: the scouting may come back inside it). With the 3rd slot bought the gate is 2 × slots
    // (plan M8 Q6): each session against its own slots.
    const later2 = live.filter((s) => s.index > 1);
    const perSlot = pacing.raidActionsMax / RAIDS.slots;
    const acts = (s: (typeof live)[number]): number => s.raids.starts + s.raids.claims;
    const raidActs = Math.max(0, ...later2.filter((s) => s.openSlots <= RAIDS.slots).map(acts));
    const three = later2.filter((s) => s.openSlots > RAIDS.slots);
    // A session in which slot 3 is bought counts against 3 slots (`openSlots` is read at the session's end).
    const raidOk = later2.every((s) => acts(s) <= perSlot * s.openSlots);
    const withSlot3 = perSlot * RAIDS.slotsBought;
    add(
      'raidActions (max, S2+)',
      three.length === 0
        ? `≤ ${String(pacing.raidActionsMax)}`
        : `≤ ${String(pacing.raidActionsMax)} / ${String(withSlot3)} with slot 3`,
      three.length === 0 ? String(raidActs) : `${String(raidActs)} / ${String(Math.max(0, ...three.map(acts)))}`,
      raidOk,
    );
    for (const { land, share } of raidLootShares(r))
      add(
        `raidLootShare ${land} (to bloom)`,
        `${fmt(pacing.raidLootShare.min * 100)}–${fmt(pacing.raidLootShare.max * 100)} %`,
        share === null ? '—' : `${fmt(share * 100)} %`,
        share !== null && share >= pacing.raidLootShare.min && share <= pacing.raidLootShare.max,
        false,
      );
    // Up to bloom only: after bloom the move to the next land is the novelty (M5).
    // Through both lands when the run moved on: the move and the new land fill the sessions after land 1's Bloom (M5-10).
    const moved = r.lands.length > 1;
    const lastBloom = moved ? (r.lands.at(-1)?.bloomSession ?? null) : r.bloomSession;
    const week1Len = Math.min(pacing.novelty.week1Sessions, lastBloom ?? pacing.novelty.week1Sessions);
    const emptyRun = longestZeroRun(noveltiesPerSession(r, week1Len));
    measure(
      'maxSessionsWithoutNovelty (week 1)',
      `≤ ${String(pacing.novelty.maxSessionsWithoutNovelty)}`,
      emptyRun,
      upToMax(pacing.novelty.maxSessionsWithoutNovelty),
    );
    // Report only: the same without chain steps (Q6 made them novelties), so a chain that only papers over a dull
    // session shows here (M2-27).
    const emptyNoChain = longestZeroRun(noveltiesPerSession(r, week1Len, (k) => k !== 'chainStep'));
    add(
      'maxSessionsWithoutNovelty without chainStep (week 1)',
      `≤ ${String(pacing.novelty.maxSessionsWithoutNovelty)}`,
      String(emptyNoChain),
      emptyNoChain <= pacing.novelty.maxSessionsWithoutNovelty,
      false,
    );
    // Days 8+: report only (M1 content runs out after the 75/100 tiers, SPEC §12.3).
    const firstLater = pacing.novelty.week1Sessions + 1;
    // After a move the days of the kin's two lands are gated (up to the last Bloom: nothing follows land 2 in the MVP).
    const laterEnd = moved ? (lastBloom ?? r.sessions.length) : r.sessions.length;
    const later = noveltiesPerSession(r, laterEnd).slice(firstLater - 1);
    const perDay: number[] = [];
    for (let i = 0; i < later.length; i += SESSIONS_PER_DAY)
      perDay.push(later.slice(i, i + SESSIONS_PER_DAY).reduce((a, b) => a + b, 0));
    const emptyDays = longestZeroRun(perDay);
    measure(
      'maxDaysWithoutNovelty (days 8+)',
      `≤ ${String(pacing.novelty.maxDaysWithoutNovelty)}`,
      emptyDays,
      upToMax(pacing.novelty.maxDaysWithoutNovelty),
      String(emptyDays),
      moved,
    );
    if (moved) {
      const ratio = nextLandRatio(r);
      measure(
        'nextLandSlowdown',
        `${String(pacing.nextLandSlowdown.min)}–${String(pacing.nextLandSlowdown.max)}`,
        ratio,
        pacing.nextLandSlowdown,
        ratio === null ? 'no Bloom' : fmt(ratio),
      );
      const two = r.lands.at(-1);
      const live2 = r.sessions.filter(
        (s) => s.index > (two?.enteredSession ?? 0) && s.index <= (two?.bloomSession ?? r.sessions.length),
      );
      const acts2 = median(live2.map((s) => s.actions));
      add(
        'sessionActions land 2 (median, after the entry session)',
        `${String(pacing.sessionActions.min)}–${String(pacing.sessionActions.max)}`,
        fmt(acts2),
        acts2 !== null && acts2 >= pacing.sessionActions.min && acts2 <= pacing.sessionActions.max,
        false,
      );
      const netActs = Math.max(0, ...live2.map((s) => s.nets.sets + s.nets.hauls));
      add('netActions (max per session, land 2)', 'report', String(netActs), true, false);
    }
    calendarSessions(r, calendar).forEach((s, i) => {
      const c = calendar[i];
      if (!c) return;
      measure(
        `calendar ${c.id}`,
        `S${String(c.sessions.min)}–S${String(c.sessions.max)}`,
        s,
        c.sessions,
        s === null ? 'never' : `S${String(s)}`,
      );
    });
    if (r.spends) {
      const perDay = pysankyPerDay(r);
      measure(
        'pysankyPerDay (earned, mean to the last Bloom)',
        `${String(pacing.pysankyPerDay.min)}–${String(pacing.pysankyPerDay.max)}`,
        perDay,
        pacing.pysankyPerDay,
      );
      const slot = r.sinks.find((x) => x.id === 'raidSlot');
      const slotDay = slot === undefined ? null : slot.sec / DAY_SEC;
      measure(
        'raidSlotDay (3rd slot bought)',
        `≤ ${String(pacing.raidSlotMaxDay)}`,
        slotDay,
        upToMax(pacing.raidSlotMaxDay),
        slotDay === null ? 'never' : fmt(slotDay),
      );
    }
    if (moved)
      calendarSessions(r, calendar2).forEach((s, i) => {
        const c = calendar2[i];
        if (!c) return;
        measure(
          `calendar ${c.id}`,
          `${c.fromEntry === true ? 'entry+' : 'S'}${String(c.sessions.min)}–${String(c.sessions.max)}`,
          s,
          c.sessions,
          s === null ? 'never' : `S${String(s)}`,
        );
      });
  }
  return checks;
}

/** The days up to the last land's Bloom (the run's every day without one). */
function daysToLastBloom(r: SimResult): readonly DayLog[] {
  const last = r.lands.at(-1)?.bloomSession ?? r.bloomSession;
  const end = last === null ? Infinity : Math.ceil(last / SESSIONS_PER_DAY);
  return r.dayLog.filter((d) => d.day <= end);
}

/** Pysanky earned on `d` (its sources; the sinks are < 0). */
const earnedOn = (d: DayLog): number => Object.values(d.pysankyBy).reduce((a, n) => a + Math.max(0, n), 0);
/** Pysanky spent on `d` (the sinks, as a positive number). */
const spentOn = (d: DayLog): number => Object.values(d.pysankyBy).reduce((a, n) => a + Math.max(0, -n), 0);

/** Pysanky earned a day, the mean over the days up to the last Bloom (null: no day). */
export function pysankyPerDay(r: SimResult): number | null {
  const days = daysToLastBloom(r);
  return days.length === 0 ? null : days.reduce((a, d) => a + earnedOn(d), 0) / days.length;
}

/** One profile against free, seed by seed: each land's Bloom no sooner than free's days / `max`; no Bloom fails. */
function evaluateSpeedup(free: readonly SimResult[], other: readonly SimResult[], name: string, max: number): Check[] {
  const checks: Check[] = [];
  for (const a of other) {
    const f = free.find((x) => x.seed === a.seed);
    if (!f) continue;
    const fd = landDays(f);
    const ad = landDays(a);
    fd.forEach((days, i) => {
      const o = ad[i] ?? null;
      const speedup = days !== null && o !== null && o > 0 ? days / o : null;
      checks.push({
        seed: a.seed,
        id: `${name}Speedup land ${String(i + 1)} (free days / ${name} days)`,
        target: `≤ ${String(max)}`,
        actual: speedup === null ? 'no Bloom' : `${fmt(speedup)} (${fmt(days)} / ${fmt(o)} d)`,
        ok: speedup !== null && speedup <= max,
        gate: true,
        median: { value: speedup, range: { min: 0, max } },
      });
    });
  }
  return checks;
}

/** The ads profile against free (SPEC §2.3): each land's Bloom no sooner than free's days / `adsMaxSpeedup` — gated. */
export function evaluateAds(
  free: readonly SimResult[],
  ads: readonly SimResult[],
  pacing: Pick<Corridor, 'adsMaxSpeedup'> = PACING,
): Check[] {
  return evaluateSpeedup(free, ads, 'ads', pacing.adsMaxSpeedup);
}

/** The payer profile against free (SPEC §2.3, M8-15): no sooner than free's days / `payerMaxSpeedup` — gated. */
export function evaluatePayer(
  free: readonly SimResult[],
  payer: readonly SimResult[],
  pacing: Pick<Corridor, 'payerMaxSpeedup'> = PACING,
): Check[] {
  return evaluateSpeedup(free, payer, 'payer', pacing.payerMaxSpeedup);
}

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const mean = (xs: readonly number[]): number | null => (xs.length === 0 ? null : sum(xs) / xs.length);

/** «Profile ads» (M8-09): the gate against free, then the corridor rows of the ads run (report only). */
export function renderAds(ads: readonly SimResult[], speedup: readonly Check[], checks: readonly Check[]): string {
  const lines = [
    '',
    '## Profile ads',
    '',
    `Every rewarded placement as far as two sessions a day allow (the gift's 2-h cooldown; «Швидше» needs a raid on the road), the pysanky spent on the sinks like free's (proof \`rewarded\`, no «Без реклами»; from the game's 2nd day, §4.5): the return window ×2 and a raid's ×2 at their claims, then calendar ×2 → weekly ×2 → gift → fair → «Швидше» → reroll, as cooldowns (${String(ADS.cooldownSec.watched)} s) and the day's ${String(ADS.dailyTotal)} let it. Gate: each land's Bloom no sooner than free / ${String(PACING.adsMaxSpeedup)}; the corridor rows below are report only.`,
    '',
    '| seed | metric | target | actual | |',
    '|---|---|---|---|---|',
  ];
  for (const c of [...speedup, ...checks])
    lines.push(
      `| ${String(c.seed)} | ${c.id} | ${c.target} | ${c.actual} | ${c.ok ? '✅' : c.gate ? '❌' : '⚠️ report'} |`,
    );
  lines.push(
    '',
    '| seed | land 1 days | land 2 days | ratio | offline share | ads/day (mean) |',
    '|---|---|---|---|---|---|',
  );
  for (const r of ads) {
    const [d1, d2] = landDays(r);
    lines.push(
      `| ${String(r.seed)} | ${fmt(d1 ?? null)} | ${fmt(d2 ?? null)} | ${fmt(nextLandRatio(r))} | ${fmt(r.offlineShare * 100)} % | ${fmt(mean(daysToLastBloom(r).map((d) => sum(Object.values(d.ads)))))} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/**
 * «Monetization» (M8-09): per profile, the pysanky by source and by sink a day (the mean over seeds), the sinks each
 * seed bought, and the ad placements used against their caps.
 */
export function renderMonetization(byProfile: ReadonlyMap<Profile, readonly SimResult[]>): string {
  const lines = ['', '## Monetization', ''];
  for (const [profile, results] of byProfile) {
    if (results.length === 0) continue;
    const days = Math.max(...results.map((r) => r.dayLog.length));
    const cols = [...PYSANKY_SOURCES, ...SINK_ORDER];
    lines.push(
      `### Profile ${profile} — pysanky by day (mean of ${String(results.length)} seeds; sinks < 0)`,
      '',
      `| day | ${cols.join(' | ')} | earned | held (end) | ads watched |`,
      `|---|${cols.map(() => '---|').join('')}---|---|---|`,
    );
    for (let i = 0; i < days; i += 1) {
      const ds = results.flatMap((r): DayLog[] => {
        const d = r.dayLog[i];
        return d ? [d] : [];
      });
      const m = (f: (d: DayLog) => number): string => fmt(mean(ds.map(f)));
      lines.push(
        `| ${String(i + 1)} | ${cols.map((k) => m((d) => d.pysankyBy[k] ?? 0)).join(' | ')} | ${m(earnedOn)} | ${m((d) => d.pysankyHeld)} | ${m((d) => sum(Object.values(d.ads)))} |`,
      );
    }
    lines.push(
      '',
      '| seed | earned/day (to last Bloom) | 3rd slot (day) | offline ranks | tailwinds | pysanky spent | ads watched |',
      '|---|---|---|---|---|---|---|',
    );
    for (const r of results) {
      const slot = r.sinks.find((x) => x.id === 'raidSlot');
      lines.push(
        `| ${String(r.seed)} | ${fmt(pysankyPerDay(r))} | ${slot ? fmt(slot.sec / DAY_SEC) : 'never'} | ${
          r.sinks
            .filter((x) => x.id === 'offlineHour')
            .map((x) => `${fmt(x.sec / DAY_SEC)} d`)
            .join(', ') || '—'
        } | ${String(r.sinks.filter((x) => x.id === 'tailwind').length)} | ${String(r.final.stats.pysankySpent)} | ${String(r.final.stats.adsRewarded)} |`,
      );
    }
    if (results.some((r) => r.final.stats.adsRewarded > 0)) {
      lines.push('', '| placement | cap | used/day (mean, to last Bloom) | total by seed |', '|---|---|---|---|');
      for (const p of AD_PLACEMENTS) {
        const cap = ADS.placements[p].cap;
        const perDay = mean(results.flatMap((r) => daysToLastBloom(r).map((d) => d.ads[p] ?? 0)));
        const totals = results.map((r) => String(sum(r.dayLog.map((d) => d.ads[p] ?? 0)))).join(' / ');
        lines.push(`| ${p} | ${String(cap.n)}/${cap.per} | ${fmt(perDay)} | ${totals} |`);
      }
      lines.push(
        `| all | ${String(ADS.dailyTotal)}/day | ${fmt(mean(results.flatMap((r) => daysToLastBloom(r).map((d) => sum(Object.values(d.ads))))))} | |`,
      );
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

/** «Profile payer» (M8-15): the gate against free, the corridor rows (report only) and the land table. */
export function renderPayer(payer: readonly SimResult[], speedup: readonly Check[], checks: readonly Check[]): string {
  const starterPysanky = PRODUCTS.starter.grants.reduce((n, g) => n + (g.kind === 'pysanky' ? g.n : 0), 0);
  const lines = [
    '',
    '## Profile payer',
    '',
    `The ads profile's ads and sinks, plus the starter set (once, from the game's 2nd day; ${String(starterPysanky)} pysanky), basket M every ${String(BASKET_PERIOD_MS / DAY_MS)} days and every pysanka into the sinks by Q6's order. No «Казна» (Q3). Gate: each land's Bloom no sooner than free / ${String(PACING.payerMaxSpeedup)}; the corridor rows below are report only. «Увесь v1 ≥ ~2 міс.»: **n/a** — only 2 lands exist (SPEC §14, M10+).`,
    '',
    '| seed | metric | target | actual | |',
    '|---|---|---|---|---|',
  ];
  for (const c of [...speedup, ...checks])
    lines.push(
      `| ${String(c.seed)} | ${c.id} | ${c.target} | ${c.actual} | ${c.ok ? '✅' : c.gate ? '❌' : '⚠️ report'} |`,
    );
  lines.push('', '| seed | land 1 days | land 2 days | ratio | offline share |', '|---|---|---|---|---|');
  for (const r of payer) {
    const [d1, d2] = landDays(r);
    lines.push(
      `| ${String(r.seed)} | ${fmt(d1 ?? null)} | ${fmt(d2 ?? null)} | ${fmt(nextLandRatio(r))} | ${fmt(r.offlineShare * 100)} % |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/**
 * «Pysanky» (M8-15): per profile and per land, the premium currency's sources and sinks a day (mean over seeds of the
 * land's total over its days; a move day counts to the land entered), then what is held when the land is left.
 */
export function renderPysanky(byProfile: ReadonlyMap<Profile, readonly SimResult[]>): string {
  const lines = ['', '## Pysanky — sources and sinks', ''];
  const keys = [...PYSANKY_SOURCES, ...SINK_ORDER];
  for (const [profile, results] of byProfile) {
    if (results.length === 0) continue;
    lines.push(
      `### Profile ${profile} — per day of each land (mean of ${String(results.length)} seeds; sinks < 0)`,
      '',
      `| land | days | ${keys.join(' | ')} | earned | spent | held (end) |`,
      `|---|---|${keys.map(() => '---|').join('')}---|---|---|`,
    );
    const lands = [...new Set(results.flatMap((r) => r.lands.map((l) => l.id)))];
    for (const land of lands) {
      const per = results.map((r) => {
        const bloom = r.lands.find((l) => l.id === land)?.bloomSession;
        const last = bloom === null || bloom === undefined ? Infinity : Math.ceil(bloom / SESSIONS_PER_DAY);
        return r.dayLog.filter((d) => d.land === land && d.day <= last);
      });
      const days = mean(per.map((ds) => ds.length)) ?? 0;
      const perDay = (f: (ds: readonly DayLog[]) => number): string =>
        fmt(mean(per.map((ds) => (ds.length === 0 ? 0 : f(ds) / ds.length))));
      const of =
        (f: (d: DayLog) => number) =>
        (ds: readonly DayLog[]): number =>
          sum(ds.map(f));
      const cells = [...keys.map((k) => of((d) => d.pysankyBy[k] ?? 0)), of(earnedOn), of((d) => -spentOn(d))];
      lines.push(
        `| ${land} | ${fmt(days)} | ${cells.map((c) => perDay(c)).join(' | ')} | ${fmt(mean(per.map((ds) => ds.at(-1)?.pysankyHeld ?? 0)))} |`,
      );
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

const META_SOURCES = ['stork', 'news', 'achievements'] as const;

/**
 * «Meta (M6)» (M6-11, report only): per profile and seed up to the last Bloom — the pysanky of the meta's sources a day
 * and the share the holiday and «Колядки» added to the pysanky of play, the storks caught a day, what the weather, the
 * deal and the visitor buff added to passive income (over the whole run), and the M6 records of SPEC §2.4.
 */
export function renderMeta(byProfile: ReadonlyMap<Profile, readonly SimResult[]>): string {
  const lines = [
    '',
    '## Meta (M6)',
    '',
    'Pysanky a day to the last Bloom; «season» = the share of all pysanky earned that the holiday and «Колядки» added. Income shares: passive ducats (glory) of the whole run, rewards and loot apart.',
    '',
    '| profile | seed | stork/day | news/day | achievements/day | season share | storks/day | weather | deal | visitor buff | fair | glory: buff | glory: holiday |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const pct = (part: number, of: number): string => (of > 0 ? `${fmt((part / of) * 100)} %` : '—');
  for (const [profile, results] of byProfile)
    for (const r of results) {
      const days = daysToLastBloom(r);
      const perDay = META_SOURCES.map((k) => fmt(mean(days.map((d) => d.pysankyBy[k] ?? 0))));
      const i = r.income;
      lines.push(
        `| ${profile} | ${String(r.seed)} | ${perDay.join(' | ')} | ${pct(sum(days.map((d) => d.seasonPysanky)), sum(days.map(earnedOn)))} | ${fmt(mean(days.map((d) => d.storks)))} | ${pct(i.weather, i.ducats)} | ${pct(i.deal, i.ducats)} | ${pct(i.buff, i.ducats)} | ${pct(i.fair, i.ducats)} | ${pct(i.gloryBuff, i.glory)} | ${pct(i.holiday, i.glory)} |`,
      );
    }
  lines.push(
    '',
    'M6 records of SPEC §2.4 (session first met; not gated, not counted as novelties):',
    '',
    `| profile | seed | ${RECORDS_M6.map((e) => (e.sessions ? `${e.id} S${String(e.sessions.min)}–${String(e.sessions.max)}` : e.id)).join(' | ')} |`,
    `|---|---|${RECORDS_M6.map(() => '---|').join('')}`,
  );
  for (const [profile, results] of byProfile)
    for (const r of results) {
      const cells = RECORDS_M6.map((e) => {
        const at = r.metaFirsts[e.id];
        if (at === undefined) return 'never';
        const out = e.sessions !== null && (at < e.sessions.min || at > e.sessions.max);
        return `S${String(at)}${out ? ' ⚠️' : ''}`;
      });
      lines.push(`| ${profile} | ${String(r.seed)} | ${cells.join(' | ')} |`);
    }
  return `${lines.join('\n')}\n`;
}

/**
 * The markdown report (SPEC §12.3). `waited` — the same seeds played with the move a day late («якби чекав день»), by seed.
 */
export function renderReport(
  results: readonly SimResult[],
  checks: readonly Check[],
  calendar: readonly CalendarEntry[] = CALENDAR_LAND1,
  waited: ReadonlyMap<number, SimResult> = new Map(),
  calendar2: readonly CalendarEntry[] = CALENDAR_LAND2,
): string {
  const lines: string[] = [
    results.some((r) => r.lands.length > 1)
      ? '# Balance — lands 1–2 (Хортиця, Великий Луг)'
      : '# Balance — land 1 (Хортиця)',
    '',
    `Bot: greedy MAX (plan Q10), ${String(PACING.sessionsPerDay)} sessions/day × ${String(PACING.sessionSec / 60)} min, tap every ${String(PACING.tapEverySec)} s, claims every finished quest (not an action), buys the culture rank / hero level of the best payback in glory minutes within a day (asked ones at once; M4-09), claims returned raids and sends the best expected loot into each free slot (raid actions, counted apart from the economy actions; M3-08), profile free: claims the calendar and the daily/weekly sets as a session opens and closes, and spends its pysanky on the sinks by plan M8 Q6 (3rd raid slot → offline hours → «Попутний вітер»; M8-09).`,
    '',
  ];
  const rows = gateRows(checks);
  const failed = rows.filter((c) => !c.ok).length;
  lines.push(
    `**Corridor (the median of ${String(results.length)} seeds, M6-11): ${failed === 0 ? '✅ all gated rows pass' : `❌ ${String(failed)} gated row(s) out of the corridor`}**`,
    '',
    '| gate | target | median (by seed) | seeds outside | |',
    '|---|---|---|---|---|',
    ...rows.map(
      (c) =>
        `| ${c.id} | ${c.target} | ${c.actual} | ${c.outside.length === 0 ? '—' : c.outside.join(', ')} | ${c.ok ? '✅' : '❌'} |`,
    ),
    '',
  );
  if (results.some((r) => r.lands.length > 1)) lines.push(...renderLands(results, waited));
  lines.push('| seed | metric | target | actual | |', '|---|---|---|---|---|');
  for (const c of checks)
    lines.push(
      `| ${String(c.seed)} | ${c.id} | ${c.target} | ${c.actual} | ${c.ok ? '✅' : c.gate ? '⚠️ this seed' : '⚠️ report'} |`,
    );
  for (const r of results) {
    lines.push('', `## Seed ${String(r.seed)}`, '');
    lines.push(
      `Bloom: ${r.bloomSec === null ? 'not reached' : `day ${fmt(r.bloomSec / DAY_SEC)} (session ${String(r.bloomSession)})`} · first purchase ${fmt(r.firstPurchaseSec)} s · offline share of income ${fmt(r.offlineShare * 100)} %`,
      '',
    );
    lines.push(
      '### Novelty timeline, week 1',
      '',
      '| session | actions | raid actions | noticeable | at open | claims (chain/chore) | novelties |',
      '|---|---|---|---|---|---|---|',
    );
    for (const s of r.sessions.slice(0, PACING.novelty.week1Sessions)) {
      const list = r.novelties.filter((n) => n.session === s.index).map((n) => (n.ref ? `${n.kind}:${n.ref}` : n.kind));
      lines.push(
        `| S${String(s.index)} | ${String(s.actions)} | ${String(s.raids.starts + s.raids.claims)} | ${String(s.noticeable)} | ${String(s.noticeableAtOpen)} | ${String(s.claims.chain)}/${String(s.claims.chore)} | ${list.join(', ') || '—'} |`,
      );
    }
    lines.push('', '### Calendar (SPEC §2.4)', '', '| entry | window | seen |', '|---|---|---|');
    calendarSessions(r, calendar).forEach((s, i) => {
      const c = calendar[i];
      if (c)
        lines.push(
          `| ${c.id} | S${String(c.sessions.min)}–S${String(c.sessions.max)} | ${s === null ? 'never' : `S${String(s)}`} |`,
        );
    });
    if (r.lands.length > 1) {
      lines.push('', '### Calendar, land 2', '', '| entry | window | seen |', '|---|---|---|');
      calendarSessions(r, calendar2).forEach((s, i) => {
        const c = calendar2[i];
        if (c)
          lines.push(
            `| ${c.id} | ${c.fromEntry === true ? 'entry+' : 'S'}${String(c.sessions.min)}–${String(c.sessions.max)} | ${s === null ? 'never' : `S${String(s)}`} |`,
          );
      });
    }
    lines.push('', '### Raids', '');
    const relics = r.raidClaims.filter((c) => c.relic !== null);
    lines.push(
      `Relics: ${relics.map((c) => `${String(c.relic)} S${String(c.session)} (day ${fmt(c.t / DAY_SEC)}, ${c.tier})`).join(', ') || 'none'} · «Ще раз» ${String(r.sessions.reduce((a, s) => a + s.raids.again, 0))} · «Забрати все» ${String(r.sessions.reduce((a, s) => a + s.raids.claimAll, 0))}`,
      '',
      '| day | raids | won % | loot share of ducats | pysanky | lootMult | incomeMult | lootMult × incomeMult |',
      '|---|---|---|---|---|---|---|---|',
    );
    for (const d of r.dayLog)
      lines.push(
        `| ${String(d.day)} | ${String(d.raidsClaimed)} | ${d.raidsClaimed > 0 ? fmt((d.raidsWon / d.raidsClaimed) * 100) : '—'} | ${d.earnedDucats > 0 ? `${fmt((d.raidDucats / d.earnedDucats) * 100)} %` : '—'} | ${String(d.pysanky)} | ${fmt(d.lootMult)} | ${fmt(d.incomeMult)} | ${fmt(d.lootMult * d.incomeMult)} |`,
      );
    const spent = liveDays(r).reduce(
      (a, d) => ({
        culture: a.culture + d.glorySpent.culture,
        heroes: a.heroes + d.glorySpent.heroes,
        sich: a.sich + d.glorySpent.sich,
      }),
      { culture: 0, heroes: 0, sich: 0 },
    );
    const total = spent.culture + spent.heroes + spent.sich;
    const pct = (n: number): string => (total > 0 ? `${fmt((n / total) * 100)} %` : '—');
    lines.push(
      '',
      '### Glory spent (to bloom)',
      '',
      `Culture ${pct(spent.culture)} · heroes ${pct(spent.heroes)} · Sich ${pct(spent.sich)} (of ${fmt(total)} glory)`,
      '',
      '| day | culture | heroes | Sich |',
      '|---|---|---|---|',
    );
    for (const d of r.dayLog)
      lines.push(
        `| ${String(d.day)} | ${fmt(d.glorySpent.culture)} | ${fmt(d.glorySpent.heroes)} | ${fmt(d.glorySpent.sich)} |`,
      );
    const fields = Object.keys(r.dayLog[0]?.modifiers ?? {}) as (keyof DayLog['modifiers'])[];
    lines.push(
      '',
      '### Modifiers by day (steady, end of day)',
      '',
      `| day | ${fields.join(' | ')} |`,
      `|---|${fields.map(() => '---|').join('')}`,
    );
    for (const d of r.dayLog)
      lines.push(`| ${String(d.day)} | ${fields.map((f) => fmt(d.modifiers[f])).join(' | ')} |`);
    lines.push('', '### Milestones (day reached)', '', '| milestone | day |', '|---|---|');
    for (const [k, v] of Object.entries(r.milestones).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])))
      lines.push(`| ${k} | ${fmt(v / DAY_SEC)} |`);
  }
  return `${lines.join('\n')}\n`;
}

const nodeName = (id: string): string => LEGACY_NODES.find((n) => n.id === id)?.id ?? id;

/** «Lands» (M5-10): the days of each land, the regalia, the tree, the nets and «якби чекав день», per seed. */
function renderLands(results: readonly SimResult[], waited: ReadonlyMap<number, SimResult>): string[] {
  const lines = [
    '## Lands',
    '',
    'Land 2 days run from the move to its Bloom; ratio = land 2 days / land 1 days (target ' +
      `${String(PACING.nextLandSlowdown.min)}–${String(PACING.nextLandSlowdown.max)}). «Waited»: the move a day (2 sessions) after the Bloom — the regalia of a longer land 1 against the day lost.`,
    '',
    '| seed | land 1 days | move at | regalia | tree (ranks bought) | land 2 days | ratio | land 2 actions (median) | net acts/session (max) | steward buys | waited: regalia | waited: land 2 days | waited: total days to Bloom 2 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    if (r.lands.length < 2) continue;
    const [d1, d2] = landDays(r);
    const move = r.resettles[0];
    const two = r.lands[1];
    const live2 = r.sessions.filter(
      (s) => s.index > (two?.enteredSession ?? 0) && s.index <= (two?.bloomSession ?? r.sessions.length),
    );
    const tree = r.legacy.map((l) => `${nodeName(l.id)}${String(l.to)}`).join(' ') || '—';
    const w = waited.get(r.seed);
    const wl = w ? landDays(w) : [];
    const wMove = w?.resettles[0];
    const wTotal = w?.lands[1]?.bloomSec != null ? w.lands[1].bloomSec / DAY_SEC : null;
    lines.push(
      `| ${String(r.seed)} | ${fmt(d1 ?? null)} | S${String(move?.session ?? '—')} | ${String(move?.regalia ?? '—')} | ${tree} | ${fmt(d2 ?? null)} | ${fmt(nextLandRatio(r))} | ${fmt(median(live2.map((s) => s.actions)))} | ${String(Math.max(0, ...live2.map((s) => s.nets.sets + s.nets.hauls)))} | ${String(live2.reduce((a, s) => a + s.auto, 0))} | ${w ? String(wMove?.regalia ?? '—') : '—'} | ${w ? fmt(wl[1] ?? null) : '—'} | ${w ? fmt(wTotal) : '—'} |`,
    );
  }
  lines.push('');
  return lines;
}

/** One CSV row per seed × session (for spreadsheets). */
export function renderCsv(results: readonly SimResult[]): string {
  const rows = [
    'seed,session,startSec,actions,noticeable,noticeableAtOpen,chainClaims,choreClaims,choreRewards,raidStarts,raidClaims,novelties',
  ];
  for (const r of results) {
    const counts = noveltiesPerSession(r, r.sessions.length);
    for (const s of r.sessions)
      rows.push(
        [
          r.seed,
          s.index,
          s.start,
          s.actions,
          s.noticeable,
          s.noticeableAtOpen,
          s.claims.chain,
          s.claims.chore,
          s.choreRewards,
          s.raids.starts,
          s.raids.claims,
          counts[s.index - 1] ?? 0,
        ].join(','),
      );
  }
  return `${rows.join('\n')}\n`;
}
