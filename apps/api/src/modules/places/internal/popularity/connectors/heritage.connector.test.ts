import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemorySourceSnapshots } from '../../sources/testing/in-memory-source-snapshots.ts';
import { sharedOfOneRun } from '../popularity-source.ts';
import { actionOf, clientOfFake, FakeWikimedia } from '../testing/fake-wikimedia.ts';
import { startingOptionsOf, TOWN_DAY, townAnswer, townRequest } from '../testing/invented-town.ts';
import { ArticleLanguagesConnector } from './article-languages.connector.ts';
import {
  HeritageConnector,
  heritageLevelOf,
  type HeritageOptions,
  heritageOptionsSchema,
} from './heritage.connector.ts';
import { WIKIDATA_HOST, type WikidataItem } from './wikidata-items.ts';

let cache: string;
beforeEach(async () => {
  cache = await mkdtemp(join(tmpdir(), 'popularity-heritage-'));
});
afterEach(async () => {
  await rm(cache, { recursive: true, force: true });
});

function wikidataOfTown(): FakeWikimedia {
  return new FakeWikimedia().on(actionOf(WIKIDATA_HOST, { action: 'wbgetentities' }), {
    body: townAnswer('wikidata-entities.json'),
  });
}

const STARTING = heritageOptionsSchema.parse(startingOptionsOf('wikidata-heritage'));

function itemWith(claims: Readonly<Record<string, readonly string[]>>): WikidataItem {
  return { item: 'Q900000001', resolved: 'Q900000001', claims, sitelinks: [] };
}

describe('the level of heritage of an item', () => {
  it('reads the category from its position in the register code', () => {
    const level = (code: string): number | null =>
      heritageLevelOf(itemWith({ P632: [code] }), STARTING);
    expect(level('710Г000001')).toBe(5);
    expect(level('711Г000001')).toBe(4);
    expect(level('712Г000001')).toBe(3);
    expect(level('713Г000001')).toBe(2);
  });

  it('counts a part of an object, a category it does not know and a short code as listed only', () => {
    const level = (code: string): number | null =>
      heritageLevelOf(itemWith({ P632: [code] }), STARTING);
    expect(level('712Г000001_4')).toBe(1);
    expect(level('719Г000001')).toBe(1);
    expect(level('71')).toBe(1);
    expect(heritageLevelOf(itemWith({ P632: ['  '] }), STARTING)).toBeNull();
  });

  it('takes the strongest of the designations and the codes, and nothing from an unlisted item', () => {
    expect(heritageLevelOf(itemWith({ P1435: ['Q900000100'] }), STARTING)).toBe(1);
    expect(heritageLevelOf(itemWith({ P1435: ['Q9259'], P632: ['713Г000001'] }), STARTING)).toBe(5);
    expect(
      heritageLevelOf(itemWith({ P1435: ['Q900000100'], P632: ['712Г000001'] }), STARTING),
    ).toBe(3);
    expect(heritageLevelOf(itemWith({ P31: ['Q900000200'] }), STARTING)).toBeNull();
  });

  it('reads the designation alone when the configuration names no register code', () => {
    const designationOnly: HeritageOptions = { ...STARTING, registerCodes: [] };
    expect(heritageLevelOf(itemWith({ P632: ['712Г000001'] }), designationOnly)).toBeNull();
    expect(heritageLevelOf(itemWith({ P1435: ['Q9259'] }), designationOnly)).toBe(5);
  });
});

