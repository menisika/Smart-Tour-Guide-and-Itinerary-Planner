import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CityFileError } from './city-file.ts';
import { CityFiles, DEFAULT_CITY_FILES_DIR } from './city-files.ts';
import { fixedTownExtractDir } from './testing/fixed-town-extract.ts';

/**
 * The files of the cities, `apps/api/data/cities/<city>.json`: every one of
 * them is read as the job reads it, whichever cities they are, and a file
 * that is not one is refused with the reason.
 */
describe('the files of the cities', () => {
  it('each read and checked, named by the city they make', async () => {
    const names = (await readdir(DEFAULT_CITY_FILES_DIR)).filter((name) => name.endsWith('.json'));
    expect(names.length).toBeGreaterThan(0);

    for (const name of names) {
      const cityId = name.slice(0, -'.json'.length);
      const city = await new CityFiles().read(cityId);
      expect(city.cityId).toBe(cityId);
      expect(city.holidayCalendar.days.length).toBeGreaterThan(0);
      expect(city.extract.address).toMatch(/^https:\/\//);
    }
  });

  it('a file that is missing, not JSON, or of another city is refused with the reason', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-cities-'));
    const town = await readFile(join(fixedTownExtractDir, 'city.json'), 'utf8');
    const { cityId } = JSON.parse(town) as { cityId: string };
    await writeFile(join(dir, `${cityId}.json`), town);
    await writeFile(join(dir, 'not-json.json'), '{');
    await writeFile(join(dir, 'other-city.json'), town);
    const files = new CityFiles(dir);

    await expect(files.read(cityId)).resolves.toMatchObject({ cityId });
    await expect(files.read('nowhere')).rejects.toThrow(/there is no file of the city "nowhere"/);
    await expect(files.read('not-json')).rejects.toThrow(/not JSON/);
    await expect(files.read('other-city')).rejects.toThrow(
      `it is the file of "${cityId}", not of "other-city"`,
    );
    await expect(files.read('../escape')).rejects.toThrow(CityFileError);
  });
});
