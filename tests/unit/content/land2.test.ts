// Land 2 content integrity (plan M5-04, SPEC §2.4, §2.5, §3.7; owner's answers Q1, Q2, Q11, Q13, Q14 = defaults):
// ids, the registry entry, the nets and the water, the beats, the chain, the raid regions and every string in uk + en.
// The numbers are a first pass (M5-10 tunes them): the tests hold their shape and bounds, not their values.
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES, maxRankByLand } from '../../../src/content/culture.ts';
import { FARM, OFFLINE, SICH } from '../../../src/content/economy.ts';
import { HEROES } from '../../../src/content/heroes.ts';
import { BUILDING_IDS, LANDS, landOf } from '../../../src/content/lands.ts';
import { CHAIN_STEP_IDS, QUEST_CHAINS } from '../../../src/content/quests.ts';
import { RAID_POWER_SCALE, RAID_TIER_IDS, REGION_IDS, REGIONS } from '../../../src/content/raids.ts';
import { SICH_BUILDING_IDS, SICH_SPECIAL_EFFECTS } from '../../../src/content/sich.ts';
import { STORY_BEAT_IDS, STORY_BEATS, storyKeys } from '../../../src/content/story.ts';
import { KHORTYTSIA_BUILDING_IDS } from '../../../src/content/villages/khortytsia.ts';
import { LUH_BUILDING_IDS, NETS, TONE_IDS, VELYKYI_LUH, WATER } from '../../../src/content/villages/velykyi-luh.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

const LAND = landOf('velykyi-luh');
const LAND_TABLE = AREA_TABLES['land.velykyi-luh'];

/** Every text of an entry (a string, or CLDR plural forms). */
const texts = (e: unknown): string[] =>
  typeof e === 'string' ? [e] : e && typeof e === 'object' ? Object.values(e).map(String) : [];

describe('land 2 «Великий Луг» in the registry (M5-04, ADR 019)', () => {
  it('is land number 2, after Khortytsia, on a larger scale', () => {
    expect(LANDS.map((l) => l.id)).toEqual(['khortytsia', 'velykyi-luh']);
    expect(LAND).toBe(VELYKYI_LUH);
    expect(LAND.number).toBe(2);
    expect(LAND.scale).toBeGreaterThan(landOf('khortytsia').scale);
    expect(LAND.gloryScale).toBeGreaterThanOrEqual(1);
  });

  it('has the 8 buildings of Q1 in order — 5 farm, 3 suburb — none of them a land-1 id', () => {
    expect(LAND.buildings.map((b) => [b.id, b.zone])).toEqual([
      ['hayfield', 'farm'],
      ['cattle', 'farm'],
      ['bort', 'farm'],
      ['smokehouse', 'farm'],
      ['reeds', 'farm'],
      ['boatyard', 'suburb'],
      ['ferry', 'suburb'],
      ['fishmarket', 'suburb'],
    ]);
    expect([...LAND.buildingIds]).toEqual([...LUH_BUILDING_IDS]);
    for (const id of LUH_BUILDING_IDS) expect(KHORTYTSIA_BUILDING_IDS as readonly string[], id).not.toContain(id);
    expect(BUILDING_IDS).toEqual([...KHORTYTSIA_BUILDING_IDS, ...LUH_BUILDING_IDS]);
  });

  it('keeps the roles of land 1 (Q1): 4 food buildings, one `army`, one +glory; SPEC §3.2 bounds', () => {
    expect(LAND.buildings.filter((b) => b.kharchPerLevel !== undefined).map((b) => b.id)).toEqual([
      'hayfield',
      'cattle',
      'bort',
      'smokehouse',
    ]);
    expect(LAND.buildings.filter((b) => b.effect?.kind === 'armyPower').map((b) => b.id)).toEqual(['boatyard']);
    expect(LAND.buildings.filter((b) => b.effect?.kind === 'glory').map((b) => b.id)).toEqual(['ferry']);
    let last = { base: 0, baseProd: 0 };
    for (const b of LAND.buildings) {
      expect(b.growth, b.id).toBeGreaterThanOrEqual(1.1);
      expect(b.growth, b.id).toBeLessThanOrEqual(1.3);
      expect(b.base, b.id).toBeGreaterThan(last.base);
      expect(b.baseProd, b.id).toBeGreaterThan(last.baseProd);
      last = b;
    }
  });

  it('starts with the first hay meadow in the purse', () => {
    const first = LAND.buildings[0];
    expect(first).toBeDefined();
    expect(LAND.start.ducats).toBeGreaterThanOrEqual((first?.base ?? Infinity) * LAND.scale);
  });

  it('«тиха вода»: offline faster and longer; with every culture/hero source at its max (deeper ranks too) ≤ 24 h', () => {
    expect(LAND.passive.kind).toBe('offline');
    expect(LAND.passive.offlineMult).toBeGreaterThan(1);
    expect(LAND.passive.offlineCapSec).toBeGreaterThan(0);
    let cap = OFFLINE.capSec + LAND.passive.offlineCapSec;
    for (const n of CULTURE_NODES)
      for (const e of n.effects) if (e.kind === 'offlineCapSec') cap += e.perRank * maxRankByLand(n, LAND.id);
    for (const h of HEROES) for (const e of h.effects) if (e.kind === 'offlineCapSec') cap += e.perRank * h.levelMax;
    // With the legacy tree's «Тиха пристань» too: tests/unit/content/prestige.test.ts (M5-05).
    expect(cap).toBeLessThanOrEqual(OFFLINE.ceilingSec);
  });

  it("the land's Sich special is «Рибальські коші» with effects of its own; land 1 keeps the watchtower's", () => {
    expect(LAND.sichSpecial).toEqual({
      nameKey: 'sich.special.velykyi-luh.name',
      descKey: 'sich.special.velykyi-luh.desc',
    });
    expect(SICH_SPECIAL_EFFECTS.khortytsia).toEqual({ defencePerLevel: 2 });
    expect(SICH_SPECIAL_EFFECTS['velykyi-luh'].defencePerLevel).toBeGreaterThan(0);
    expect(SICH_SPECIAL_EFFECTS['velykyi-luh']).not.toEqual(SICH_SPECIAL_EFFECTS.khortytsia);
  });
});

