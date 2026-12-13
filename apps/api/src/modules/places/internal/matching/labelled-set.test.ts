import { readFile, writeFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { agrees, decide, labelledSetPath, readLabelledSet } from './testing/labelled-set.ts';
import { labelledSheet } from './testing/labelled-sheet.ts';
import { defaultMatchThresholds } from './match-settings.ts';

/**
 * Matching agrees with the labelled set at the thresholds set on it (the
 * lane of S1.3-04; ADR-0030, point 13): every pair that is one Place is
 * matched, every pair that is not is left alone, and a pair whose evidence
 * leaves it to a person is at worst queued for the Curator.
 *
 * The owner's sheet beside the set is written from it; after a change of the
 * set, write it again and commit it:
 *
 *     UPDATE_LABELLED_SHEET=1 pnpm vitest run labelled-set
 */
const settings = { ...defaultMatchThresholds, classKinds: {}, notPlaceClasses: [] };

describe('the labelled set of match decisions', () => {
  const set = readLabelledSet();

  it('holds real pairs and pairs of the fixed town, every one labelled', () => {
    expect(set.pairs.some((pair) => pair.from.startsWith('research report'))).toBe(true);
    expect(set.pairs.some((pair) => pair.from === 'the fixed town')).toBe(true);
    expect(new Set(set.pairs.map((pair) => pair.id)).size).toBe(set.pairs.length);
  });

  it.each(set.pairs.map((pair) => [pair.id, pair] as const))('agrees with %s', (_id, pair) => {
    const { score, decision } = decide(pair, set, settings);
    expect({ id: pair.id, score, agrees: agrees(pair, decision) }).toEqual({
      id: pair.id,
      score,
      agrees: true,
    });
  });

  it('matches no pair that is not one Place, at the thresholds', () => {
    const wrong = set.pairs.filter(
      (pair) =>
        (pair.owner ?? pair.label) === 'different' &&
        decide(pair, set, settings).decision === 'match',
    );
    expect(wrong).toEqual([]);
  });

  it('is the sheet the owner reads, written from it', async () => {
    const sheet = labelledSheet(set, settings);
    const path = labelledSetPath.replace(/\.json$/, '.md');
    if (process.env['UPDATE_LABELLED_SHEET'] === '1') await writeFile(path, sheet);
    expect(await readFile(path, 'utf8')).toBe(sheet);
  });
});
