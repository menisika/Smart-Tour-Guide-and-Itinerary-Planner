import { describe, expect, it } from 'vitest';

import { ownWebsites, websiteOf } from './eligibility.ts';
import { inPersonList } from './in-person.ts';
import { readWebsiteHosts } from './website-data.ts';
import type { Reading, WatchedPlace } from './website-store.ts';

const hosts = await readWebsiteHosts();

describe("a website of a Place's own (ADR-0031, point 17)", () => {
  it('reads it from website, contact:website or url, with or without its scheme', () => {
    expect(websiteOf({ website: 'https://cafe.example.test/' }, hosts)).toBe(
      'https://cafe.example.test/',
    );
    expect(websiteOf({ 'contact:website': 'www.cafe.example.test' }, hosts)).toBe(
      'https://www.cafe.example.test/',
    );
    expect(websiteOf({ url: 'http://cafe.example.test/menu; http://other.test' }, hosts)).toBe(
      'http://cafe.example.test/menu',
    );
    expect(websiteOf({ website: 'not an address' }, hosts)).toBeNull();
    expect(websiteOf({ name: 'Cafe' }, hosts)).toBeNull();
  });

  it("takes no social network, map or listing service for a Place's own website", () => {
    for (const address of [
      'https://www.instagram.com/cafe.example',
      'https://vk.com/cafe',
      'https://m.facebook.com/cafe',
      'https://t.me/cafe',
      'https://www.google.com/maps/place/cafe',
      'https://yandex.by/maps/org/cafe/1',
      'https://www.tripadvisor.com/Restaurant_Review-cafe',
    ]) {
      expect(websiteOf({ website: address }, hosts)).toBeNull();
    }
  });

  it('leaves out an address several Places share: a chain or a directory', () => {
    const own = ownWebsites(
      [
        { placeId: '1', tags: { website: 'https://chain.example.test/' } },
        { placeId: '2', tags: { website: 'http://www.chain.example.test' } },
        { placeId: '3', tags: { website: 'https://chain.example.test/branch-3' } },
        { placeId: '4', tags: { website: 'https://own.example.test/' } },
      ],
      hosts,
    );

    expect([...own.keys()]).toEqual(['3', '4']);
  });
});

function place(
  placeId: string,
  options: {
    readonly confirmed?: string;
    readonly key?: boolean;
    readonly views?: number;
    readonly website?: string;
    readonly hidden?: boolean;
  } = {},
): WatchedPlace {
  return {
    placeId,
    cityId: 'city',
    kindId: 'cafe',
    names: [{ locale: 'ru', name: `Место ${placeId}`, origin: 'source', local: true }],
    tags: options.website === undefined ? {} : { website: options.website },
    keyPlace: options.key === true ? 'views' : null,
    views: options.views ?? null,
    lastConfirmedAt: options.confirmed === undefined ? null : new Date(options.confirmed),
    hidden: options.hidden ?? false,
  };
}

function gone(placeId: string): Reading {
  return {
    readingId: `r${placeId}`,
    runKey: 'run',
    placeId,
    address: 'https://gone.example.test/',
    checkedAt: new Date('2030-01-07T10:00:00Z'),
    outcome: 'gone',
    why: 'no-such-host',
    status: null,
    sha256: null,
    fragment: null,
    markupHours: null,
    namesPlace: null,
    state: 'settled',
    recordId: null,
    decidedAt: null,
    decidedBy: null,
  };
}

describe('the list of Places to check in person (ADR-0031, point 19)', () => {
  it('puts the never confirmed first, then the oldest; on one day a Key Place, then the most read, then the identifier', () => {
    const watched = [
      place('1', { confirmed: '2030-01-03T09:00:00Z' }),
      place('2', { confirmed: '2030-01-02T18:00:00Z', views: 10 }),
      place('3'),
      place('4', { confirmed: '2030-01-02T07:00:00Z', key: true }),
      place('5', { views: 500 }),
      place('6', { key: true, views: 1 }),
      place('7', { confirmed: '2030-01-02T12:00:00Z', views: 900 }),
      place('10', { confirmed: '2030-01-02T12:00:00Z', views: 900 }),
      place('8', { website: 'https://own.example.test/' }),
      place('9', { hidden: true }),
      place('11', { website: 'https://gone.example.test/', views: 3 }),
    ];

    const list = inPersonList(
      watched,
      watched.map(({ placeId, tags }) => ({ placeId, tags })),
      new Map([['11', gone('11')]]),
      hosts,
    );

    // By hand: never confirmed — 6 (Key Place), 5 (500 views), 11 (3 views), 3 (none);
    // the 2nd of January — 4 (Key Place), then 7 and 10 (900 views each, by identifier), 2 (10);
    // the 3rd — 1. 8 reads its own website; 9 is hidden.
    expect(list.map((entry) => entry.place.placeId)).toEqual([
      '6',
      '5',
      '11',
      '3',
      '4',
      '7',
      '10',
      '2',
      '1',
    ]);
    expect(list.find((entry) => entry.place.placeId === '11')?.reason).toBe('website-gone');
    expect(list.find((entry) => entry.place.placeId === '3')?.reason).toBe('no-website');
  });

  it('moves a Place a Curator confirms to the end', () => {
    const before = [
      place('1'),
      place('2', { key: true }),
      place('3', { confirmed: '2030-01-01T00:00:00Z' }),
    ];
    const everyWebsite = before.map(({ placeId, tags }) => ({ placeId, tags }));
    expect(
      inPersonList(before, everyWebsite, new Map(), hosts).map((one) => one.place.placeId),
    ).toEqual(['2', '1', '3']);

    const after = before.map((one) =>
      one.placeId === '2' ? { ...one, lastConfirmedAt: new Date('2030-01-07T10:00:00Z') } : one,
    );
    expect(
      inPersonList(after, everyWebsite, new Map(), hosts).map((one) => one.place.placeId),
    ).toEqual(['1', '3', '2']);
  });
});
