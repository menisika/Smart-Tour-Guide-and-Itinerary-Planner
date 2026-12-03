import { describe, expect, it } from 'vitest';

import { placeOf } from '../testing/in-memory-popularity-places.ts';
import { TOWN_DAY, townRequest } from '../testing/invented-town.ts';
import { OsmTagsConnector } from './osm-tags.connector.ts';

describe('the connector of the tags of the base', () => {
  it('observes the strongest tag a Place has, and nothing for a Place with none', async () => {
    const connector = new OsmTagsConnector();
    const places = [
      placeOf('1', { tags: { tourism: 'attraction', heritage: '2' } }),
      placeOf('2', { tags: { heritage: 'yes' } }),
      placeOf('3', { tags: { tourism: 'museum' } }),
      placeOf('4'),
    ];

    const reading = await connector.observe(
      townRequest(connector.sourceId, {
        places,
        options: {
          tags: [
            { key: 'tourism', value: 'attraction', level: 2 },
            { key: 'heritage', value: null, level: 1 },
          ],
        },
      }),
    );

    expect(reading).toEqual({
      period: TOWN_DAY,
      snapshot: null,
      observations: [
        {
          placeId: '1',
          found: true,
          value: 2,
          record: 'tourism=attraction',
          match: 'tag',
          matchScore: null,
        },
        {
          placeId: '2',
          found: true,
          value: 1,
          record: 'heritage=yes',
          match: 'tag',
          matchScore: null,
        },
      ],
    });
  });

  it('reads the tags and levels its options name', async () => {
    const connector = new OsmTagsConnector();
    const reading = await connector.observe(
      townRequest(connector.sourceId, {
        places: [
          placeOf('1', { tags: { tourism: 'museum' } }),
          placeOf('2', { tags: { tourism: 'attraction' } }),
        ],
        options: { tags: [{ key: 'tourism', value: 'museum', level: 3 }] },
      }),
    );
    expect(reading.observations.map((one) => [one.placeId, one.value])).toEqual([['1', 3]]);
  });

  it('observes the invented town from its tags alone', async () => {
    const connector = new OsmTagsConnector();
    const reading = await connector.observe(townRequest(connector.sourceId));
    expect(reading.observations.map((one) => [one.placeId, one.value, one.record])).toEqual([
      ['11', 1, 'tourism=attraction'],
    ]);
  });
});
