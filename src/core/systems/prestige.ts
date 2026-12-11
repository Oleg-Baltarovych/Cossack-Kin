// Resettlement — «Переселення» (SPEC §3.6 «Модель M5»; ADR 018; plan M5-08, Q3, Q4, Q5, Q7, Q9). The regalia formula
// and its inverse, the move itself, the legacy tree and the tribute of the lands of the kin. `resettle` is
// `resettlePreview(state)` verbatim: the new state is built by walking `RESETTLE` row by row (`carry` from the old
// state, `reset` from the new land's fresh start, `credit` paid first and then fresh, `grow` by its `how`), so the
// table, the summary lines and the action cannot drift apart. `Resettled` / `LegacyBought` / `TributeClaimed` come
// only from these actions; the tribute pool is a pure function of time (no `advance` breakpoint).
// A lazy action group (ADR 020): `applyPrestige` is the reducer; nothing in the start chunk imports this module.
import { landOf, nextLand, type LandDef, type VillageId } from '../../content/lands.ts';
import { LEGACY_NODES, legacyPrice, type LegacyNodeId } from '../../content/legacy-tree.ts';
import {
  PRESTIGE,
  RESETTLE,
  type ResettleField,
  type ResettleGrowth,
  type ResettleRow,
} from '../../content/prestige.ts';
import { SICH_BUILDING_IDS } from '../../content/sich.ts';
import { applyWith, type ActionResult, type PrestigeAction } from '../actions.ts';
import { Big } from '../big.ts';
import type { GameEvent, RejectReason } from '../events.ts';
import { levelOf } from '../levels.ts';
import { steadyModifiers } from '../modifiers.ts';
import { creditReport } from '../offline.ts';
import { createInitialState, freshVillage, type GameState } from '../state.ts';
import { gloryRate } from './army.ts';
import { bloomStatus } from './bloom.ts';
import { refitPeriods } from './daily-actions.ts';
import { newQuests } from './quests.ts';

