// The story beat queue (plan M2-25, SPEC §2.5). The core fires a beat and credits its reward at once
// (`StoryBeatReached`); the modal is cosmetic and comes later: beats reached while away — or several at one check —
// wait here in the order the core fired them and are shown one at a time, only while no other window is open (the
// return window and the save notice go first). Pure: a reducer over events and the modal's close, like ui/sheet.ts.
// Not saved: a beat whose modal was never seen (the page closed first) is still seen and paid in the game.
// Where a window leads — a hero one of its windows brought («До героя»), a land's Bloom («До Краю», M5-15) — is kept
// until the queue empties: the button stands on the queue's last window (M4-16 review — a hero beat with another beat
// behind it must not lose the lead).
import type { HeroId } from '../content/heroes.ts';
import type { StoryBeatId } from '../content/story.ts';
import { storyBeatView } from '../core/selectors.ts';
import type { Granted } from '../core/systems/reward.ts';

export interface QueuedBeat {
  /** Unique per arrival: a new key is a new modal (its focus and its animation start again). */
  readonly key: number;
  readonly id: StoryBeatId;
  readonly granted: Granted | null;
}

export interface StoryQueue {
  readonly waiting: readonly QueuedBeat[];
  readonly next: number;
  /** Where a window already closed in this run of the queue leads, or null. */
  readonly lead: StoryLead | null;
}

/** Where a beat's window leads: a hero's card, the «Край» tab (a land's Bloom), or the «Сіті» block (land 2's start). */
export type StoryLead =
  { readonly kind: 'hero'; readonly id: HeroId } | { readonly kind: 'kray' } | { readonly kind: 'nets' };

export type StoryQueueAction =
  | { readonly type: 'StoryBeatReached'; readonly id: StoryBeatId; readonly granted: Granted | null }
  /** The beat with `key` was dismissed: a close for any other beat (stale, doubled) does nothing. */
  | { readonly type: 'close'; readonly key: number }
  /** The whole game was replaced: its beats belong to the old one. */
  | { readonly type: 'StateReplaced' };

export const EMPTY_QUEUE: StoryQueue = { waiting: [], next: 0, lead: null };

function leadOf(b: QueuedBeat | undefined): StoryLead | null {
  const v = b && storyBeatView(b.id);
  if (!v) return null;
  if (v.hero !== null) return { kind: 'hero', id: v.hero };
  return v.kray ? { kind: 'kray' } : v.nets ? { kind: 'nets' } : null;
}

export function storyQueue(q: StoryQueue, a: StoryQueueAction): StoryQueue {
  switch (a.type) {
    case 'StoryBeatReached':
      return { ...q, waiting: [...q.waiting, { key: q.next, id: a.id, granted: a.granted }], next: q.next + 1 };
    case 'close': {
      const head = q.waiting[0];
      if (head?.key !== a.key) return q;
      const waiting = q.waiting.slice(1);
      return { ...q, waiting, lead: waiting.length === 0 ? null : (leadOf(head) ?? q.lead) };
    }
    case 'StateReplaced':
      return q.waiting.length === 0 && q.lead === null ? q : { ...q, waiting: [], lead: null };
  }
}

/** A window to show: `more` = how many wait after it; `lead` = where its button leads (only on the last one). */
export type ShownBeat = QueuedBeat & { readonly more: number; readonly lead: StoryLead | null };

/** The beat to show now, or null — always null while another window is open. */
export function shownBeat(q: StoryQueue, blocked: boolean): ShownBeat | null {
  const head = q.waiting[0];
  if (blocked || !head) return null;
  const more = q.waiting.length - 1;
  return { ...head, more, lead: more === 0 ? (leadOf(head) ?? q.lead) : null };
}
