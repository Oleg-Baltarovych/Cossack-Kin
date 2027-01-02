# Store listing (Google Play)

Texts to paste into Play Console › Store presence › Main store listing; default language uk, en second. `tests/unit/tools/store-listing.test.ts` holds them to Play's limits (name 30, short description 80, full description 4000 characters, read 2026-12-31). Wording rules there: no rankings, prices, emojis, calls to install, nothing time-bound.

The pictures come from the game itself: `pnpm store --build` → `reports/store/` (not committed).

| Play Console field | File |
|---|---|
| App icon, 512×512 | `icon.png` |
| Feature graphic, 1024×500 | `feature.png` (one for both languages) |
| Phone screenshots, 1296×2304 | `uk/1-evening.png` … `uk/8-return.png`; `en/…` |
| Tablet screenshots | none: optional |
| Preview video | optional, a YouTube link; `TODO(owner)` — a 20–30 s screen recording from the phone, ads off |

## uk

### Name
```text
Cossack Kin: Idle Village
```

### Short description
```text
Затишна піксельна гра про козацьке село над Дніпром: хутір, Січ, походи
```

### Full description
```text
Cossack Kin — спокійна піксельна гра про козацьке село над Дніпром. Відбудуй хутір, збери товариство на Січі й веди свій рід від краю до краю.

СЕЛО, ЩО ЖИВЕ
Селяни ходять стежками й працюють, вітряк ловить вітер, надвечір у хатах світяться вікна, а козаки сідають біля вогнища. Сонце сходить і заходить, іде дощ, стелиться туман, пори року змінюють одна одну.

ХУТІР РОСТЕ І БЕЗ ТЕБЕ
Поле, пасіка, вітряк, кузня, шинок, ярмарок, церква — кожна будівля міняє вигляд, коли росте. Поки тебе нема, село працює далі: повертайся й забирай зароблене.

СІЧ І ПОХОДИ
Найми козаків, вибери місце на мапі й виряди загін: від короткої розвідки до нічного походу. Шанс видно наперед, а загін завжди повертається. Зі здобиччю трапляються й реліквії.

ГЕРОЇ, МУЗИКА, ЗВИЧАЇ
Кошовий отаман, кобзар і характерник приходять у село зі своїми історіями. Вивчай музику та звичаї: вони лишаються з родом назавжди.

ВІД КРАЮ ДО КРАЮ
Коли Хортиця розквітне, рід рушає далі, у плавні Великого Лугу. Там інші будівлі, сіті та вода, що піднімається і спадає. Спадок роду йде з тобою.

ЧЕСНІ ПРАВИЛА
• Реклама лише за бажанням: нагороду видно наперед, примусових роликів і банерів нема.
• Покупки необов'язкові й без випадкового вмісту.
• Грати можна без інтернету й без облікового запису.
• Українська та англійська мови, більший текст, режим «менше руху».
```

## en

### Name
```text
Cossack Kin: Idle Village
```

### Short description
```text
A cosy pixel-art idle game about a Cossack village on the Dnipro river
```

### Full description
```text
Cossack Kin is a calm pixel-art idle game about a Cossack village on the Dnipro. Rebuild the farm, gather a brotherhood at the Sich and lead your kin from land to land.

A VILLAGE THAT LIVES
Villagers walk the paths and do their chores, the windmill catches the wind, windows light up at dusk and Cossacks sit down by the fire. The sun rises and sets, rain falls, fog drifts in and the seasons turn.

THE FARM GROWS WITHOUT YOU
Field, apiary, windmill, smithy, tavern, fair, church: every building changes its looks as it grows. While you are away the village keeps working, so come back and collect what it earned.

THE SICH AND ITS RAIDS
Hire Cossacks, pick a place on the map and send a squad out, from a short scouting trip to a whole night. The chance is shown up front, and the squad always comes back. Now and then it brings a relic home.

HEROES, MUSIC, CUSTOMS
The Koshovyi otaman, the Kobzar and the Kharakternyk come to the village with stories of their own. Learn music and customs: they stay with your kin for good.

FROM LAND TO LAND
When Khortytsia blooms, the kin moves on to the wetlands of the Velykyi Luh, with other buildings, fishing nets and water that rises and falls. The legacy of your kin travels with you.

FAIR RULES
• Ads only when you choose one: the reward is shown first, and there are no forced videos or banners.
• Purchases are optional, with no random contents.
• Play offline and without an account.
• English and Ukrainian, larger text, a reduced-motion mode.
```
