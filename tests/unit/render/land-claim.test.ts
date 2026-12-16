// M7-07 review: the world writes its land on its host (`#world[data-world-land]`, read by the audio for the theme); two worlds
// overlap during a land change, so a world's release clears the land only while it is still the last one written.
import { describe, expect, it } from 'vitest';
import { claimLand } from '../../../src/render/landClaim.ts';

const host = (): { dataset: Record<string, string | undefined> } => ({ dataset: {} });

describe('claimLand', () => {
  it('a single world writes its land and its release clears it', () => {
    const h = host();
    const release = claimLand(h, 'khortytsia');
    expect(h.dataset['worldLand']).toBe('khortytsia');
    release();
    expect(h.dataset['worldLand']).toBeUndefined();
    expect('land' in h.dataset).toBe(false);
  });

  it('overlap A → B, then A released: B stays; B released: cleared', () => {
    const h = host();
    const a = claimLand(h, 'khortytsia');
    const b = claimLand(h, 'velykyi-luh');
    a();
    expect(h.dataset['worldLand']).toBe('velykyi-luh');
    b();
    expect(h.dataset['worldLand']).toBeUndefined();
  });

  it('the same land claimed twice: the older release keeps the newer claim', () => {
    const h = host();
    const a = claimLand(h, 'khortytsia');
    const b = claimLand(h, 'khortytsia');
    a();
    expect(h.dataset['worldLand']).toBe('khortytsia');
    b();
    expect(h.dataset['worldLand']).toBeUndefined();
  });

  it('hosts are independent', () => {
    const h1 = host();
    const h2 = host();
    const a = claimLand(h1, 'khortytsia');
    claimLand(h2, 'velykyi-luh');
    a();
    expect(h1.dataset['worldLand']).toBeUndefined();
    expect(h2.dataset['worldLand']).toBe('velykyi-luh');
  });
});
