import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedFiles } from '../seed-format.ts';
import { readSeed, SeedFilesError } from './seed-files.ts';
import { type SeedContent, smallSeed, smallSeedWith } from './testing/small-seed.ts';

describe('reading the files of a seed', () => {
  let scratch: string;
  let folders = 0;

  beforeAll(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'promenade-seed-files-'));
  });

  afterAll(async () => {
    await rm(scratch, { recursive: true, force: true });
  });

  /** Writes the files into a folder of their own; a file whose content is a string is written as it is. */
  async function folderOf(content: Readonly<Record<string, unknown>>): Promise<string> {
    folders += 1;
    const dir = await mkdtemp(join(scratch, `seed-${folders}-`));
    for (const [name, value] of Object.entries(content)) {
      await writeFile(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
    }
    return dir;
  }

  const problemsOf = async (dir: string): Promise<readonly string[]> => {
    const refused = await readSeed(dir).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(SeedFilesError);
    return (refused as SeedFilesError).problems;
  };

  it('reads the six files into one seed', async () => {
    const seed = await readSeed(await folderOf(smallSeed()));

    expect(seed.regions.map((region) => region.regionId)).toEqual(['country-a', 'province-a1']);
    expect(seed.holidayCalendars[0]?.days).toHaveLength(2);
    expect(seed.cities.map((city) => city.cityId)).toEqual(['city-a']);
    expect(seed.areas.map((area) => area.areaId)).toEqual(['area-centre']);
    expect(seed.places.map((place) => place.key)).toEqual(['yard', 'statue', 'kiosk']);
    expect(seed.entrances.map((entrance) => entrance.territory)).toEqual(['yard']);
  });

  it('leaves out of a Place what its file leaves out, and adds nothing', async () => {
    const seed = await readSeed(await folderOf(smallSeed()));
    const [yard, , kiosk] = seed.places;

    expect(yard).not.toHaveProperty('experience');
    expect(kiosk?.experience).toBe('outside');
  });

  it('takes no notice of another file in the folder', async () => {
    const dir = await folderOf({ ...smallSeed(), 'README.md': '# Notes', 'streets.json': [] });

    expect((await readSeed(dir)).places).toHaveLength(3);
  });

  it.each(Object.keys(seedFiles))('refuses a seed without %s, and names the file', async (name) => {
    const { [name as keyof SeedContent]: _left, ...rest } = smallSeed();

    expect(await problemsOf(await folderOf(rest))).toEqual([`${name}: the file is missing`]);
  });

  it('refuses a folder that does not exist, and names every file', async () => {
    const problems = await problemsOf(join(scratch, 'no-such-folder'));

    expect(problems).toEqual(Object.keys(seedFiles).map((name) => `${name}: the file is missing`));
  });

  it('refuses a file that is not JSON', async () => {
    const problems = await problemsOf(await folderOf(smallSeedWith('areas.json', '[{ "areaId": ')));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^areas\.json: not JSON — /);
  });

  it('says where in a file the content is not what the format asks', async () => {
    const places = smallSeed()['places.json'] as Record<string, unknown>[];
    const broken = [
      places[0],
      { ...places[1], typicalVisitSeconds: -5, parentTerritoryId: null },
      { ...places[2], key: 'Not A Key' },
    ];

    const problems = await problemsOf(await folderOf(smallSeedWith('places.json', broken)));

    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/^places\.json, \[1\]\.typicalVisitSeconds: /);
    // A seed states no parent: the format has no such field.
    expect(problems[1]).toMatch(/^places\.json, \[1\]: .*parentTerritoryId/);
    expect(problems[2]).toMatch(/^places\.json, \[2\]\.key: /);
  });

  it('reports the problems of every file at once', async () => {
    const dir = await folderOf({
      ...smallSeed(),
      'regions.json': [],
      'cities.json': [
        ...(smallSeed()['cities.json'] as unknown[]),
        ...(smallSeed()['cities.json'] as unknown[]),
      ],
      'entrances.json': 'nothing',
    });

    const problems = await problemsOf(dir);

    expect(problems.map((problem) => problem.split(/[:,]/, 1)[0])).toEqual([
      'regions.json',
      'cities.json',
      'entrances.json',
    ]);
  });

  it('refuses two Places under one key', async () => {
    const places = smallSeed()['places.json'] as Record<string, unknown>[];
    const twice = [...places, { ...places[1] }];

    const problems = await problemsOf(await folderOf(smallSeedWith('places.json', twice)));

    expect(problems).toEqual(['places.json: A key names one Place.']);
  });

  it('puts the folder and the problems into the message', async () => {
    const dir = await folderOf(smallSeedWith('regions.json', []));

    await expect(readSeed(dir)).rejects.toThrow(dir);
    await expect(readSeed(dir)).rejects.toThrow('regions.json');
  });

  it('keeps the message short when a file is wrong in every row', async () => {
    const [first] = smallSeed()['places.json'] as Record<string, unknown>[];
    const many = Array.from({ length: 60 }, (_, index) => ({
      ...first,
      key: `place-${index}`,
      typicalVisitSeconds: -1,
    }));
    const dir = await folderOf(smallSeedWith('places.json', many));

    const refused = (await readSeed(dir).catch((error: unknown) => error)) as SeedFilesError;

    expect(refused.problems).toHaveLength(60);
    expect(refused.message).toContain('and 40 more');
    expect(refused.message.split('\n').length).toBeLessThan(30);
  });
});
