# 030. UI looks «Світла» and «Темна»: the white and the black embroidered shirt, the player's choice

- Status: Accepted (owner decision 2026-12-30)
- Date: 2026-12-30
- Amends: [029](029-ui-whitewashed-khata.md) (its navy evening look and its «day / night by the clock» rule). Everything else there stays.

## Context
- After the second phone test the owner liked «Біла хата» and asked for a dark theme: like the plain white embroidered shirt and the black one with red embroidery. Dark is the default; Settings change it.
- ADR 029 already keeps every colour role as a pair [day, night]; the navy night look was tied to the hour, with no choice.

## Decision
- **Two looks, not three.** The black shirt replaces the navy one in the second column of `UI_ROLES`: black and charcoal surfaces (`ink`, `stone`), cream words, red (`crimson`, `thread`) for outlines, bars and what is chosen. Gold stays «buy or claim now» only.
- **«Вигляд»** in Settings: Темна (default) / Світла / Авто. «Авто» is the old rule: light by day, dark from dusk to dawn (`themeOf(look, phase)`).
- **Where it lives:** `ck.prefs` v3, key `look` (ADR 016: a new key bumps `v`). Records v1 and v2 keep every choice and take the default look.
- **The рушник** has a second strip, `ui-frame-rushnyk-night`: red on black. CSS picks it by `html[data-look]`.
- **One UI-only red** (`thread`, `src/ui/palette.json`): the chosen face needs 4.5:1 under its words and 3:1 against a dark card, and no red of the master palette gives both. It stays out of `master.json`: the light LUTs snap to every colour there, so a new one changes the world's morning and sunset.

## Alternatives considered
- Keep navy and add black as a third look: two dark looks that say the same thing, and a third column to test for each role.
- Follow the phone's dark mode: the owner asked for dark by default and a choice inside the game.

## Consequences
- Positive: the theme is one attribute and one table; contrast of both looks is tested by the same cases.
- Negative / trade-offs: every baseline with DOM UI moves; most baselines now show the dark look, so `look.spec` keeps a set of the light one.
