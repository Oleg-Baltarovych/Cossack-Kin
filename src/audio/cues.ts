// The SFX cues (M7-10, SPEC §7.3, plan §0.1 П2/П3): pure. A store batch → the sounds it plays (`SFX_OF`), the pool's
// bound on identical voices, the seeded pitch variation, and the builders' knock placed in the view. Nothing here
// touches Web Audio: `sfxVoices.ts` plays what these decide.
import { hashUnit } from '../core/rng.ts';
import type { GameEvent } from '../core/events.ts';
import { SFX, SFX_OF, SFX_VARIED, THUNDER, type SfxId, type SfxRule } from './config.ts';

export interface Cue {
  readonly id: SfxId;
  /** The UI plays it at its own moment (the chest's lid): the batch has a sound of its own, nothing to play now. */
  readonly ui: boolean;
}

const RULES: Readonly<Partial<Record<GameEvent['type'], SfxRule>>> = SFX_OF;

/**
 * The sounds of one store batch: one cue per SFX, in the order of their first event. An absence (`OfflineApplied`) or a
 * replaced state makes the whole batch silent — a return never «explodes» into sounds. A purchase or a refusal sounds
 * only from the player's own batch (`byPlayer`: «Господар» buys in a tick); a purchase of `SFX.maxStep` levels or more
 * is one `buy_max`.
 */
export function cuesOf(events: readonly GameEvent[], byPlayer: boolean): readonly Cue[] {
  if (events.some((e) => e.type === 'OfflineApplied' || e.type === 'StateReplaced')) return [];
  const cues: Cue[] = [];
  for (const e of events) {
    const rule = RULES[e.type];
    if (!rule || (rule.player === true && !byPlayer)) continue;
    const big = (e.type === 'BuildingUpgraded' || e.type === 'SichUpgraded') && e.to - e.from >= SFX.maxStep;
    const id: SfxId = big ? 'buy_max' : rule.id;
    if (!cues.some((c) => c.id === id)) cues.push({ id, ui: rule.ui === true });
  }
  return cues;
}

/** The playback rate of play `n` of `id`: a varied sound moves within ±`SFX.detuneCents` (seeded), a tuned one is 1. */
export function detuneOf(id: SfxId, n: number): number {
  if (!SFX_VARIED.includes(id)) return 1;
  const cents = (hashUnit(SFX.seed, n) * 2 - 1) * SFX.detuneCents;
  return 2 ** (cents / 1200);
}

/**
 * Where a sound at world x (a builders' knock, a bird's cry) sounds in the view (left edge `camX`, width `viewW`, logical px): its pan
 * (± `SFX.knockPan` at the edges) and level — full inside the view, falling to `SFX.knockFar` at one view width out;
 * null further away (not played).
 */
export function knockMix(
  x: number,
  view: { readonly camX: number; readonly viewW: number },
): { readonly pan: number; readonly gain: number } | null {
  const half = view.viewW / 2;
  const off = (x - (view.camX + half)) / half;
  const out = Math.max(0, (Math.abs(off) - 1) / 2);
  if (out > 1) return null;
  return { pan: Math.max(-1, Math.min(1, off)) * SFX.knockPan, gain: 1 - out * (1 - SFX.knockFar) };
}

/** The thunder of a strike `far` (0 near … 1 far) away: when after its flash, how loud and how deep. */
export function thunderMix(far: number): { readonly delayMs: number; readonly gain: number; readonly rate: number } {
  const at = ([near, off]: readonly [number, number]): number => near + (off - near) * far;
  return { delayMs: at(THUNDER.delayMs), gain: at(THUNDER.gain), rate: at(THUNDER.rate) };
}

/** The voices of one SFX in play: when each started and ends, and its handle. */
interface Voice<T> {
  readonly start: number;
  readonly end: number;
  readonly voice: T;
}

export interface Pool<T> {
  /**
   * A new voice of `id` from `start` to `end` (audio s): returns the voices that must give way to it — the oldest of
   * those still sounding, so at most `max` sound at once (SPEC §7.3). They fade out from `start` (`sfxVoices.ts`).
   */
  admit(id: SfxId, start: number, end: number, voice: T): readonly T[];
  /** Voices of `id` sounding at `t` (not ended, not given way). */
  live(id: SfxId, t: number): number;
}

export function createPool<T>(max: number = SFX.maxSame): Pool<T> {
  const playing = new Map<SfxId, Voice<T>[]>();
  const sounding = (id: SfxId, t: number): Voice<T>[] => {
    const left = (playing.get(id) ?? []).filter((v) => v.end > t);
    playing.set(id, left);
    return left;
  };
  return {
    admit: (id, start, end, voice) => {
      const left = sounding(id, start);
      const out = left.splice(0, Math.max(0, left.length - max + 1));
      left.push({ start, end, voice });
      return out.map((v) => v.voice);
    },
    live: (id, t) => sounding(id, t).filter((v) => v.start <= t).length,
  };
}