interface Result {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

const MS_PER_SEC = 1000;
const SEC_PER_MIN = 60;
const SEC_PER_HOUR = 3600;
/** `regalia² = MULT² × lifetime / (scale × base)`. */
const MULT_SQ = PRESTIGE.regaliaMult ** 2;

/**
 * Regalia for `lifetime` ducats earned in `land`: `floor(regaliaMult × sqrt(lifetime / (scale × regaliaBase)))`, at most
 * `PRESTIGE.regaliaMax` (also for a lifetime past any float). The root is the exact integer root of the float ratio:
 * n² is an exact float while n < 2²⁶, and the content holds `regaliaMax` below that (content test).
 */
export function regaliaFor(lifetime: Big, land: Pick<LandDef, 'scale'>): number {
  const q = (lifetime.toNumber() * MULT_SQ) / (land.scale * PRESTIGE.regaliaBase);
  if (!(q > 0)) return 0;
  let n = Math.min(Math.floor(Math.sqrt(q)), PRESTIGE.regaliaMax);
  while (n < PRESTIGE.regaliaMax && (n + 1) ** 2 <= q) n++;
  while (n > 0 && n ** 2 > q) n--;
  return n;
}

/** One float step at `x`, at least one ducat (`regaliaAt` walks by it; `Big` may round finer steps away). */
function ducatStep(x: number): number {
  return Math.max(1, 2 ** (Math.floor(Math.log2(x)) - 52));
}

/**
 * The least lifetime that gives `n` regalia in `land` (the inverse formula, rounded up to a whole ducat, then moved by
 * float steps until `regaliaFor` agrees): there `regaliaFor` is `n`. Below it the regalia are `n − 1` one ducat lower
 * while the lifetime is a safe integer (≤ 2⁵³); past that a ducat is under the resolution of `Big`, and the bound holds
 * to it (≈ 1e-15 relative). 1 ≤ n ≤ `regaliaMax` (property test).
 */
export function regaliaAt(n: number, land: Pick<LandDef, 'scale'>): Big {
  let at = Math.ceil((n ** 2 * land.scale * PRESTIGE.regaliaBase) / MULT_SQ);
  while (regaliaFor(Big.from(at), land) < n) at += ducatStep(at);
  while (at > 1 && regaliaFor(Big.from(at - ducatStep(at)), land) >= n) at -= ducatStep(at);
  return Big.from(at);
}

/** The lifetime the regalia are counted from: the land's, with the waiting return report (it is credited first). */
export function regaliaLifetime(state: GameState): Big {
  return state.village.lifetimeDucats.add(state.returnReport?.ducats ?? 0);
}

/** The regalia a move now would give. */
export function regaliaNow(state: GameState): number {
  return regaliaFor(regaliaLifetime(state), landOf(state.village.id));
}

/**
 * The lifetime at which the next regalia comes: `regaliaFor` there is exactly one more than now («наступний клейнод за
 * X дукатів», X = this − `regaliaLifetime`); null at `regaliaMax` (no next one).
 */
export function regaliaNextAt(state: GameState): Big | null {
  const next = regaliaNow(state) + 1;
  return next > PRESTIGE.regaliaMax ? null : regaliaAt(next, landOf(state.village.id));
}

/** Glory the lands of the kin have piled up by `lastSeen` (Q7): capped at `tributeCapSec`, nothing for a clock behind. */
export function tributeGlory(state: GameState): Big {
  return tributeOver(state, gloryRate(state, steadyModifiers(state)), tributeSec(state));
}

/** The pool now and at its cap, the glory rate measured once (the «Край» tab reads both every tick, M5-16 review). */
export function tributePool(state: GameState): { readonly tribute: Big; readonly atCap: Big } {
  const rate = gloryRate(state, steadyModifiers(state));
  return {
    tribute: tributeOver(state, rate, tributeSec(state)),
    atCap: tributeOver(state, rate, PRESTIGE.tributeCapSec),
  };
}

/** Seconds the pool has grown, capped. */
function tributeSec(state: GameState): number {
  return Math.min(Math.max(0, state.time.lastSeen - state.tribute.claimedAt) / MS_PER_SEC, PRESTIGE.tributeCapSec);
}

/** The pool after `sec` of waiting at the glory `rate` (one expression for the claim and the view). */
function tributeOver(state: GameState, rate: Big, sec: number): Big {
  const lands = state.completedVillages.length;
  if (lands === 0) return Big.ZERO;
  const perSec = (lands * PRESTIGE.tributeGloryMinPerHour * SEC_PER_MIN) / SEC_PER_HOUR;
  return rate.mul(sec * perSec);
}

/** The tribute paid in, the pool started again at `lastSeen`. */
function paidTribute(s: GameState): Result {
  const glory = tributeGlory(s);
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, glory: s.currencies.glory.add(glory) },
      tribute: { claimedAt: s.time.lastSeen },
    },
    events: glory.isZero() ? [] : [{ type: 'TributeClaimed', glory }],
  };
}

/** «Забрати» the tribute (refused with no land of the kin, or nothing piled up yet). */
export function claimTribute(s: GameState): Result | RejectReason {
  if (s.completedVillages.length === 0) return 'locked';
  const r = paidTribute(s);
  return r.events.length === 0 ? 'notReady' : r;
}

/** The purse land `to` begins with after a move from `s`: its own start + «Скриня предків» (per unit of its scale). */
export function startPurse(s: GameState, to: LandDef): Big {
  let perScale = 0;
  for (const n of LEGACY_NODES)
    if (n.effect.kind === 'startDucats') perScale += n.effect.perRank * (s.legacyTree[n.id] ?? 0);
  return Big.from(to.start.ducats + perScale * to.scale);
}

/** What a `reset` row begins from: a new game's state, in the new land, its chain counted from the kin's own stats. */
function freshStart(to: LandDef, s: GameState): GameState {
  const at = s.time.lastSeen;
  const fresh = createInitialState({ seed: s.seed, now: at });
  const village = freshVillage(to.id);
  const quests = newQuests({ village, stats: s.stats }, s.seed, at, s.settings.tzOffsetMin);
  return {
    ...fresh,
    currencies: { ...fresh.currencies, ducats: startPurse(s, to) },
    village,
    quests: { ...fresh.quests, chain: quests.chain },
  };
}

// `read`/`write` reach a `RESETTLE` path by name, so they are untyped by nature (Reflect, `as object`): every path is a
// field or `field.part` of `GameState` (the content test checks the rows against a new game's fields), and every value
// written is read from a `GameState` at the same path or built by its `grow` case — the result is a `GameState`.

/** The value at `field` (or `field.part`) of `o`. */
function read(o: object, field: ResettleField): unknown {
  let v: unknown = o;
  for (const k of field.split('.'))
    v = typeof v === 'object' && v !== null ? (Reflect.get(v, k) as unknown) : undefined;
  return v;
}

