// Captures a save fixture from a real game (rules/save.md: «every version has a fixture captured from a real game
// state»): the balance bot plays the real core for `--days` days with `--seed`, and its final state is written exactly
// as the game writes a save (`encodeSave`). Fixtures are immutable once committed — capture a new file per version.
// Raids (M3-08): the bot raids through the real actions, so a played game ends with its slots out (or back,
// unclaimed). `v4.json` was captured before that (M3-04/05: the onboarding raid and a 1-h raid this tool sent at the
// end) and stays as committed — fixtures are immutable; this path is for the next version's fixture.
// v5 (M4-04): the bot's game carries a hero (the otaman of «Рада на майдані»); culture ranks come from the bot's own
// policy (M4-09; `v5.json` was captured with the stand-in before it and stays as committed).
// v6 (M5-06): land 1 still — resettling comes with M5-08; then a second fixture `v6-land2.json` (land 2, nets set).
//   node tools/capture-save.ts --seed 7 --days 8 --out tests/fixtures/saves/v6.json
// `--land2` (M5-08): the bot's bloomed game resettles through the real action, buys a legacy rank, builds the first
// farms of land 2 and sets a net, a few minutes later — a land-2 save (Khortytsia among the lands of the kin).
//   node tools/capture-save.ts --seed 7 --days 8 --land2 --out tests/fixtures/saves/v6-land2.json
// v7 (M8-04): the same land-1 game — the play is unchanged; the counters it now keeps (pysanky earned, tiers, storms)
// come from the real actions, the daily/weekly set of its first day (the roll-over is M8-05's).
//   node tools/capture-save.ts --seed 7 --days 8 --out tests/fixtures/saves/v7.json
// v8 (M8-06b): the same game, then two rewarded ads a minute apart through the real action — the gift and the fair —
// so `ads.at` holds a time per placement (the gift's 2 h run from its own).
//   node tools/capture-save.ts --seed 7 --days 8 --out tests/fixtures/saves/v8.json
// `--shop` (M8-10; the plan's `v7-shop.json` — the save is v8 by then): the same game, then the shop through the real
// actions — a basket and the starter pack granted by token (hashes of fixed strings), the 3rd raid slot, an offline
// hour, the land's cosmetic set, two cosmetics worn, a «Попутний вітер», Play's entitlements set.
//   node tools/capture-save.ts --seed 7 --days 8 --shop --out tests/fixtures/saves/v8-shop.json
import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { landOf } from '../src/content/lands.ts';
import { LEGACY_NODES, legacyPrice } from '../src/content/legacy-tree.ts';
import { RAIDS } from '../src/content/raids.ts';
import { TONE_IDS } from '../src/content/villages/velykyi-luh.ts';
import { applyAction, type ActionResult, type CoreAction } from '../src/core/actions.ts';
import { applyAds } from '../src/core/systems/ads.ts';
import { applyPrestige } from '../src/core/systems/prestige.ts';
import { applyShop } from '../src/core/systems/shop.ts';
import type { ShopAction } from '../src/core/actions.ts';
import { applyNets } from '../src/core/systems/village-mechanics/nets-actions.ts';
import { encodeSave } from '../src/core/save/encode.ts';
import type { GameState } from '../src/core/state.ts';
import { simulate } from './lib/balance/sim.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const seed = Number(arg('--seed') ?? 7);
const days = Number(arg('--days') ?? 3);
const out = arg('--out');
if (!out || !Number.isInteger(seed) || !Number.isInteger(days) || days < 1) {
  console.error('usage: node tools/capture-save.ts --seed N --days N --out tests/fixtures/saves/vN.json');
  process.exit(2);
}
if (existsSync(out)) {
  console.error(`${out} exists: fixtures are immutable — add a new version instead`);
  process.exit(1);
}
const played = simulate({ seed, days }).final;
// The bot claims finished quests as it plays (M2-27); this last sweep — every chain step and the chore, through the
// real action — stays so a fixture never ends on a finished, unclaimed quest (v3+).
function claimAll(start: GameState): GameState {
  let s = start;
  for (const kind of ['chain', 'chore'] as const) {
    for (;;) {
      const r = applyAction(s, { type: 'claimQuest', kind }, s.time.lastSeen);
      if (r.state === s) break;
      s = r.state;
    }
  }
  return s;
}
const MIN_MS = 60_000;
/**
 * Applies `reducer` (an action group's, ADR 020) a minute after the last action; a refusal fails the capture (the
 * fixture must be what play made).
 */
