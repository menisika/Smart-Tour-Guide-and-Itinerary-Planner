import { describe, expect, it } from 'vitest';

import { SourceUnavailableError } from '../popularity-source.ts';
import { actionOf, clientOfFake, FakeWikimedia } from '../testing/fake-wikimedia.ts';
import { townAnswer } from '../testing/invented-town.ts';
import { readWikidataItems, WIKIDATA_HOST, wikipediaSitesOf } from './wikidata-items.ts';

const TOWN_ITEMS = ['Q900000001', 'Q900000002', 'Q900000003', 'Q900000004', 'Q900000006'];

function wikidataOfTown(): FakeWikimedia {
  return new FakeWikimedia().on(actionOf(WIKIDATA_HOST, { action: 'wbgetentities' }), {
    body: townAnswer('wikidata-entities.json'),
  });
}

describe('the Wikidata items of a city (ADR-0030, point 6)', () => {
  it('asks for claims and sites in one request per batch, each item once', async () => {
    const fake = wikidataOfTown();
    await readWikidataItems(clientOfFake(fake), 'a-source', [...TOWN_ITEMS, 'Q900000001']);

    expect(fake.requests).toHaveLength(1);
    const asked = fake.requests[0]?.url.searchParams;
    expect(asked?.get('props')).toBe('claims|sitelinks');
    expect(asked?.get('ids')?.split('|')).toEqual(TOWN_ITEMS);
  });

  it('keeps the values a statement holds, leaves deprecated ones out, follows a redirect and skips a missing item', async () => {
    const items = await readWikidataItems(clientOfFake(wikidataOfTown()), 'a-source', TOWN_ITEMS);

    expect([...items.keys()].sort()).toEqual([
      'Q900000001',
      'Q900000002',
      'Q900000004',
      'Q900000006',
    ]);
    expect(items.get('Q900000001')?.claims).toEqual({
      P1435: ['Q900000100'],
      P632: ['712Г000010'],
      P31: ['Q900000200'],
    });
    expect(items.get('Q900000002')?.claims).toEqual({ P632: ['713Г000110_3'] });
    expect(items.get('Q900000004')).toMatchObject({ item: 'Q900000004', resolved: 'Q900000005' });
    expect(items.has('Q900000003')).toBe(false);
  });

  it('counts the Wikipedias among the sites, not Commons, Wikivoyage or Wikiquote', async () => {
    const items = await readWikidataItems(clientOfFake(wikidataOfTown()), 'a-source', TOWN_ITEMS);
    const count = (item: string): number => {
      const found = items.get(item);
      return found === undefined ? -1 : wikipediaSitesOf(found).length;
    };
    expect(count('Q900000001')).toBe(3);
    expect(count('Q900000004')).toBe(0);
    expect(count('Q900000006')).toBe(25);
  });

  it('asks a batch again without an id Wikidata never issued, which it answers with an error alone', async () => {
    const unissued = 'Q999999999999';
    const fake = new FakeWikimedia()
      .on((url) => url.searchParams.get('ids')?.split('|').includes(unissued) === true, {
        body: {
          error: { code: 'no-such-entity', id: unissued, info: 'Could not find an entity.' },
        },
      })
      .on(actionOf(WIKIDATA_HOST, { action: 'wbgetentities' }), {
        body: townAnswer('wikidata-entities.json'),
      });

    const items = await readWikidataItems(clientOfFake(fake), 'a-source', [
      ...TOWN_ITEMS,
      unissued,
    ]);

    expect(items.has('Q900000001')).toBe(true);
    expect(items.has(unissued)).toBe(false);
    expect(fake.requests.map((one) => one.url.searchParams.get('ids')?.includes(unissued))).toEqual(
      [true, false],
    );
  });

  it('treats an error that names no id of the batch as an unavailable Source', async () => {
    const fake = new FakeWikimedia().on(actionOf(WIKIDATA_HOST, {}), {
      body: { error: { code: 'no-such-entity', info: 'Could not find an entity.' } },
    });
    await expect(
      readWikidataItems(clientOfFake(fake), 'a-source', ['Q900000001']),
    ).rejects.toBeInstanceOf(SourceUnavailableError);
    expect(fake.requests).toHaveLength(1);
  });

  it('splits many items into batches of fifty and asks for nothing when there are none', async () => {
    const fake = new FakeWikimedia().on(actionOf(WIKIDATA_HOST, {}), { body: { entities: {} } });
    const many = Array.from({ length: 120 }, (_, index) => `Q${900000101 + index}`);

    await readWikidataItems(clientOfFake(fake), 'a-source', many);
    await readWikidataItems(clientOfFake(fake), 'a-source', []);

    expect(fake.requests.map((one) => one.url.searchParams.get('ids')?.split('|').length)).toEqual([
      50, 50, 20,
    ]);
  });
});