describe('the heritage connector', () => {
  it('observes the level of each Place whose item is listed, under the item it resolved to', async () => {
    const snapshots = new InMemorySourceSnapshots(cache);
    const connector = new HeritageConnector(clientOfFake(wikidataOfTown()), snapshots);

    const reading = await connector.observe(townRequest(connector.sourceId));

    expect(reading.period).toBe(TOWN_DAY);
    expect(reading.observations).toEqual([
      {
        placeId: '11',
        found: true,
        value: 3,
        record: 'Q900000001',
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '12',
        found: true,
        value: 1,
        record: 'Q900000002',
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '14',
        found: true,
        value: 4,
        record: 'Q900000005',
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '19',
        found: true,
        value: 5,
        record: 'Q900000006',
        match: 'link',
        matchScore: null,
      },
    ]);
  });

  it('keeps what it read as one document of the run, open, of the day it was read', async () => {
    const snapshots = new InMemorySourceSnapshots(cache);
    const connector = new HeritageConnector(clientOfFake(wikidataOfTown()), snapshots);

    const reading = await connector.observe(townRequest(connector.sourceId));
    const snapshot = reading.snapshot;
    if (snapshot === null) throw new Error('The reading names no snapshot.');

    expect(snapshot).toMatchObject({
      sourceId: 'wikidata-heritage',
      upstreamDate: TOWN_DAY,
      licence: 'open',
    });
    expect(snapshot.kept?.mediaType).toBe('application/json');
    const document = JSON.parse(await readFile(await snapshots.localFile(snapshot), 'utf8')) as {
      items: { item: string; resolved: string; claims: Record<string, string[]> }[];
    };
    expect(document.items.map((one) => one.item)).toEqual([
      'Q900000001',
      'Q900000002',
      'Q900000004',
      'Q900000006',
    ]);
    // Only the properties the Source reads: not the class of the item.
    expect(document.items[0]?.claims).toEqual({ P1435: ['Q900000100'], P632: ['712Г000010'] });

    // The same answers a second time are the same snapshot.
    const again = await new HeritageConnector(clientOfFake(wikidataOfTown()), snapshots).observe(
      townRequest(connector.sourceId),
    );
    expect(again.snapshot?.snapshotId).toBe(snapshot.snapshotId);
  });

  it('shares one reading of Wikidata with the article languages in one run', async () => {
    const fake = wikidataOfTown();
    const client = clientOfFake(fake);
    const snapshots = new InMemorySourceSnapshots(cache);
    const shared = sharedOfOneRun();

    const heritage = new HeritageConnector(client, snapshots);
    const languages = new ArticleLanguagesConnector(client, snapshots);
    await heritage.observe(townRequest(heritage.sourceId, { shared }));
    const reading = await languages.observe(townRequest(languages.sourceId, { shared }));

    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.userAgent).toBe('PromenadeTest/0.0 (client of a test)');
    expect(reading.observations.map((one) => [one.placeId, one.value, one.record])).toEqual([
      ['11', 3, 'Q900000001'],
      ['12', 1, 'Q900000002'],
      ['14', 0, 'Q900000005'],
      ['19', 25, 'Q900000006'],
    ]);
    expect(reading.snapshot?.sourceId).toBe('wikidata-languages');
    expect(reading.snapshot?.snapshotId).not.toBe(
      (await snapshots.latest('wikidata-heritage'))?.snapshotId,
    );
  });

  it('asks for nothing when no Place of the city names an item', async () => {
    const fake = wikidataOfTown();
    const connector = new HeritageConnector(clientOfFake(fake), new InMemorySourceSnapshots(cache));
    const reading = await connector.observe(
      townRequest(connector.sourceId, {
        places: townRequest(connector.sourceId).places.filter(
          (place) => place.wikidataItem === null,
        ),
      }),
    );
    expect(fake.requests).toHaveLength(0);
    expect(reading).toEqual({ period: TOWN_DAY, snapshot: null, observations: [] });
  });

  it('fails when Wikidata cannot be read, so that the run keeps its last values', async () => {
    const fake = new FakeWikimedia().on(actionOf(WIKIDATA_HOST, {}), { status: 500, body: 'down' });
    const connector = new HeritageConnector(clientOfFake(fake), new InMemorySourceSnapshots(cache));
    await expect(connector.observe(townRequest(connector.sourceId))).rejects.toThrow(
      'answered 500',
    );
  });

  it('refuses options it does not read', async () => {
    const connector = new HeritageConnector(
      clientOfFake(wikidataOfTown()),
      new InMemorySourceSnapshots(cache),
    );
    await expect(
      connector.observe(
        townRequest(connector.sourceId, { options: { designationProperty: 'P1435' } }),
      ),
    ).rejects.toThrow();
  });
});
