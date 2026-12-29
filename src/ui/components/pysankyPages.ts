// The pysanky pages' router chunk (M8-12 review): the start names only this file in its dependency map; the pages
// behind it are chunks of their own — «Завдання» + «Календар» (one chunk, they share the daily views), «Досягнення» and «Крамниця» —
// so opening «Завдання» never downloads the shop, and the start pays one file name for all four.
export const loadQuests = () => import('./QuestsPage.tsx');
export const loadAchievements = () => import('./Achievements.tsx');
export const loadShop = () => import('./ShopPage.tsx');