describe('the nets and the water (Q2, SPEC §2.4 row 2, §3.7)', () => {
  it('steps 1, 2, 3… from a catch of 0, rising; nets never fewer, at least 1, ≤ max; Bloom past the last step', () => {
    expect(NETS.steps.map((s) => s.step)).toEqual(NETS.steps.map((_, i) => i + 1));
    expect(NETS.steps[0].fromCatch).toBe(0);
    expect(NETS.steps[0].nets).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < NETS.steps.length; i++) {
      expect(NETS.steps[i]?.fromCatch).toBeGreaterThan(NETS.steps[i - 1]?.fromCatch ?? Infinity);
      expect(NETS.steps[i]?.nets).toBeGreaterThanOrEqual(NETS.steps[i - 1]?.nets ?? Infinity);
    }
    for (const s of NETS.steps) expect(s.nets).toBeLessThanOrEqual(NETS.maxNets);
    expect(LAND.mechanic).toEqual({ kind: 'nets', nets: NETS, water: WATER });
    expect(LAND.bloomGoal.kind).toBe('catch');
    expect(LAND.bloomGoal.n).toBeGreaterThan(NETS.steps[NETS.steps.length - 1]?.fromCatch ?? Infinity);
  });

  it('тоні: ids frozen; one open on entry, each opens at a real step; longer → more ducats', () => {
    expect([...TONE_IDS]).toEqual(['h1', 'h2', 'h4']);
    expect(NETS.tones.map((t) => t.id)).toEqual([...TONE_IDS]);
    expect(NETS.tones[0].fromStep).toBe(1);
    const steps = NETS.steps.map((s) => s.step);
    for (const t of NETS.tones) expect(steps, t.id).toContain(t.fromStep);
    for (let i = 1; i < NETS.tones.length; i++) {
      expect(NETS.tones[i]?.durationSec).toBeGreaterThan(NETS.tones[i - 1]?.durationSec ?? Infinity);
      expect(NETS.tones[i]?.fromStep).toBeGreaterThanOrEqual(NETS.tones[i - 1]?.fromStep ?? Infinity);
      expect(NETS.tones[i]?.lootSec).toBeGreaterThan(NETS.tones[i - 1]?.lootSec ?? Infinity);
    }
    for (const t of NETS.tones) expect(t.lootSec).toBeLessThan(t.durationSec);
  });

  it('water: low / middle / high from the start, the rare flood only from a later step; higher water, more catch', () => {
    expect(WATER.levels.map((w) => w.id)).toEqual(['low', 'mid', 'high', 'flood']);
    const flood = WATER.levels.find((w) => w.id === 'flood');
    for (const w of WATER.levels) if (w !== flood) expect(w.fromStep, w.id).toBe(1);
    expect(NETS.steps.map((s) => s.step)).toContain(flood?.fromStep);
    expect(flood?.fromStep).toBeGreaterThan(1);
    for (const w of WATER.levels) {
      expect(w.weight, w.id).toBeGreaterThan(0);
      if (w !== flood) expect(flood?.weight ?? Infinity, w.id).toBeLessThan(w.weight);
    }
    for (let i = 1; i < WATER.levels.length; i++) {
      expect(WATER.levels[i]?.catchPerHour).toBeGreaterThan(WATER.levels[i - 1]?.catchPerHour ?? Infinity);
      expect(WATER.levels[i]?.ducatMult).toBeGreaterThan(WATER.levels[i - 1]?.ducatMult ?? Infinity);
    }
    expect(WATER.slotSec).toBeGreaterThan(0);
  });
});

