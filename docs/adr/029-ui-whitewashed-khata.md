# 029. UI skin «Біла хата»: whitewash and blue, a smooth font, CSS surfaces

- Status: Accepted (owner decision 2026-12-29); its navy evening look amended by [030](030-ui-two-looks-white-and-black-shirt.md)
- Date: 2026-12-29
- Supersedes: the look of [014](014-ui-skin-carved-wood-and-rushnyk.md) (carved wood, parchment, the eight nine-slices, Press Start 2P). Its rules that stay: one meaning per colour role, gold for buy or claim only, the рушник in three places, roles from `master.json`.

## Context
- The owner's first test on a phone: the world looks very good, the interface «жахливий» — brown is disliked, the text is hard to read, the screens are inconvenient.
- Causes: brown wood on brown wood with small contrast steps; an 8×8 pixel font at 10.7 px for every word; a half sheet that showed one or two text rows; the price and the reason far apart; one buy-amount chip that takes up to three presses.
- Idle games on the store share a pattern: light cards with a picture, a progress bar to the next step, one large price button, every amount in sight, tabs at the very bottom.
- The owner chose from a mockup: whitewash and blue by day, navy at night, a smooth font.

## Decision
- **Two looks, one table.** Each role in `UI_ROLES` is a pair [day, night]. Day = `plaster` surfaces with `cloth`/`water` blue; dusk to dawn = navy. `DocumentPhase` applies the pair by the game's clock (`themeOf`). Brown stays in the world and on the raid map.
- **Font: Rubik** (OFL, variable 400–700, Cyrillic + Latin subsets): 14 and 20 logical px, larger text 17 and 23. A smooth font needs no device-pixel grid; pictures, gaps and boxes keep `--px`.
- **Surfaces in CSS.** `Surface` draws every box (`card`, `control`, `window`, `doc`, `tile`, `plate`) with clipped pixel corners. The generated nine-slices go, except the рушник.
- **Layout.** HUD = separate plates over the sky. The sheet: рушник and handle on its top edge, head with the title and every buy amount (`ModePicker`), cards, tabs always at the foot. Half height is 48 % of the screen (was 30 %); the world's default framing follows it.
- **Building cards.** A 56-px picture cropped from the game's own frames (`<land>-thumbs`, one standalone sheet per land), the gain, a bar to the next «×N» and the time to the price on the button that waits for money.
- **Рушник in three places:** under a window's title, after the first section heading, along the sheet's top edge.

## Alternatives considered
- Recolour the wood and keep the layout: brown goes, but the font, the density and the split price/reason stay.
- A lighter pixel font (Pixelify Sans): lacks «І О П ʼ» (rejected in M1-17); another 8-px font keeps the same legibility problem.
- One bright look all day: a white sheet glares over the dusk and night scenes.
- Thumbnails rendered live by Pixi into the DOM: needs the renderer's sheets before the list shows and a readback per building.

## Consequences
- Positive: contrast ≥ 4.5:1 for every text tier on every surface in both looks (tested); fewer sprites and no nine-slice seams to guard; the first screen shows a card's price, gain and progress together.
- Negative / trade-offs: the half sheet covers more of the world (it collapses to the bar with one swipe); two font files (≈ 50 KB, cached, outside the start scripts); every baseline with DOM UI moves once.
- Follow-ups: the app icon in the same style; the owner's check on the phone.
