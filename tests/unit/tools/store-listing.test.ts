// The store listing's texts (docs/release/listing.md, M9-12) fit Google Play's fields and keep its wording rules.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LIMITS = { Name: 30, 'Short description': 80, 'Full description': 4000 } as const;
/** Play rejects or hides a listing with these: rankings, prices, calls to install, emojis and symbols. */
const FORBIDDEN =
  /#1|\b(best|top|new|free|sale|discount|download|install)\b|найкращ|безкоштовн|знижк|завантаж|встанов|[\p{Extended_Pictographic}★☆]/iu;

const sections = readFileSync('docs/release/listing.md', 'utf8').split(/^## /m).slice(1);

describe.each(['uk', 'en'])('the listing in %s', (lang) => {
  const section = sections.find((s) => s.startsWith(`${lang}\n`)) ?? '';
  const text = (field: string): string =>
    new RegExp(`^### ${field}\\n\`\`\`text\\n([^]*?)\\n\`\`\``, 'm').exec(section)?.[1] ?? '';

  it.each(Object.entries(LIMITS))('%s is there and fits %i characters', (field, limit) => {
    expect(text(field).length).toBeGreaterThan(0);
    expect(text(field).length).toBeLessThanOrEqual(limit);
    expect(text(field)).not.toMatch(FORBIDDEN);
  });
});
