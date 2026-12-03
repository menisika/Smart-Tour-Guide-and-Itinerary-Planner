import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemorySourceSnapshots } from '../../sources/testing/in-memory-source-snapshots.ts';
import { placeOf } from '../testing/in-memory-popularity-places.ts';
import { actionOf, clientOfFake, FakeWikimedia } from '../testing/fake-wikimedia.ts';
import {
  inventedTown,
  startingOptionsOf,
  TOWN_DAY,
  townAnswer,
  townRequest,
} from '../testing/invented-town.ts';
import {
  type Listing,
  listingsOf,
  placesOfListing,
  WikivoyageConnector,
  wikivoyageOptionsSchema,
} from './wikivoyage.connector.ts';

const OPTIONS = wikivoyageOptionsSchema.parse(startingOptionsOf('wikivoyage-listings'));

let cache: string;
beforeEach(async () => {
  cache = await mkdtemp(join(tmpdir(), 'popularity-wikivoyage-'));
});
afterEach(async () => {
  await rm(cache, { recursive: true, force: true });
});

function nameIn(locale: string): string {
  const name = inventedTown().cityNames.find((one) => one.locale === locale)?.name;
  if (name === undefined) throw new Error(`The town has no name in "${locale}".`);
  return name;
}

/** The English guide of the town with its one sub-page, and no Russian article. */
function wikivoyageOfTown(): FakeWikimedia {
  const english = nameIn('en');
  return new FakeWikimedia()
    .on(actionOf('en.wikivoyage.org', { prop: 'revisions', titles: english }), {
      body: townAnswer('wikivoyage-en-guide.json'),
    })
    .on(actionOf('en.wikivoyage.org', { list: 'allpages', apprefix: `${english}/` }), {
      body: townAnswer('wikivoyage-en-sub-pages.json'),
    })
    .on(actionOf('en.wikivoyage.org', { prop: 'revisions', titles: `${english}/Old Town` }), {
      body: townAnswer('wikivoyage-en-old-town.json'),
    })
    .on(actionOf('ru.wikivoyage.org', { prop: 'revisions' }), {
      body: townAnswer('wikivoyage-ru-missing.json'),
    });
}

describe('the listings of a page of a travel guide', () => {
  it('reads the name, type, position and item of each listing, and skips a marker without a name', () => {
    const listings = listingsOf(
      {
        edition: 'en',
        title: 'A page',
        content: [
          "* {{see | name=[[First|The First]]<ref>a note</ref> | alt=''Other'' | lat=1.5 | long=-2.25 | wikidata=Q900000001 }}",
          '* {{listing | type=Do | name=Second | lat=north | lon=3 | wikidata=not an item }}',
          '* {{Marker | lat=1 | long=2 }}',
          '* {{eat | name=Third | content=Soup {{price|3}} and [[bread]].}}',
          '* {{unknown template | name=Fourth }}',
        ].join('\n'),
      },
      OPTIONS,
    );

    expect(listings).toEqual<Listing[]>([
      {
        edition: 'en',
        page: 'A page',
        type: 'see',
        name: 'The First',
        alt: 'Other',
        latitude: 1.5,
        longitude: -2.25,
        wikidata: 'Q900000001',
      },
      {
        edition: 'en',
        page: 'A page',
        type: 'do',
        name: 'Second',
        alt: '',
        latitude: null,
        longitude: 3,
        wikidata: null,
      },
      {
        edition: 'en',
        page: 'A page',
        type: 'eat',
        name: 'Third',
        alt: '',
        latitude: null,
        longitude: null,
        wikidata: null,
      },
    ]);
  });
});

describe('the Places of a listing (ADR-0030, point 7)', () => {
  const listing = (rest: Partial<Listing>): Listing => ({
    edition: 'en',
    page: 'A page',
    type: 'see',
    name: 'Old Mill',
    alt: '',
    latitude: 1,
    longitude: 2,
    wikidata: null,
    ...rest,
  });
  const at = (metresNorth: number): { latitude: number; longitude: number } => ({
    latitude: 1 + metresNorth / 111_195,
    longitude: 2,
  });

  it('takes the Places its item links, wherever they are', () => {
    const linked = placeOf('1', {
      tags: { wikidata: 'Q900000001' },
      location: at(5000),
      names: ['Else'],
    });
    expect(placesOfListing(listing({ wikidata: 'Q900000001' }), [linked], OPTIONS)).toEqual({
      places: [linked],
      match: 'link',
    });
  });

  it('takes the one Place within the strict radius whose name equals its own after normalising', () => {
    const near = placeOf('1', { location: at(30), names: ['OLD  MILL!'] });
    const far = placeOf('2', { location: at(80), names: ['Old Mill'] });
    expect(placesOfListing(listing({}), [near, far], OPTIONS).places).toEqual([near]);
    // Its alternative name matches too, and the letters the configuration folds count as one.
    const folded = placeOf('3', { location: at(10), names: ['Ёлочный парк'] });
    expect(
      placesOfListing(listing({ name: 'Something', alt: 'Елочный парк' }), [folded], OPTIONS)
        .places,
    ).toEqual([folded]);
  });

  it('takes nothing for two Places of its name, a name that is only similar, or no position', () => {
    const one = placeOf('1', { location: at(10), names: ['Old Mill'] });
    const two = placeOf('2', { location: at(20), names: ['Old Mill'] });
    expect(placesOfListing(listing({}), [one, two], OPTIONS).places).toEqual([]);
    expect(placesOfListing(listing({ name: 'Old Mills' }), [one], OPTIONS).places).toEqual([]);
    expect(placesOfListing(listing({ latitude: null }), [one], OPTIONS).places).toEqual([]);
  });
});

