// The land-2 layout's add-on anchors (plan M5-14) are read off the generators: a redrawn building moves its add-on.
import { describe, expect, it } from 'vitest';
import { boatyardVane } from '../../../assets-src/gen/velykyi-luh/boatyard/index.ts';
import { bortBoards } from '../../../assets-src/gen/velykyi-luh/bort/index.ts';
import { cattleGate } from '../../../assets-src/gen/velykyi-luh/cattle/index.ts';
import { ferrySign } from '../../../assets-src/gen/velykyi-luh/ferry/index.ts';
import { fishmarketScales } from '../../../assets-src/gen/velykyi-luh/fishmarket/index.ts';
import { smokehouseVent } from '../../../assets-src/gen/velykyi-luh/smokehouse/index.ts';
import {
  BOATYARD_VANES,
  BORT_BOARDS,
  CATTLE_GATES,
  FERRY_SIGNS,
  FISHMARKET_SCALES,
  SMOKEHOUSE_VENTS,
} from '../../../src/content/villages/velykyi-luh.layout.ts';

const TIERS = ['t1', 't2', 't3', 't4', 't5', 't6'] as const;

describe('velykyi-luh add-on anchors match the generators (M5-14)', () => {
  it('bort boards, smokehouse vents, cattle gates, ferry signs, fish-market scales, boatyard vanes', () => {
    expect(BORT_BOARDS).toEqual(TIERS.map((t) => bortBoards(t).map((b) => [b.dx, b.lift])));
    expect(SMOKEHOUSE_VENTS).toEqual(TIERS.map((t) => [smokehouseVent(t).dx, smokehouseVent(t).lift]));
    expect(CATTLE_GATES).toEqual(TIERS.map((t) => cattleGate(t).dx));
    expect(FERRY_SIGNS).toEqual(TIERS.map((t) => ferrySign(t).dx));
    expect(FISHMARKET_SCALES).toEqual(TIERS.map((t) => fishmarketScales(t).dx));
    expect(BOATYARD_VANES).toEqual(TIERS.map((t) => boatyardVane(t).dx));
  });
});