function act(s: GameState, reducer: (s: GameState, now: number) => ActionResult): GameState {
  const r = reducer(s, s.time.lastSeen + MIN_MS);
  const no = r.events.find((e) => e.type === 'ActionRejected');
  if (no) throw new Error(`capture: action refused (${JSON.stringify(no)})`);
  return r.state;
}
const core = (a: CoreAction) => (s: GameState, now: number) => applyAction(s, a, now);
/** The move to land 2 and its first minutes, all through the real actions (M5-08). */
function toLand2(start: GameState): GameState {
  let s = act(claimAll(start), (x, now) => applyPrestige(x, { type: 'resettle' }, now));
  const cheapest = LEGACY_NODES.reduce((a, b) => (legacyPrice(b, 0) < legacyPrice(a, 0) ? b : a));
  s = act(s, (x, now) => applyPrestige(x, { type: 'buyLegacy', id: cheapest.id }, now));
  const first = landOf(s.village.id).buildingIds[0];
  if (first === undefined) throw new Error('capture: a land without buildings');
  s = act(s, core({ type: 'buyBuilding', id: first, mode: 'max' }));
  return act(s, (x, now) => applyNets(x, { type: 'setNets', slot: 0, tone: TONE_IDS[0] }, now));
}
/** Two rewarded ads a minute apart (v8): the gift, then the fair day — each as the platform sends it after the SDK reward. */
function watchAds(start: GameState): GameState {
  const watched = (placement: 'gift' | 'fair') => (x: GameState, now: number) =>
    applyAds(x, { type: 'adReward', placement, proof: 'rewarded' }, now, { noAds: false });
  return act(act(start, watched('gift')), watched('fair'));
}
/** A purchase token's hash as the platform makes it (SHA-256, lowercase hex). */
const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');
/** The shop, a minute between actions, as a player and Play would drive it (M8-10). */
function shop(start: GameState): GameState {
  const actions: readonly ShopAction[] = [
    {
      type: 'grantPurchase',
      productId: 'basketL',
      tokenHash: tokenHash('fixture-basket-l'),
      purchaseTime: start.time.lastSeen,
    },
    {
      type: 'grantPurchase',
      productId: 'starter',
      tokenHash: tokenHash('fixture-starter'),
      purchaseTime: start.time.lastSeen,
    },
    { type: 'buySink', id: 'raidSlot' },
    { type: 'buySink', id: 'offlineHour' },
    { type: 'buyCosmetic', set: 'khortytsia' },
    { type: 'equipCosmetic', slot: 'windmill', id: 'khortytsia.windmill' },
    { type: 'equipCosmetic', slot: 'house', id: 'starter.rushnyk' },
    { type: 'buySink', id: 'tailwind' },
    { type: 'setEntitlements', noAds: false, starter: true },
  ];
  return actions.reduce((s, a) => act(s, (x, now) => applyShop(x, a, now)), start);
}
const base = process.argv.includes('--land2') ? claimAll(toLand2(played)) : watchAds(claimAll(played));
const final = process.argv.includes('--shop') ? shop(base) : base;
// A fixture of a raiding game carries raids: the bot keeps every open slot busy at the end of a session.
if (final.raids.slots.slice(0, RAIDS.slots).every((x) => x.kind === 'idle'))
  throw new Error('capture: the played game has no raid out — play more days');
// A v5 fixture carries a hero: the bot's game must have reached «Рада на майдані».
if (Object.keys(final.heroes).length === 0) throw new Error('capture: no hero arrived — play more days');
// The saver numbers its writes; a played game has written many — any positive count will do.
const seq = 1;
writeFileSync(out, `${encodeSave(final, seq)}\n`);
console.log(
  `wrote ${out}: seed ${String(seed)}, ${String(days)} days, land ${final.village.id}, levels ${JSON.stringify(final.village.levels)}, raids ${final.raids.slots.map((x) => x.kind).join('/')}, heroes ${JSON.stringify(final.heroes)}, culture ${JSON.stringify(final.culture)}, chain ${JSON.stringify(final.quests.chain)}, legacy ${JSON.stringify(final.legacyTree)}, lands ${final.completedVillages.map((c) => c.id).join('/')}, mechanic ${JSON.stringify(final.village.mechanic)}`,
);
