import { readFile, writeFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { fixedTownExtract, fixedTownExtractFile } from './testing/fixed-town-extract.ts';

/**
 * The extract of the fixed town that the double of the map Source serves in
 * the local environment (`fixtures/sources/fixed-town-extract/fixed-town.osm.pbf`)
 * is what the town's elements give, byte for byte, so that the town built in
 * the environment and the town of the tests are one.
 *
 * After a change of the elements, write it again and commit it:
 *
 *     UPDATE_FIXED_TOWN_EXTRACT=1 pnpm vitest run fixed-town-extract
 */
describe('the extract of the fixed town kept beside its elements', () => {
  it('is what the elements give, byte for byte', async () => {
    const bytes = fixedTownExtract();
    if (process.env['UPDATE_FIXED_TOWN_EXTRACT'] === '1')
      await writeFile(fixedTownExtractFile, bytes);
    expect(Buffer.from(bytes).equals(await readFile(fixedTownExtractFile))).toBe(true);
  });

  it('is written the same twice', () => {
    expect(Buffer.from(fixedTownExtract()).equals(Buffer.from(fixedTownExtract()))).toBe(true);
  });
});
