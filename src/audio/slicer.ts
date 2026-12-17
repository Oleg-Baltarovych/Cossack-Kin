// Idle work in slices (SPEC §12.4 AC 8: main-thread work ≤ 4 ms per slice): a slice runs pieces of `work` while the
// next one fits its budget, by a cost estimate — the dearest recent piece, decaying (as the note cache's). A maker's
// first piece is cold (the JIT compiles it: up to ×3 a warm piece, measured) — its estimate is at least
// `AMBIENCE_VOICE.coldPieceMs`, so it never starts in a slice the warm estimate has already filled.
import { AMBIENCE_VOICE, NOTE_CACHE } from './config.ts';

export interface SliceWork {
  /** The maker of the next piece, or null once all is made. */
  readonly next: () => string | null;
  /** Runs the next piece. */
  readonly run: () => void;
}

export interface Slicer {
  /** One slice: at least one piece (progress), then pieces while the next fits `budgetMs`. True once all is made. */
  readonly slice: (budgetMs: number) => boolean;
  /** The longest slice so far (ms). */
  readonly longest: () => number;
}

export function createSlicer(work: SliceWork, now: () => number): Slicer {
  let estimate = 0;
  let longest = 0;
  const warm = new Set<string>();
  return {
    slice: (budgetMs) => {
      const start = now();
      let first = true;
      for (let maker = work.next(); maker !== null; maker = work.next()) {
        const guess = warm.has(maker) ? estimate : Math.max(estimate, AMBIENCE_VOICE.coldPieceMs);
        if (!first && now() - start + guess > budgetMs) break;
        first = false;
        const t = now();
        work.run();
        warm.add(maker);
        estimate = Math.max(now() - t, estimate * NOTE_CACHE.costDecay);
      }
      longest = Math.max(longest, now() - start);
      return work.next() === null;
    },
    longest: () => longest,
  };
}
