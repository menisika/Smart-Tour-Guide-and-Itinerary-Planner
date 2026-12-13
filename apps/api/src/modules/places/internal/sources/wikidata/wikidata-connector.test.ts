import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Boundary } from '@promenade/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { WikimediaClient } from '../../popularity/connectors/wikimedia-client.ts';
import type { SourceClient } from '../source-client.ts';
import type { SourceArea } from '../source-connector.ts';
import type { WikidataRecord } from '../source-records.ts';
import { SourceRuns } from '../source-runs.ts';
import { actionOf, FakeSources, ManualClock, sourceClientOf } from '../testing/fake-sources.ts';
import { InMemorySourceLedger } from '../testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from '../testing/in-memory-source-snapshots.ts';
import {
  recordedWikidata,
  toQueryService,
  TOWN_WIKIDATA_SETTINGS,
  wikidataOfTown,
} from '../testing/wikidata-of-town.ts';
import { tileQuery } from './query-service.ts';
import { WikidataConnector, WIKIDATA_INTERFACES } from './wikidata-connector.ts';

/** The fixed town: the box of its boundary, in the tile of one degree from longitude 2, latitude 1. */
const boundary: Boundary = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [2, 1.001],
        [2.012, 1.001],
        [2.012, 1.011],
        [2, 1.011],
        [2, 1.001],
      ],
    ],
  ],
};
const area: SourceArea = { areaId: 'the-town', boundary };
const TOWN_ITEMS = ['Q900000011', 'Q900000012', 'Q900000013', 'Q900000014'];

