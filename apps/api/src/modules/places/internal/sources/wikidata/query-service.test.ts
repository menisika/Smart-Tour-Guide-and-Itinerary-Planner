import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Boundary } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { FakeSources, sourceClientOf } from '../testing/fake-sources.ts';
import { toQueryService } from '../testing/wikidata-of-town.ts';
import { itemsInArea, tileQuery } from './query-service.ts';
import { WIKIDATA_INTERFACES } from './wikidata-connector.ts';

/**
 * The query service as it answered once, for real (`fixtures/sources/wikidata/
 * query-next-answer.json`): the query is the one the connector sends, and the
 * service gives the revision of every item — which is what lets a later run
 * fetch only the items that moved.
 */
const recorded = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../../../../../fixtures/sources/wikidata/query-next-answer.json'),
    'utf8',
  ),
) as {
  readonly endpoint: string;
  readonly box: { west: number; south: number; east: number; north: number };
  readonly query: string;
  readonly answer: { results: { bindings: { rev?: { value: string } }[] } };
};

describe('the query service of Wikidata, as it answered', () => {
  it('was asked the query the connector sends, at the endpoint the connector asks by default', () => {
    expect(recorded.query).toBe(tileQuery(recorded.box, WIKIDATA_INTERFACES.queryService.tileCap));
    expect(recorded.endpoint).toBe(WIKIDATA_INTERFACES.queryService.endpoint);
  });

  it('gives a revision for every item it lists', async () => {
    const { bindings } = recorded.answer.results;
    expect(bindings.length).toBeGreaterThan(0);
    expect(bindings.every((row) => /^[1-9]\d*$/.test(row.rev?.value ?? ''))).toBe(true);

    const { west, south, east, north } = recorded.box;
    const boundary: Boundary = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
          ],
        ],
      ],
    };
    const fake = new FakeSources().on(toQueryService, { body: recorded.answer });
    const items = await itemsInArea(
      sourceClientOf(fake),
      'wikidata',
      { ...WIKIDATA_INTERFACES.queryService, tileDegrees: 0.01 },
      boundary,
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((one) => one.revision !== '')).toBe(true);
  });
});
