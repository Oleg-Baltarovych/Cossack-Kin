# 031. The world's own clock: a day lasts an hour, a season lasts a week

- Status: Accepted (owner decision 2026-12-30)
- Date: 2026-12-30
- Amends: [026](026-meta-time-functions-temporary-multipliers-save-v9.md) (the season of the real month), [028](028-season-sheets-redrawn-frames-wardrobe.md) (when a season turns). Their mechanisms stay.

## Context
- The world followed the player's real clock and the real month. A player who opens the game in the evening saw only evenings, and a season for three months: most of the art stayed unseen.
- The owner asked for a new season every week and a day of one hour.

## Decision
- **Day:** `worldMinutes(t)` in core, `WORLD_DAY` in content: 24 hours of the world in 60 real minutes, the same for every player and zone. Noon falls on the round hour, because people and notifications come on round hours and a midnight there would show them the night each time.
- **What follows it:** sky, light, villagers and Cossacks, ambience and the night music, the visitors' hours (`visibleVisit`).
- **What keeps the player's real day:** quests, calendar, holidays, deal of the day, news, notification hours, clock texts, and the interface's «Авто» look, which would flip every half hour otherwise.
- **Season:** one a week in a round, `SEASON_CYCLE`, turning with the weekly quests on Monday at local midnight. **Koliada is always winter** (`HOLIDAY_SEASON`): carols among cherry blossom make no sense, and «Колядки» would pay for one week of the two.
- «Колядки» still works in winter only: about a quarter of the year, as before.

## Alternatives considered
- Midnight on the round hour: simpler, but it shows the night to whoever comes on the hour, the balance bot included.
- A faster day for the UI too: a theme that changes twice an hour is a nuisance, not atmosphere.

## Consequences
- Positive: every session sees the light change, every month shows all four seasons; the length of a day is one number, so another platform can have its own.
- Negative / trade-offs: sky and light are repainted every 2.5 s instead of once a minute. After Koliada the round goes on wherever it is, so a season may start mid-week.
- The balance gate holds on all profiles, with the Koliada start too.