describe('the connector of Wikidata (ADR-0011, point 2; ADR-0030, point 14)', () => {
  let ledger: InMemorySourceLedger;
  let snapshots: InMemorySourceSnapshots;
  let fake: FakeSources;
  let clock: ManualClock;
  let client: SourceClient;
  let runs: SourceRuns;
  let connector: WikidataConnector;

  beforeEach(async () => {
    ledger = new InMemorySourceLedger();
    snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-wd-')));
    fake = wikidataOfTown();
    clock = new ManualClock();
    client = sourceClientOf(fake, { timeoutMs: 50 }, clock);
    runs = new SourceRuns({
      snapshots,
      ledger,
      tally: (sourceId) => client.tally(sourceId),
      now: () => new Date('2030-01-07T08:00:00Z'),
    });
    connector = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(client));
  });

  async function run() {
    const outcome = await runs.run(connector, area);
    if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
    return outcome;
  }

  it('writes a snapshot and one ledger line, with the items of the area and none beyond it', async () => {
    const outcome = await run();
    expect(outcome.records.map((one) => one.recordId)).toEqual(TOWN_ITEMS);
    const [line] = await ledger.lines();
    expect(line).toMatchObject({
      sourceId: 'wikidata',
      areaId: 'the-town',
      licence: { name: 'CC0-1.0', class: 'open' },
      state: 'succeeded',
      records: { fetched: 4, added: 4, altered: 0, removed: 0 },
      requests: { sent: 2, throttled: 0, failed: 0 },
      snapshotId: outcome.snapshot.snapshotId,
      fullCopies: [],
    });
  });

  it('gives every record its Source, CC0 and the revision it was read at', async () => {
    const { records } = await run();
    for (const record of records) {
      expect(record.sourceId).toBe('wikidata');
      expect(record.licence).toEqual({ name: 'CC0-1.0', class: 'open' });
      expect(record.retrieval.revision).toMatch(/^300[1-4]$/);
      expect(record.retrieval.address).toBe(
        `https://www.wikidata.org/wiki/Special:EntityData/${record.recordId}.json?revision=${record.retrieval.revision ?? ''}`,
      );
      expect(record.retrieval.retrievedOn).toBe('2030-01-07');
    }
  });

  it('reads labels, classes, heritage, articles and what says an item is closed', async () => {
    const byId = new Map((await run()).records.map((one) => [one.recordId, one]));
    expect(byId.get('Q900000011')).toMatchObject({
      labels: [
        { locale: 'ru', name: 'Ратуша' },
        { locale: 'en', name: 'Town Hall' },
      ],
      classes: ['Q900000201'],
      heritage: { P1435: ['Q900000100'], P632: ['900-0001'] },
      location: { latitude: 1.0052, longitude: 2.005 },
      closure: { dissolved: [], closed: [], stateOfUse: [] },
    } satisfies Partial<WikidataRecord>);
    // Commons is no Wikipedia.
    expect(byId.get('Q900000011')?.articles.map((one) => one.site)).toEqual(['enwiki', 'ruwiki']);
    expect(byId.get('Q900000013')?.closure).toEqual({
      dissolved: ['+1990-00-00T00:00:00Z'],
      closed: [],
      stateOfUse: ['Q900000300'],
    });
    // A deprecated coordinate is not where an item stands.
    expect(byId.get('Q900000014')).toMatchObject({
      location: { latitude: 1.0036, longitude: 2.01 },
      closure: { closed: ['+2029-06-01T00:00:00Z'] },
      labels: [{ locale: 'en', name: 'Planetarium' }],
    });
  });

  it('asks the query service for every item with coordinates on Earth in the tile, deprecated ones left out', async () => {
    await run();
    const [query] = fake.requests.filter((one) => toQueryService(one.url));
    const text = query?.url.searchParams.get('query') ?? '';
    expect(text).toBe(tileQuery({ west: 2, south: 1, east: 3, north: 2 }, 20_000));
    expect(text).toMatch(/wikibase:geoGlobe wd:Q2/);
    expect(text).toMatch(/DeprecatedRank/);
    expect(text).not.toMatch(/wikibase:box|wikibase:around/);
  });

  it('fetches the items fifty a request', async () => {
    const many = Array.from({ length: 120 }, (_, index) => `Q${String(900_001_000 + index)}`);
    const listing = (recordedWikidata('query-answer.json') as { results: { bindings: unknown[] } })
      .results.bindings[0] as Record<string, { value: string }>;
    const bindings = many.map((item) => ({
      ...listing,
      item: { type: 'uri', value: `http://www.wikidata.org/entity/${item}` },
    }));
    fake = new FakeSources()
      .on(toQueryService, { body: { results: { bindings } } })
      .on(actionOf('www.wikidata.org', { action: 'wbgetentities' }), { body: { entities: {} } });
    client = sourceClientOf(fake, {}, clock);
    connector = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(client));
    await runs.run(connector, area);
    const batches = fake
      .sentWith('action', 'wbgetentities')
      .map((one) => one.url.searchParams.get('ids')?.split('|').length);
    expect(batches).toEqual([50, 50, 20]);
  });

  it('asks again only for the items whose revision moved', async () => {
    await run();
    const listing = recordedWikidata('query-answer.json') as {
      results: { bindings: { item: { value: string }; rev: { value: string } }[] };
    };
    for (const row of listing.results.bindings) {
      if (row.item.value.endsWith('Q900000012')) row.rev.value = '3102';
    }
    fake = new FakeSources()
      .on(toQueryService, { body: listing })
      .on(actionOf('www.wikidata.org', { action: 'wbgetentities' }), {
        body: recordedWikidata('entities.json'),
      });
    connector = new WikidataConnector(
      TOWN_WIKIDATA_SETTINGS,
      new WikimediaClient(sourceClientOf(fake, {}, clock)),
    );
    const second = await runs.run(connector, area);
    expect(
      fake.sentWith('action', 'wbgetentities').map((one) => one.url.searchParams.get('ids')),
    ).toEqual(['Q900000012']);
    expect(second.line.records).toEqual({ fetched: 4, added: 0, altered: 0, removed: 0 });
  });

  it('asks a tile that holds more than the cap again as its four quarters', async () => {
    const bindings = (recordedWikidata('query-answer.json') as { results: { bindings: unknown[] } })
      .results.bindings;
    const settings = {
      ...TOWN_WIKIDATA_SETTINGS,
      queryService: { ...WIKIDATA_INTERFACES.queryService, tileCap: 4 },
    };
    fake = new FakeSources()
      .on(
        toQueryService,
        { body: { results: { bindings } } },
        { body: { results: { bindings: bindings.slice(0, 4) } } },
      )
      .on(actionOf('www.wikidata.org', { action: 'wbgetentities' }), {
        body: recordedWikidata('entities.json'),
      });
    connector = new WikidataConnector(
      settings,
      new WikimediaClient(sourceClientOf(fake, {}, clock)),
    );
    const outcome = await runs.run(connector, area);
    expect(outcome.state).toBe('succeeded');
    const queried = fake.requests.filter((one) => toQueryService(one.url));
    expect(queried).toHaveLength(5);
    expect(queried[1]?.url.searchParams.get('query')).toMatch(/\?lon < 2\.5000000/);
  });

  it('gives a tile up when it still holds more than the cap at the deepest cut', async () => {
    const bindings = (recordedWikidata('query-answer.json') as { results: { bindings: unknown[] } })
      .results.bindings;
    fake = new FakeSources().on(toQueryService, { body: { results: { bindings } } });
    connector = new WikidataConnector(
      {
        ...TOWN_WIKIDATA_SETTINGS,
        queryService: { ...WIKIDATA_INTERFACES.queryService, tileCap: 2, deepestSplit: 1 },
      },
      new WikimediaClient(sourceClientOf(fake, {}, clock)),
    );
    const outcome = await runs.run(connector, area);
    expect(outcome.state).toBe('failed');
    expect(outcome.line.failure).toMatch(/still holds more than 2 rows/);
  });

  it('asks a batch again without an item Wikidata never had', async () => {
    const entities = recordedWikidata('entities.json') as { entities: Record<string, unknown> };
    fake = new FakeSources().on(toQueryService, { body: recordedWikidata('query-answer.json') }).on(
      actionOf('www.wikidata.org', { action: 'wbgetentities' }),
      { body: { error: { code: 'no-such-entity', id: 'Q900000013' } } },
      {
        body: {
          entities: Object.fromEntries(
            Object.entries(entities.entities).filter(([id]) => id !== 'Q900000013'),
          ),
        },
      },
    );
    connector = new WikidataConnector(
      TOWN_WIKIDATA_SETTINGS,
      new WikimediaClient(sourceClientOf(fake, {}, clock)),
    );
    const outcome = await runs.run(connector, area);
    if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
    expect(outcome.records.map((one) => one.recordId)).toEqual([
      'Q900000011',
      'Q900000012',
      'Q900000014',
    ]);
    const asked = fake
      .sentWith('action', 'wbgetentities')
      .map((one) => one.url.searchParams.get('ids'));
    expect(asked[1]).toBe('Q900000011|Q900000012|Q900000014');
  });

  it('stays within the stated limits and waits as "retry after" says', async () => {
    fake = new FakeSources()
      .on(
        toQueryService,
        { status: 429, headers: { 'Retry-After': '9' } },
        {
          body: recordedWikidata('query-answer.json'),
        },
      )
      .on(actionOf('www.wikidata.org', { action: 'wbgetentities' }), {
        body: recordedWikidata('entities.json'),
      });
    client = sourceClientOf(fake, {}, clock);
    connector = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(client));
    const outcome = await runs.run(connector, area);
    expect(outcome.state).toBe('succeeded');
    expect(clock.waits).toEqual([9000]);
    expect(outcome.line.requests).toEqual({ sent: 3, throttled: 1, failed: 0 });
    // The query service is asked at most 30 times a minute, the Action API 100 times.
    expect(client.limitOf('wikidata-query').requestsPerMinute).toBeLessThanOrEqual(30);
    expect(client.limitOf('wikidata').requestsPerMinute).toBeLessThanOrEqual(200);
  });

  it('ends the run when the Source asks for a wait longer than a run waits, and keeps the snapshot in force', async () => {
    const first = await run();
    fake = new FakeSources().on(toQueryService, {
      status: 429,
      headers: { 'Retry-After': '3600' },
    });
    client = sourceClientOf(fake, {}, clock);
    runs = new SourceRuns({ snapshots, ledger, tally: (sourceId) => client.tally(sourceId) });
    connector = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(client));
    const outcome = await runs.run(connector, area);
    expect(outcome.state).toBe('failed');
    expect(outcome.line.failure).toMatch(/asked to wait 3600 s/);
    expect(outcome.line.requests).toEqual({ sent: 1, throttled: 1, failed: 1 });
    expect(clock.waits).toEqual([]);
    expect(fake.requests).toHaveLength(1);
    expect((await runs.inForce('wikidata', 'the-town'))?.snapshot.snapshotId).toBe(
      first.snapshot.snapshotId,
    );
  });

  it('spaces its requests by the limit of each interface', async () => {
    const twoTiles: Boundary = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [2.5, 1.5],
            [3.5, 1.5],
            [3.5, 1.6],
            [2.5, 1.6],
            [2.5, 1.5],
          ],
        ],
      ],
    };
    fake = new FakeSources().on(toQueryService, { body: { results: { bindings: [] } } });
    client = sourceClientOf(fake, {}, clock);
    connector = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(client));
    await runs.run(connector, { areaId: 'two-tiles', boundary: twoTiles });
    // Two tiles, thirty queries a minute: two seconds between them.
    expect(fake.requests).toHaveLength(2);
    expect(clock.waits).toEqual([2000]);
  });

  describe('a double that fails leaves the snapshot in force', () => {
    it.each([
      ['fails', { kind: 'fail' } as const, /could not be reached/],
      ['times out', { kind: 'time-out' } as const, /did not answer within 50 ms/],
    ])('when it %s', async (_, mode, failure) => {
      const first = await run();
      fake.behave(mode);
      const outcome = await runs.run(connector, area);
      expect(outcome.state).toBe('failed');
      expect(outcome.line.failure).toMatch(failure);
      expect(outcome.line.requests.failed).toBe(1);
      expect((await runs.inForce('wikidata', 'the-town'))?.snapshot.snapshotId).toBe(
        first.snapshot.snapshotId,
      );
    });

    it('and gives a slow one the time it is allowed', async () => {
      client = sourceClientOf(fake, { timeoutMs: 1000 }, clock);
      connector = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(client));
      fake.behave({ kind: 'slow', delayMs: 20 });
      expect((await runs.run(connector, area)).state).toBe('succeeded');
    });
  });
});