/** `s` with `field` (or `field.part`) set to `value`: a shallow copy along the path. */
function write(s: GameState, field: ResettleField, value: unknown): GameState {
  const [head = field, part] = field.split('.');
  const next = { ...s };
  const parent: unknown = Reflect.get(s, head);
  Reflect.set(next, head, part === undefined ? value : { ...(parent as object), [part]: value });
  return next;
}

export type ResettlePreview =
  | { readonly ok: false; readonly reason: Extract<RejectReason, 'notBloomed' | 'noNextLand'> }
  | {
      readonly ok: true;
      readonly to: VillageId;
      readonly regalia: number;
      /** The game after the move (the action returns exactly this). */
      readonly state: GameState;
      readonly events: readonly GameEvent[];
    };

/**
 * The move as it would happen now (at `lastSeen`): the credits first (the return report, the tribute), then the
 * regalia of the land's lifetime, then every `RESETTLE` row.
 */
export function resettlePreview(s: GameState): ResettlePreview {
  if (!bloomStatus(s).reached) return { ok: false, reason: 'notBloomed' };
  const from = landOf(s.village.id);
  const to = nextLand(from);
  if (to === null) return { ok: false, reason: 'noNextLand' };
  const report = creditReport(s);
  const tribute = paidTribute(report.state);
  const credited = tribute.state;
  const regalia = regaliaFor(credited.village.lifetimeDucats, from);
  const fresh = freshStart(to, credited);
  const grow = (how: ResettleGrowth, field: ResettleField): unknown => {
    switch (how) {
      case 'credits':
        return read(credited, field);
      case 'regalia':
        return credited.currencies.regalia + regalia;
      case 'appendLand':
        return [
          ...credited.completedVillages,
          {
            id: from.id,
            levels: from.buildingIds.map((id) => levelOf(credited.village, id)),
            sichLevels: SICH_BUILDING_IDS.map((id) => credited.village.sichLevels[id]),
            bloomedAt: credited.time.lastSeen,
          },
        ];
      case 'counters':
        return {
          ...credited.stats,
          resettles: credited.stats.resettles + 1,
          regaliaEarned: credited.stats.regaliaEarned + regalia,
        };
    }
  };
  let state = credited;
  for (const [field, row] of Object.entries(RESETTLE) as [ResettleField, ResettleRow][]) {
    const value =
      row.rule === 'carry' ? read(credited, field) : row.rule === 'grow' ? grow(row.how, field) : read(fresh, field);
    state = write(state, field, value);
  }
  return {
    ok: true,
    to: to.id,
    regalia,
    // The quests carried go on; those the new land cannot offer give way (review M8-05, SPEC §3.10).
    state: refitPeriods(state),
    events: [...report.events, ...tribute.events, { type: 'Resettled', from: from.id, to: to.id, regalia }],
  };
}

/** «Переселитися» (refused before the Bloom, or with no next land in the build). */
export function resettle(s: GameState): Result | RejectReason {
  const p = resettlePreview(s);
  return p.ok ? { state: p.state, events: p.events } : p.reason;
}

/** One rank of legacy node `id` for `legacyPrice` regalia. */
export function buyLegacy(s: GameState, id: LegacyNodeId): Result | RejectReason {
  const node = LEGACY_NODES.find((n) => n.id === id);
  if (!node) return 'locked';
  const rank = s.legacyTree[id] ?? 0;
  if (rank >= node.maxRank) return 'max';
  const price = legacyPrice(node, rank);
  if (s.currencies.regalia < price) return 'regalia';
  const to = rank + 1;
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, regalia: s.currencies.regalia - price },
      legacyTree: { ...s.legacyTree, [id]: to },
      stats: { ...s.stats, legacyRanks: s.stats.legacyRanks + 1 },
    },
    events: [{ type: 'LegacyBought', id, from: rank, to }],
  };
}

/** Applies a prestige action at `now` through the one action skeleton (`applyWith`). */
export function applyPrestige(state: GameState, a: PrestigeAction, now: number): ActionResult {
  return applyWith(state, now, a.type, (s) => {
    switch (a.type) {
      case 'resettle':
        return resettle(s);
      case 'buyLegacy':
        return buyLegacy(s, a.id);
      case 'claimTribute':
        return claimTribute(s);
    }
  });
}