describe('beats of land 2 (SPEC §2.5)', () => {
  const beats = STORY_BEATS.filter((b) => b.land === 'velykyi-luh');

  it('the five beats, appended after land 1, triggers as §2.5 says', () => {
    const kind = (t: (typeof beats)[number]['trigger']): string => (t.kind === 'sich' ? `sich:${t.id}` : t.kind);
    expect(beats.map((b) => [b.id, kind(b.trigger), b.reward?.kind ?? null])).toEqual([
      ['velykyi-luh.island', 'start', null],
      ['velykyi-luh.fishermen', 'catch', 'incomeMinutes'],
      ['velykyi-luh.vechornytsi', 'sich:special', 'gloryMinutes'],
      ['velykyi-luh.flood', 'mechanicStep', 'pysanky'],
      ['velykyi-luh.bloom', 'bloom', null],
    ]);
    // «Повінь» comes with the step that lets the flood in.
    const flood = beats.find((b) => b.id === 'velykyi-luh.flood')?.trigger;
    expect(flood?.kind === 'mechanicStep' && flood.step).toBe(WATER.levels.find((w) => w.id === 'flood')?.fromStep);
    // Appended as one block (M5-15's «Вниз за пороги» of land 1 comes after it: ids are only ever appended).
    const firstLand2 = STORY_BEAT_IDS.findIndex((id) => id.startsWith('velykyi-luh.'));
    expect(STORY_BEAT_IDS.slice(firstLand2, firstLand2 + beats.length)).toEqual(beats.map((b) => b.id));
  });
});

describe('the chain of land 2 «Наказ кошового» (SPEC §3.10)', () => {
  const chain = QUEST_CHAINS['velykyi-luh'];

  it('about 25 steps (+2 nets steps, M5-07), appended after land 1, each named and placed in land 2', () => {
    expect(chain.length).toBeGreaterThanOrEqual(20);
    expect(chain.length).toBeLessThanOrEqual(32);
    const firstLand2 = CHAIN_STEP_IDS.findIndex((id) => id.startsWith('velykyi-luh.'));
    expect(CHAIN_STEP_IDS.slice(firstLand2)).toEqual(chain.map((s) => s.id));
    expect(QUEST_CHAINS.khortytsia.every((s) => s.land === 'khortytsia')).toBe(true);
    for (const s of chain) {
      expect(s.land, s.id).toBe('velykyi-luh');
      expect(s.titleKey, s.id).toBe(`quest.${s.id}.title`);
    }
  });

  it("names only land 2's own buildings and reachable levels; Sich goals in range; counts positive", () => {
    for (const s of chain) {
      const g = s.goal;
      if (g.kind === 'building') {
        expect(LUH_BUILDING_IDS as readonly string[], s.id).toContain(g.id);
        expect(g.level, s.id).toBeLessThanOrEqual(FARM.levelMax);
      } else if (g.kind === 'sich') {
        expect(SICH_BUILDING_IDS, s.id).toContain(g.id);
        expect(g.level, s.id).toBeLessThanOrEqual(SICH.levelMax);
        expect(g.id, s.id).not.toBe('cannonry');
      } else expect(g.n, s.id).toBeGreaterThan(0);
    }
    // Every building of the land is asked for at least once.
    for (const id of LUH_BUILDING_IDS)
      expect(
        chain.some((s) => s.goal.kind === 'building' && s.goal.id === id),
        id,
      ).toBe(true);
  });
});

