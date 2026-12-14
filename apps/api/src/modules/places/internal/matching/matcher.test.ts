import type { PlaceName } from '@promenade/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { MapRecord, WikidataRecord } from '../sources/source-records.ts';
import { classFits, type MatchInput, matchRecords, type PlaceCandidate } from './matcher.ts';
import { defaultMatchThresholds } from './match-settings.ts';

/** A point of open sea, where no city is. */
const AT = { latitude: 0.5, longitude: -30.5 };
const METRES = 1 / 111_195;

const settings = {
  ...defaultMatchThresholds,
  classKinds: { 'class-sight': ['sight'], 'class-venue': ['venue'] },
  notPlaceClasses: ['class-street'],
};

const retrieval = {
  address: 'https://source.example.test/x',
  snapshotId: null,
  upstreamDate: null,
  revision: null,
  retrievedOn: '2030-01-01',
};

function mapRecord(
  recordId: string,
  name: string | null,
  options: { north?: number; kindId?: string; item?: string | null } = {},
): MapRecord {
  const names: PlaceName[] =
    name === null ? [] : [{ locale: 'ru', name, origin: 'source', local: true }];
  return {
    type: 'map-object',
    sourceId: 'map',
    recordId,
    licence: { name: 'ODbL-1.0', class: 'open' },
    retrieval,
    kindId: options.kindId ?? 'sight',
    rule: 'historic',
    names,
    location: { latitude: AT.latitude + (options.north ?? 0) * METRES, longitude: AT.longitude },
    boundary: null,
    entrances: [],
    tags: {},
    wikidataItem: options.item ?? null,
    signals: { lifecycle: null, hoursClosed: false },
  };
}

function item(
  recordId: string,
  name: string,
  options: { north?: number; classes?: string[] } = {},
): WikidataRecord {
  return {
    type: 'wikidata-item',
    sourceId: 'wikidata',
    recordId,
    licence: { name: 'CC0-1.0', class: 'open' },
    retrieval,
    location: { latitude: AT.latitude + (options.north ?? 0) * METRES, longitude: AT.longitude },
    labels: [{ locale: 'ru', name }],
    classes: options.classes ?? [],
    heritage: {},
    articles: [],
    closure: { dissolved: [], closed: [], stateOfUse: [] },
  };
}

function place(placeId: string, name: string, north = 0, kindId = 'sight'): PlaceCandidate {
  return {
    placeId,
    kindId,
    location: { latitude: AT.latitude + north * METRES, longitude: AT.longitude },
    boundary: null,
    names: [name],
  };
}

const input = (change: Partial<MatchInput>): MatchInput => ({
  mapSourceId: 'map',
  map: [],
  wikidataSourceId: 'wikidata',
  wikidata: [],
  places: [],
  links: new Map(),
  rejected: new Set(),
  settings,
  ...change,
});

/** The plan with every new Place named by its record, so that two plans can be compared. */
function plainly(plan: ReturnType<typeof matchRecords>) {
  const target = (link: { target: { placeId: string } | { newPlace: number } }) =>
    'placeId' in link.target
      ? link.target.placeId
      : `new:${plan.newPlaces[link.target.newPlace]?.recordId ?? ''}`;
  return {
    links: plan.links.map((link) => [link.sourceId, link.recordId, target(link), link.linkedBy]),
    newPlaces: plan.newPlaces.map((record) => record.recordId).sort(),
    doubtful: plan.doubtful.map((pair) => [pair.recordId, target(pair), pair.score]),
    counts: Object.fromEntries(plan.counts),
  };
}