describe('the Wikivoyage connector', () => {
  it('observes the Places the guide of the city lists, sub-pages included, and no other', async () => {
    const connector = new WikivoyageConnector(
      clientOfFake(wikivoyageOfTown()),
      new InMemorySourceSnapshots(cache),
    );

    const reading = await connector.observe(townRequest(connector.sourceId));

    const guide = `en:${nameIn('en')}`;
    expect(reading.period).toBe(TOWN_DAY);
    expect(reading.observations).toEqual([
      {
        placeId: '11',
        found: true,
        value: 2,
        record: `${guide}#Old Mill`,
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '14',
        found: true,
        value: 2,
        record: `${guide}/Old Town#River Bridge`,
        match: 'name',
        matchScore: 1,
      },
      {
        placeId: '15',
        found: true,
        value: 2,
        record: `${guide}#Fountain of Seasons`,
        match: 'name',
        matchScore: 1,
      },
      {
        placeId: '18',
        found: true,
        value: 1,
        record: `${guide}#Blue Cup Café`,
        match: 'name',
        matchScore: 1,
      },
    ]);
  });

  it('asks only the editions the city has a name in, and nothing more of an edition without the article', async () => {
    const fake = wikivoyageOfTown();
    const connector = new WikivoyageConnector(
      clientOfFake(fake),
      new InMemorySourceSnapshots(cache),
    );

    await connector.observe(townRequest(connector.sourceId));

    expect(new Set(fake.requests.map((one) => one.url.host))).toEqual(
      new Set(['en.wikivoyage.org', 'ru.wikivoyage.org']),
    );
    expect(fake.sentWith('list', 'allpages').map((one) => one.url.host)).toEqual([
      'en.wikivoyage.org',
    ]);
    expect(fake.requests).toHaveLength(4);
    expect(fake.requests.every((one) => one.url.searchParams.get('maxlag') === '5')).toBe(true);
  });

  it('keeps the articles it read and their listings as one document of the run', async () => {
    const snapshots = new InMemorySourceSnapshots(cache);
    const connector = new WikivoyageConnector(clientOfFake(wikivoyageOfTown()), snapshots);

    const reading = await connector.observe(townRequest(connector.sourceId));
    const snapshot = reading.snapshot;
    if (snapshot === null) throw new Error('The reading names no snapshot.');

    expect(snapshot).toMatchObject({
      sourceId: 'wikivoyage-listings',
      upstreamDate: TOWN_DAY,
      licence: 'open',
    });
    const document = JSON.parse(await readFile(await snapshots.localFile(snapshot), 'utf8')) as {
      articles: { edition: string; title: string; revision: number }[];
      listings: Listing[];
    };
    expect(document.articles).toEqual([
      { edition: 'en', title: nameIn('en'), revision: 70001 },
      { edition: 'en', title: `${nameIn('en')}/Old Town`, revision: 70002 },
    ]);
    expect(document.listings).toHaveLength(9);
  });

  it('asks for nothing and keeps nothing when the city has no name in an edition it reads', async () => {
    const fake = wikivoyageOfTown();
    const connector = new WikivoyageConnector(
      clientOfFake(fake),
      new InMemorySourceSnapshots(cache),
    );

    const reading = await connector.observe(
      townRequest(connector.sourceId, { cityNames: [{ locale: 'xx', name: 'Nowhere' }] }),
    );

    expect(reading).toEqual({ period: TOWN_DAY, snapshot: null, observations: [] });
    expect(fake.requests).toHaveLength(0);
  });

  it('fails when a guide cannot be read, so that the run keeps its last values', async () => {
    const fake = new FakeWikimedia().on(actionOf('en.wikivoyage.org', {}), { status: 503 });
    const connector = new WikivoyageConnector(
      clientOfFake(fake),
      new InMemorySourceSnapshots(cache),
    );
    await expect(connector.observe(townRequest(connector.sourceId))).rejects.toThrow(
      'asked to wait',
    );
  });
});