describe('raids of land 2 (Q14)', () => {
  it('6 regions of its own, appended, more than there are tiers; P scaled by the land', () => {
    const regions = REGIONS['velykyi-luh'];
    expect(regions).toHaveLength(6);
    expect(regions.length).toBeGreaterThan(RAID_TIER_IDS.length);
    expect(new Set(REGION_IDS).size).toBe(REGION_IDS.length);
    expect(REGION_IDS.slice(REGIONS.khortytsia.length)).toEqual(regions.map((r) => r.id));
    for (const r of regions) expect(r.nameKey).toBe(`region.velykyi-luh.${r.id}.name`);
    expect(RAID_POWER_SCALE.khortytsia).toBe(1);
    expect(RAID_POWER_SCALE['velykyi-luh']).toBeGreaterThan(1);
  });
});

describe('strings of land 2: the lazy table land.velykyi-luh (ADR 019)', () => {
  const keys = [
    ...LAND.buildings.map((b) => b.descKey),
    LAND.sichSpecial.nameKey,
    LAND.sichSpecial.descKey,
    ...STORY_BEATS.filter((b) => b.land === 'velykyi-luh').flatMap((b) => Object.values(storyKeys(b.id))),
    ...QUEST_CHAINS['velykyi-luh'].map((s) => s.titleKey),
    ...REGIONS['velykyi-luh'].flatMap((r) => [r.nameKey, r.textKey]),
    ...WATER.levels.map((w) => w.nameKey),
    ...NETS.tones.map((t) => t.nameKey),
    // Glossary tooltips for the new realia (SPEC §16, /new-village).
    ...['tonia', 'plavni', 'koshi'].flatMap((g) => [`glossary.${g}.name`, `glossary.${g}.text`]),
  ];

  it('every key of the land in uk and en, in the land table only (not the start table)', () => {
    expect(LAND_TABLE).toBeDefined();
    for (const lang of ['uk', 'en'] as const) {
      const table = LAND_TABLE?.[lang] ?? {};
      for (const k of keys) {
        expect(texts(table[k]).length, `${lang} ${k}`).toBeGreaterThan(0);
        expect(MAIN_TABLES[lang][k], `${lang} ${k} in the start table`).toBeUndefined();
      }
    }
    expect(Object.keys(LAND_TABLE?.uk ?? {}).sort()).toEqual(Object.keys(LAND_TABLE?.en ?? {}).sort());
  });

  it("the land's and its buildings' names are in the start table (start code names them by template: sources)", () => {
    for (const lang of ['uk', 'en'] as const)
      for (const k of [LAND.nameKey, ...LAND.buildings.map((b) => b.nameKey)])
        expect(typeof MAIN_TABLES[lang][k], `${lang} ${k}`).toBe('string');
  });

  it('the glossary names тоня, плавні, коші', () => {
    const uk = LAND_TABLE?.uk ?? {};
    expect(texts(uk['glossary.tonia.name']).join()).toMatch(/[Тт]оня/u);
    expect(texts(uk['glossary.plavni.name']).join()).toMatch(/[Пп]лавні/u);
    expect(texts(uk['glossary.koshi.name']).join()).toMatch(/[Кк]оші/u);
  });
});