describe('matching the records of the Sources to Places', () => {
  it('makes a Place only of a named record, or of one its fitting item names', () => {
    const plan = matchRecords(
      input({
        map: [
          mapRecord('node/1', 'Ратуша'),
          mapRecord('node/2', null),
          mapRecord('node/3', null, { north: 400, item: 'Q3' }),
        ],
        wikidata: [item('Q3', 'Мост', { north: 400, classes: ['class-sight'] })],
      }),
    );
    expect(plan.newPlaces.map((record) => record.recordId)).toEqual(['node/1', 'node/3']);
    expect(plan.counts.get('map')).toEqual({ matched: 2, unmatched: 1 });
    // The item is linked explicitly to the Place it named.
    expect(plainly(plan).links).toContainEqual(['wikidata', 'Q3', 'new:node/3', 'explicit']);
  });

  it('keeps the Place of a record linked before, however it is renamed or moved, and a run with nothing new changes nothing', () => {
    const before = input({
      map: [mapRecord('node/1', 'Новое имя', { north: 120 })],
      places: [place('7', 'Старое имя')],
      links: new Map([['map node/1', '7']]),
    });
    const plan = matchRecords(before);
    expect(plan).toMatchObject({ links: [], newPlaces: [], doubtful: [] });
    expect(plan.counts.get('map')).toEqual({ matched: 1, unmatched: 0 });
  });

  it('adopts a Place no record is linked to — one of a seed, or one whose record was drawn again — by position and name', () => {
    const plan = matchRecords(
      input({
        map: [mapRecord('way/9', 'Крытый рынок', { north: 20 }), mapRecord('node/5', 'Ратуша')],
        places: [place('1', 'Крытый рынок'), place('2', 'Ратуша', 1)],
      }),
    );
    expect(plainly(plan).links).toEqual([
      ['map', 'node/5', '2', 'position-and-name'],
      ['map', 'way/9', '1', 'position-and-name'],
    ]);
    expect(plan.newPlaces).toEqual([]);
  });

  it('leaves a doubtful record unmatched and makes no Place of it', () => {
    const plan = matchRecords(
      input({
        map: [mapRecord('node/5', 'Бар «Беседка»', { kindId: 'venue' })],
        places: [place('1', 'Кафе «Беседка»', 5, 'venue')],
      }),
    );
    expect(plan.newPlaces).toEqual([]);
    expect(plainly(plan).doubtful).toEqual([['node/5', '1', expect.any(Number)]]);
  });

  it('links a repeat of a record to its Place: a point and the building it stands in', () => {
    const plan = matchRecords(
      input({
        map: [mapRecord('node/1', 'Музей'), mapRecord('way/1', 'Музей', { north: 10 })],
      }),
    );
    expect(plan.newPlaces.map((record) => record.recordId)).toEqual(['node/1']);
    expect(plainly(plan).links).toContainEqual(['map', 'way/1', 'new:node/1', 'repeat']);
  });

  it('accepts an explicit link only when the class fits the kind, and never matches an item that is no Place', () => {
    const plan = matchRecords(
      input({
        map: [
          mapRecord('node/1', 'Кафе', { item: 'Q1', kindId: 'venue' }),
          mapRecord('node/2', 'Мельничная', { north: 300, item: 'Q2' }),
        ],
        wikidata: [
          item('Q1', 'Сапега', { classes: ['class-sight'] }),
          item('Q2', 'Мельничная', { north: 300, classes: ['class-street'] }),
        ],
      }),
    );
    expect(plainly(plan).links.filter(([source]) => source === 'wikidata')).toEqual([]);
    expect(classFits(['unknown'], 'venue', 100, settings)).toBe(true);
    expect(classFits(['unknown'], 'venue', 900, settings)).toBe(false);
  });

  it('never matches a pair a Curator rejected', () => {
    const plan = matchRecords(
      input({
        map: [mapRecord('node/5', 'Ратуша')],
        places: [place('2', 'Ратуша')],
        rejected: new Set(['map node/5 2']),
      }),
    );
    expect(plainly(plan).newPlaces).toEqual(['node/5']);
  });

  it('does not depend on the order of its input', () => {
    const records = [
      mapRecord('node/1', 'Ратуша', { item: 'Q1' }),
      mapRecord('node/2', 'Музей истории', { north: 60 }),
      mapRecord('way/3', 'Музей истории', { north: 70 }),
      mapRecord('node/4', null, { north: 200 }),
      mapRecord('node/5', 'Крытый рынок', { north: 140 }),
    ];
    const items = [
      item('Q1', 'Ратуша', { classes: ['class-sight'] }),
      item('Q2', 'Музей истории', { north: 61 }),
      item('Q3', 'Башня', { north: 30 }),
    ];
    const places = [place('10', 'Крытый рынок', 141), place('11', 'Колодец', 500)];
    const reference = plainly(matchRecords(input({ map: records, wikidata: items, places })));
    fc.assert(
      fc.property(
        fc.shuffledSubarray(records, { minLength: records.length, maxLength: records.length }),
        fc.shuffledSubarray(items, { minLength: items.length, maxLength: items.length }),
        fc.shuffledSubarray(places, { minLength: places.length, maxLength: places.length }),
        (map, wikidata, held) => {
          expect(plainly(matchRecords(input({ map, wikidata, places: held })))).toEqual(reference);
        },
      ),
      { numRuns: 100, seed: 20261213 },
    );
  });
});
