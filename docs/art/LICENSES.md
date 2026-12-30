# Third-party asset licenses

Every third-party file (art, fonts, audio samples) used in the game: source, author, license, URL, what was changed.
Policy: SPEC §5.4 and `.claude/rules/art.md`. All art and music are currently made in-house by code.

| Asset | Source / URL | Author | License | Changes |
|---|---|---|---|---|
| Rubik (UI font, ADR 029) — `src/ui/fonts/Rubik-cyrillic.woff2`, sha256 `bdb2b33ab916e9e7b42edb61f8aea5f5dd83ad773d6ee4e9b55665daf8954ce8`; `src/ui/fonts/Rubik-latin.woff2`, sha256 `691cd1d9b4c0cdf31a1dcf04259c86f92c85e69f6622abab7964d81e36890691` | Google Fonts v31 (github.com/googlefonts/rubik) | The Rubik Project Authors | SIL OFL 1.1 — text in `src/ui/fonts/OFL.txt` | none (Google's own cyrillic and latin subsets, variable weight, unmodified) |

Pixelify Sans (the SPEC §5.3 candidate) was rejected in M1-17: it has no І (U+0406), О (U+041E), П (U+041F) or ʼ (U+02BC). Silkscreen, Jersey 10 and Micro 5 have no Cyrillic.

Reference images in `docs/art/references/` (public-domain paintings) are documentation only: not traced, not bundled, not listed above.
