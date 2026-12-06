# 020. Lazy action groups: one `applyWith` skeleton, reducers outside the start chunk

- Status: Accepted (owner, 2026-12-07; built by M5-08b; SPEC §9.2, §12.4)
- Date: 2026-12-07

## Context
- SPEC §12.4: prod start scripts ≤ 491 000 B (`check:dist`). After M5-08 the start is 481 813 B — 9 187 B headroom; M5 AC 7 asks for ≥ 4 000 B after M5, and M5-09…M5-21 are estimated at +3 200…5 650 B (worst case breaks AC 7).
- A module imported by the start goes into it whole (tree-shaking drops only what nobody uses). `systems/prestige.ts` (2 789 B) and the nets actions sit in the start only because `actions.ts` switches over `resettle`/`buyLegacy`/`claimTribute`/`setNets`/`haulNets` — actions whose buttons live only in lazy UI chunks («Край», «Сіті»).
- The whole render is already a lazy chunk; land 2 enters the start through core (`lands.ts`, chain, beats), not render.

## Decision
- **Skeleton:** pure `applyWith(state, now, type, act: (s, at) => ActionResult | RejectReason | null)` (`type` names the action in `ActionRejected`) in `core/actions.ts` — `advance` → act at `lastSeen` → rejection / `checkStory` / `questCompletions`, exactly what follows the `switch` today. No module state, no registry.
- **Groups, each with its own exhaustive `switch`:** `applyAction(state, a: CoreAction, now)` (start); `applyPrestige(state, a: PrestigeAction, now)` in `systems/prestige.ts`; `applyNets(state, a: NetsAction, now)` in a new `systems/village-mechanics/nets-actions.ts` (`setNets`, `haulNets`, `netPreview`). Time/gate parts of nets (`waterAt`, `readyNets`, `netsStepAt`, `netBaseDucats`, `toneOf`) stay in `nets.ts` (start).
- `Action = CoreAction | PrestigeAction | NetsAction` stays one type union (`ActionRejected.action`, analytics, tests); types cost no bytes.
- **Store:** `run(apply: (s, now) => ActionResult, now)` = tick → apply → commit; `dispatch(action, now)` = `run` with `applyAction`. A lazy chunk calls `store.run((s, n) => applyPrestige(s, a, n), now)` (UI hook `useDispatchWith`). An action cannot be sent without importing its reducer — the compiler rules out an «unregistered» action.
- **Callers import reducers directly:** lazy «Край»/«Сіті» UI, bot/simulator, debug presets and e2e hooks (debug chunk is lazy).
- **Stay in the start:** `core/auto-buy.ts` and `LEGACY_NODES` (a returning player with «Господар» buys before any tap), `PRESTIGE` (source `lands` in `modifiers`). `RESETTLE` leaves the start with `prestige.ts` (its only reader).
- **Guard:** a static import-scan test (like `i18n/areas.test`) — start-side modules (`actions.ts`, `store.ts`, `advance.ts`, `offline.ts`, `state.ts`, `tab-selectors.ts`, and the start UI) never import `systems/prestige.ts` or `nets-actions.ts`. The ceiling in `check:dist` stays the byte check.

## Consequences
- Positive: 5 349 B left the start (measured by source map in M5-08b; estimate was 3 900–4 200 — the nets actions left `nets.ts` too); the same model later offloads raid and culture/hero actions (M6 follow-up, est. 4–8 KB). Determinism and the one-skeleton rule for quests/beats hold: every group goes through `applyWith`.
- Negative / trade-offs: three reducer entry points instead of one; start-side code must not call a lazy group's helper (guard test); debug/e2e dispatches of `resettle`/nets move to `run`.
- Follow-ups: M5-09 puts its lazy selectors (`resettlePreview`, `netsView`) next to these modules; M5-15/M5-17 dispatch through `run`. Fallback if the post-M5-17 checkpoint projects < 4 KB headroom: (b′) lazy land-2 chain and raid-region texts, then owner question Q19 (M5 plan).

## Alternatives considered
- **Global action registry** (lazy chunks register handlers into a mutable map) — `applyAction`'s result would depend on which chunk had loaded: hidden module state, implicit «unregistered action» behaviour, worse for tests and the simulator.
- **Whole land 2 lazy** (data + mechanic) — `landOf` is synchronous in the gate and `advance`; needs an async boot (find the save's land → `import` → `validateState`), a partial registry and an ADR 019 amendment, ≈ 1 day with risk on the save-load path, for about the bytes this ADR gets cheaper.
- **Raise the ceiling** (495 000 B) — the ceiling is internal (500 000 B minus test debug code); M6 would start near zero; cold start on a phone is not measured yet. Kept only as option A of Q19.
