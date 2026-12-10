import { describe, expect, it } from 'vitest';
import { BUILDING_IDS, LANDS, landOf } from '../../../src/content/lands.ts';

describe('land registry (M5-03, ADR 019)', () => {
  it('lists the lands in road order, numbered 1, 2, … without gaps, ids unique', () => {
    expect(LANDS.map((l) => l.number)).toEqual(LANDS.map((_, i) => i + 1));
    expect(new Set(LANDS.map((l) => l.id)).size).toBe(LANDS.length);
    expect(LANDS[0]?.id).toBe('khortytsia');
  });

  it('finds every land by its id', () => {
    for (const land of LANDS) expect(landOf(land.id)).toBe(land);
  });

  it("names each land's building ids in the order of its buildings, unique within the land", () => {
    for (const land of LANDS) {
      expect(
        land.buildings.map((b) => b.id),
        land.id,
      ).toEqual([...land.buildingIds]);
      expect(new Set(land.buildingIds).size, land.id).toBe(land.buildingIds.length);
    }
  });

  it('holds its fair day at one of its own buildings, the one with the fairDay effect (M8-03, plan Q15)', () => {
    for (const land of LANDS) {
      const fair = land.buildings.filter((b) => b.effect?.kind === 'fairDay').map((b) => b.id);
      expect(fair, land.id).toEqual([land.fairBuilding]);
    }
    expect(landOf('velykyi-luh').fairBuilding).toBe('fishmarket');
  });

  it("BUILDING_IDS holds every land's building ids, each once, and nothing else", () => {
    expect(new Set(BUILDING_IDS).size).toBe(BUILDING_IDS.length);
    for (const land of LANDS) for (const id of land.buildingIds) expect(BUILDING_IDS, land.id).toContain(id);
    for (const id of BUILDING_IDS)
      expect(
        LANDS.some((l) => l.buildingIds.some((b) => b === id)),
        id,
      ).toBe(true);
  });
});
