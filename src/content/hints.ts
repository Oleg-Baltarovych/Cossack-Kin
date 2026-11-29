// Row hints of the sheet (SPEC §6.1 «Підказки рядків», §14 M4.5; plan M4.5 Q8, UI-02). Display thresholds only: the
// time itself is the core's (`timeToAfford`, analytic on the steady income), these say when and how it is shown.

/**
 * «Бракує N · ≈ час»: the time to a price is shown rounded up to `roundSec` (a minute: «≈ 3 хв», never a ticking
 * second counter) and only up to `maxShowSec` — a longer wait shows «Бракує N» alone (a 20-hour estimate is noise
 * that would only say «don't»). Гіпотеза: 8 h = one night offline (OFFLINE.capSec), tune after playtests.
 */
export const AFFORD = {
  maxShowSec: 8 * 3600,
  roundSec: 60,
} as const;
