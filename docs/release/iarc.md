# IARC content rating questionnaire (draft)

- Status: **Draft for M8-17** (architect, 2026-12-15) · build as of main 36b69ee; content = lands 1–2 (Khortytsia, Velykyi Luh).
- Category to choose: **Game**. Answer the live questionnaire in Play Console › App content › Content ratings; the topics below map to its sections (wording changes — match by meaning, not by text).
- Sources checked: SPEC §3.4 (raids), §4 (monetization), §6.3–§6.6 (characters, night), §16 (cultural rules); `docs/art/ART-BIBLE.md` (sprite animations); `src/content/products.ts`, `quests.ts`, `monetization.ts`; `src/i18n/locales/*.en.json` (raid, tavern, relic texts); `src/render/agents/sim.ts`.
- Markers: `TODO(owner)` — owner decision; **estimate** — the rating outcome is IARC's, not ours.

## 1. What the game actually shows (facts behind the answers)
- **Raids are never fought on screen.** A raid is a card on a parchment map (region, duration, chance %), a small squad of pixel Cossacks marching out of the Sich gate under a banner and later walking back with a chest, and a result card: "Success: the full loot" / "Back with part of the loot". No enemy is drawn or named (SPEC §16: enemies are abstract), no attack, injury, death or casualties ("no losses", SPEC §3.4 Q2). Raid texts read as rides and patrols ("The squad keeps watch at a crossing and guards the road").
- **Weapons are visible as props:** Cossacks carry muskets on the march (`kozak` *march*, ART-BIBLE), a hero wears a sabre, sentries hold torches on the wall, a forge "sharpens sabres" (SPEC §6.6). The relic texts name a mace (pernach) and a powder flask as historical objects. Never used against anyone.
- **Tobacco:** at night Cossacks sit by the Sich fire **smoking pipes** (`sit-smoke` animation, 2 frames; also the hero Kharakternyk). Ambient, tiny (18×28 px), no reward or advantage tied to it.
- **Alcohol:** a **tavern** building ("шинок"; en "Tavern", "Tavern at the ferry") — a name and a building with a jug sign; its effect is "+1 % glory per level" ("Where Cossacks make songs of glory"). No character is shown drinking (no such animation in ART-BIBLE). *Lead: confirm on the night/day screenshots before submitting.*
- **Religion/culture:** an Orthodox wooden church (Pokrova), folk holidays — respectful, no religious conflict.
- **No** sexual content, nudity, crude humour, profanity, horror, blood, drugs, real-money gambling.
- **Randomness:** raid success and relic finds are seeded chance rolls in free gameplay; chances are shown as exact %. **Nothing random is sold:** every Play product (`no_ads`, `starter_pack`, `pysanky_basket_s/m/l`) and every pysanky sink (3rd raid slot, offline hours, «Попутний вітер» = 1 h of income, daily-quest reroll, cosmetic sets) has fixed, previewed contents. The weekly «chest» is a fixed 30 pysanky, earned, shown before opening. Ads double an already-rolled raid result or shorten its time — they do not roll anything. SPEC §4 principle 4: no loot boxes, no paid random items.
- **Ads:** rewarded only, player-initiated (SPEC §4.3). **In-app purchases:** yes (Play Billing). **User interaction:** none (single-player, no chat, no UGC, no friends, no leaderboards). **Location sharing:** none. **Unrestricted web access:** none (no browser, no external links in game; *a privacy-policy link is to be added — it opens the system browser on one fixed URL*).

## 2. Answers by section
| Section | Answer | Note |
|---|---|---|
| Violence — does the game depict violence (fantasy, realistic, cartoon)? | **No** | No combat is shown; raids resolve off screen as a map + result. |
| Violence — references to violence / implied conflict? | **TODO(owner)** — recommended **No**; if the questionnaire has a "mild/implied" or "references" option, answer it **Yes** only for the word "raid" + weapons carried | The texts never describe fighting. Being conservative here costs at most one age step. |
| Blood / gore, killing humans or animals, violence toward characters | **No** | |
| Weapons depicted | **Yes, as props/historical items, never used** (if asked) | Muskets, sabres, a mace relic, a powder flask. |
| Fear / horror | **No** | Night scenes are calm (fires, stars, fireflies). |
| Sexuality / nudity | **No** | |
| Language — profanity, crude humour, discriminatory language | **No** | SPEC §16: no caricature stereotypes. |
| Controlled substances — **alcohol** | **Reference only** (a "tavern" building name); depiction of drinking: **No** | Confirm on screenshots. |
| Controlled substances — **tobacco** | **Yes — depicted use** (Cossacks smoke pipes by the fire at night; incidental, no reward) | **TODO(owner)** — the main rating driver; see §3. |
| Controlled substances — drugs | **No** | |
| Gambling — real-money gambling / simulated gambling (casino, betting, slots)? | **No** | |
| Random items purchasable with real money or premium currency (loot boxes)? | **No** | All products and sinks have fixed contents (§1). |
| Digital purchases / in-app purchases | **Yes** | Premium currency (pysanky), «No ads», starter pack. |
| Ads | **Yes** (if asked) — rewarded only | |
| Users can interact / communicate | **No** | |
| Shares user's physical location with other users | **No** | |
| Unrestricted internet / web browsing | **No** | |
| Content generated by users | **No** | |

## 3. Expected outcome — **estimate, not a promise**
| Scenario | PEGI | ESRB | USK | Reasoning |
|---|---|---|---|---|
| **A. As built (pipe smoking depicted)** | **12–16** | **E10+ / T** | **6–12** | PEGI's *Drugs* descriptor covers depicted **tobacco** use and is tied to PEGI 16; whether incidental background smoking triggers it depends on how IARC's tobacco answer is weighted. Interactive elements: *In-Game Purchases*. |
| **B. Pipes removed from the art** (smoking animation replaced by sitting/talking) | **3–7** | **E / E10+** | **0–6** | Only weapons as props, an alcohol reference and abstract raids remain. |
- **TODO(owner) — tobacco.** *Recommended default:* answer honestly with the current art (scenario A), submit, and read the certificate. If it comes back PEGI 16 / Teen and that conflicts with the target audience or store reach, the fix is an art change (lead + art-director: replace `sit-smoke` by an idle-by-the-fire animation) and a re-submit — never a softened answer. A wrong answer can get the rating revoked.
- Whatever the outcome, align AdMob `maxAdContentRating` (Blocking controls): ≤ PEGI 12 / E10+ → **PG**; PEGI 16 / Teen → **T** (`data-safety.md` §4).
- The rating must fit the target audience choice (`privacy-policy.md` §6): a 13+ audience is consistent with every scenario above.

## 4. After submission
- Store the certificate e-mail and the rating table (per region) in this file under «Result».
- Re-take the questionnaire whenever content adds: on-screen combat (e.g. land 6 «авто-бій» waves, SPEC §3.7), new substances, social features, or paid random rewards (forbidden by SPEC §4 anyway).
