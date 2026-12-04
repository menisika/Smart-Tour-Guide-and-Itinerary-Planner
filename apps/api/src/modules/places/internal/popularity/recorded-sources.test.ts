import { describe, expect, it } from 'vitest';

import { type ObserveRequest, sharedOfOneRun } from './popularity-source.ts';
import {
  placeIdsOfKeys,
  type PopularityRecordings,
  RecordedSource,
  recordedSources,
  type SourceIdentity,
  type SourceRecording,
  UnrecordedSource,
  UnusableRecordingError,
} from './recorded-sources.ts';
import { placeOf } from './testing/in-memory-popularity-places.ts';
import { OPEN_BASE } from './testing/source-doubles.ts';

const city = [
  placeOf('11', { names: ['Hall', 'Local hall'] }),
  placeOf('12', { names: ['Tower', 'Local tower'] }),
  placeOf('13', { kindId: 'venue', names: ['Tower', 'Local tower'] }),
  placeOf('14', { names: ['Well'] }),
];

const seed: PopularityRecordings['places'] = [
  { key: 'hall', kindId: 'sight', localName: 'Local hall' },
  { key: 'tower', kindId: 'sight', localName: 'Local tower' },
  { key: 'tower-cafe', kindId: 'venue', localName: 'Local tower' },
  { key: 'well', kindId: 'sight', localName: 'Well' },
];

/** The identity of a connector of the open base, as its double declares it. */
function identity(name: string): SourceIdentity {
  const found = OPEN_BASE[name];
  if (found === undefined) throw new Error(`The open base has no connector "${name}".`);
  return found;
}

const recording = (sourceId: string, answers: SourceRecording['answers']): SourceRecording => ({
  about: 'a test',
  sourceId,
  period: '2030-01-06',
  answers,
});

function request(places = city): ObserveRequest {
  return {
    cityId: 'city-a',
    cityNames: [],
    places,
    options: {},
    day: '2030-01-07',
    shared: sharedOfOneRun(),
  };
}

describe('the key of a Place of the seed, found again in the city', () => {
  it('is the Place of the same kind that bears its local name', () => {
    expect(Object.fromEntries(placeIdsOfKeys(seed, city))).toEqual({
      hall: '11',
      tower: '12',
      'tower-cafe': '13',
      well: '14',
    });
  });

  it('fails on a key no Place answers to, and on one two Places answer to', () => {
    expect(() =>
      placeIdsOfKeys([{ key: 'gone', kindId: 'sight', localName: 'Nowhere' }], city),
    ).toThrow(/no Place of the city answers to the key "gone"/);
    expect(() =>
      placeIdsOfKeys(
        [{ key: 'tower', kindId: 'sight', localName: 'Local tower' }],
        [...city, placeOf('15', { names: ['Local tower'] })],
      ),
    ).toThrow(/2 Places of the city answer to the key "tower"/);
  });
});

describe('a Source replayed from its recording', () => {
  const placeIds = new Map([
    ['hall', '11'],
    ['tower', '12'],
    ['well', '14'],
  ]);

  it('says of each Place what the recording says of its key, as the connector would', async () => {
    const source = new RecordedSource(
      identity('qrank'),
      recording('qrank', { hall: 52_000, tower: 'not-found' }),
      placeIds,
    );

    expect(source).toMatchObject({
      sourceId: 'qrank',
      family: 'attention',
      missing: 'least-popular-where-covered',
      licence: 'open',
    });
    expect(await source.observe(request())).toEqual({
      period: '2030-01-06',
      snapshot: null,
      observations: [
        {
          placeId: '11',
          found: true,
          value: 52_000,
          record: 'recorded:hall',
          match: 'link',
          matchScore: null,
        },
        {
          placeId: '12',
          found: false,
          value: null,
          record: 'recorded:tower',
          match: 'link',
          matchScore: null,
        },
      ],
    });
  });

  it('says nothing of a Place it is not asked about', async () => {
    const source = new RecordedSource(
      identity('tags'),
      recording('osm-tags', { hall: 1, well: 1 }),
      placeIds,
    );

    const reading = await source.observe(request(city.filter((one) => one.placeId !== '11')));
    expect(reading.observations.map((one) => one.placeId)).toEqual(['14']);
  });
});

describe('every connector replaced by its recording', () => {
  const connectors = Object.values(OPEN_BASE);
  const recordings: PopularityRecordings = {
    recordings: [recording('qrank', { hall: 900 }), recording('osm-tags', { well: 1 })],
    places: seed,
  };

  it('stands one recording in for each connector, and one that cannot be read for a connector not recorded', async () => {
    const sources = recordedSources(connectors, recordings, city);

    expect(sources.map((one) => one.sourceId)).toEqual(connectors.map((one) => one.sourceId));
    const byId = new Map(sources.map((one) => [one.sourceId, one]));
    expect(byId.get('qrank')).toBeInstanceOf(RecordedSource);
    expect(byId.get('osm-tags')).toBeInstanceOf(RecordedSource);
    const heritage = byId.get('wikidata-heritage');
    expect(heritage).toBeInstanceOf(UnrecordedSource);
    await expect(heritage?.observe(request())).rejects.toThrow(/nothing is recorded of it/);
  });

  it('fails on a recording of no connector, on a Source recorded twice and on a key of no Place of the seed', () => {
    const withRecordings =
      (...list: SourceRecording[]) =>
      () =>
        recordedSources(connectors, { recordings: list, places: seed }, city);

    expect(withRecordings(recording('reviews', {}))).toThrow(UnusableRecordingError);
    expect(withRecordings(recording('reviews', {}))).toThrow(/no connector of the module/);
    expect(withRecordings(recording('qrank', {}), recording('qrank', {}))).toThrow(
      /recorded twice/,
    );
    expect(withRecordings(recording('qrank', { nowhere: 1 }))).toThrow(
      /"nowhere", which is no key of the seed/,
    );
  });

  it('looks for no Place in the city but those the recordings name', () => {
    const elsewhere = city.filter((one) => one.placeId !== '13');

    expect(() => recordedSources(connectors, recordings, elsewhere)).not.toThrow();
    expect(() =>
      recordedSources(
        connectors,
        { ...recordings, recordings: [recording('qrank', { 'tower-cafe': 1 })] },
        elsewhere,
      ),
    ).toThrow(/key "tower-cafe"/);
  });
});
