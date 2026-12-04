import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readSeed } from '../seed/seed-files.ts';
import { FilePopularityRecordings, RECORDINGS_FOLDER } from './recorded-popularity-file.ts';
import { UnusableRecordingError } from './recorded-sources.ts';
import { FIXED_TOWN_SEED_DIR } from './testing/fixed-town-recordings.ts';

describe('the recordings kept beside a seed', () => {
  const reader = new FilePopularityRecordings();
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'promenade-recordings-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  /** A seed of the fixed town in a folder of its own, with these files beside it as recordings. */
  async function seedWith(files: Readonly<Record<string, string>>): Promise<string> {
    const seed = await readSeed(FIXED_TOWN_SEED_DIR);
    const dir = join(folder, 'seed');
    await mkdir(join(dir, RECORDINGS_FOLDER), { recursive: true });
    const content: Record<string, unknown> = {
      'regions.json': seed.regions,
      'holiday-calendars.json': seed.holidayCalendars,
      'cities.json': seed.cities,
      'areas.json': seed.areas,
      'places.json': seed.places,
      'entrances.json': seed.entrances,
    };
    for (const [name, value] of Object.entries(content)) {
      await writeFile(join(dir, name), JSON.stringify(value));
    }
    for (const [name, text] of Object.entries(files)) {
      await writeFile(join(dir, RECORDINGS_FOLDER, name), text);
    }
    return dir;
  }

  it("are, for the fixed town, one recording per Source of the open base and the keys of the seed's Places", async () => {
    const { recordings, places } = await reader.read(FIXED_TOWN_SEED_DIR);
    const seed = await readSeed(FIXED_TOWN_SEED_DIR);

    expect(recordings.map((one) => one.sourceId)).toEqual([
      'osm-tags',
      'qrank',
      'wikidata-heritage',
      'wikidata-languages',
      'wikivoyage-listings',
    ]);
    expect(places.map((one) => one.key)).toEqual(seed.places.map((one) => one.key));
    expect(places.find((one) => one.key === 'town-hall')).toMatchObject({ kindId: 'sight' });
    expect(places.every((one) => one.localName !== '')).toBe(true);
  });

  it('are none for a seed with no folder of recordings', async () => {
    const dir = await seedWith({});
    await rm(join(dir, RECORDINGS_FOLDER), { recursive: true });

    expect(await reader.read(dir)).toEqual({ recordings: [], places: [] });
  });

  it('read only the JSON files of the folder', async () => {
    const dir = await seedWith({
      'qrank.json': JSON.stringify({
        about: 'a test',
        sourceId: 'qrank',
        period: '2030-01-06',
        answers: { 'town-hall': 1 },
      }),
      'README.md': 'what the folder is',
    });

    expect((await reader.read(dir)).recordings.map((one) => one.sourceId)).toEqual(['qrank']);
  });

  it('refuse a file that is no JSON, or no recording, and name it', async () => {
    const broken = await seedWith({ 'qrank.json': '{ not json' });
    await expect(reader.read(broken)).rejects.toThrow(UnusableRecordingError);
    await expect(reader.read(broken)).rejects.toThrow(/qrank\.json is not JSON/);

    await rm(join(folder, 'seed'), { recursive: true });
    const wrong = await seedWith({
      'qrank.json': JSON.stringify({ sourceId: 'qrank', answers: { 'town-hall': -1 } }),
    });
    await expect(reader.read(wrong)).rejects.toThrow(/qrank\.json does not hold a recording/);
  });
});
