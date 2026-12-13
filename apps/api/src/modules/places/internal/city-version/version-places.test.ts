import {
  cityVersionPlacesSchema,
  type PlaceKind,
  type PlaceKindRole,
  placeKinds,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { fallbackRules1 } from './fallback-rules.ts';
import { accessOf, placeOfBase, rulesWith } from './testing/places-of-base.ts';
import {
  assembleVersionPlaces,
  isPaidEntry,
  KIND_SELECTED_BY_CURATOR,
  type PlaceOfBase,
  UnknownKindOfPlaceError,
} from './version-places.ts';

function assemble(places: readonly PlaceOfBase[], rejectedAsStops: readonly string[] = []) {
  return assembleVersionPlaces({
    kinds: placeKinds,
    places,
    rejectedAsStops: new Set(rejectedAsStops),
    rules: fallbackRules1,
  });
}

function only(one: PlaceOfBase) {
  const [place] = assemble([one]).places;
  if (place === undefined) throw new Error('The Place is not in the version.');
  return place;
}

/**
 * What the specification states of each kind (§3.2; `PLC-5`): what a Place of
 * it may be in a Route, and whether Routes leave it out unless asked. Written
 * out here a second time, so that the version is compared with the
 * specification and not with the list it was built from.
 */
const stated: Readonly<Record<string, { role: PlaceKindRole; excludedByDefault: boolean }>> = {
  sight: { role: 'stop', excludedByDefault: false },
  nature: { role: 'stop', excludedByDefault: false },
  venue: { role: 'stop', excludedByDefault: false },
  market: { role: 'stop', excludedByDefault: false },
  'memorial-plaque': { role: 'stop', excludedByDefault: true },
  lodging: { role: 'start-or-finish', excludedByDefault: false },
  entertainment: { role: 'stop', excludedByDefault: false },
  'entertainment-by-session': { role: 'near-route', excludedByDefault: false },
};

describe('each kept kind lands in the version with its stated role', () => {
  it('the specification states a role for every kind the base keeps', () => {
    expect(Object.keys(stated).sort()).toEqual(placeKinds.map((kind) => kind.kindId).sort());
  });

  it.each(placeKinds.map((kind) => [kind.kindId, kind] as const))(
    'a Place of the kind "%s"',
    (kindId, kind) => {
      const place = only(placeOfBase('7', { kindId, curatorSelected: true }));

      expect(place.kindId).toBe(kindId);
      expect({ role: place.role, excludedByDefault: place.excludedByDefault }).toEqual(
        stated[kindId],
      );
      expect(place.role).toBe(kind.role);
    },
  );

  it('lodging is the start or the finish only, and never a stop', () => {
    expect(only(placeOfBase('7', { kindId: 'lodging' })).role).toBe('start-or-finish');
  });

  it('entertainment by sessions is shown near a Route', () => {
    expect(only(placeOfBase('7', { kindId: 'entertainment-by-session' })).role).toBe('near-route');
  });

  it('a plaque is in the version, flagged as left out of Routes unless asked (PLC-5)', () => {
    const plaque = only(placeOfBase('7', { kindId: 'memorial-plaque' }));

    expect(plaque.role).toBe('stop');
    expect(plaque.excludedByDefault).toBe(true);
  });

  it('takes the role from the kinds it is handed: a kind added as data needs no code', () => {
    const added: PlaceKind = {
      kindId: 'a-kind-added-as-data',
      role: 'near-route',
      defaultExperience: 'outside',
      excludedByDefault: true,
    };
    const { places } = assembleVersionPlaces({
      kinds: [...placeKinds, added],
      places: [placeOfBase('7', { kindId: added.kindId })],
      rejectedAsStops: new Set(),
      rules: fallbackRules1,
    });

    expect(places.map((place) => [place.role, place.excludedByDefault])).toEqual([
      ['near-route', true],
    ]);
  });

  it('refuses a Place whose kind is not among the kinds read', () => {
    expect(() => assemble([placeOfBase('7', { kindId: 'no-such-kind' })])).toThrow(
      UnknownKindOfPlaceError,
    );
  });
});

describe('a version holds routable Places only', () => {
  it('leaves out a hidden Place', () => {
    expect(assemble([placeOfBase('7', { hidden: true })])).toEqual({
      places: [],
      leftOut: [{ placeId: '7', reason: 'hidden' }],
    });
  });

  it('carries a Venue no Curator has selected as a Break option only, and a selected one as a stop (PLC-6)', () => {
    const assembled = assemble([
      placeOfBase('7', { kindId: KIND_SELECTED_BY_CURATOR, curatorSelected: false }),
      placeOfBase('8', { kindId: KIND_SELECTED_BY_CURATOR, curatorSelected: true }),
    ]);

    expect(assembled.leftOut).toEqual([]);
    expect(assembled.places.map((place) => [place.placeId, place.role, place.breakOnly])).toEqual([
      ['7', 'stop', true],
      ['8', 'stop', false],
    ]);
  });

  it('asks the selection of a Venue only: every other kind is in as itself without it', () => {
    const others = placeKinds.filter((kind) => kind.kindId !== KIND_SELECTED_BY_CURATOR);
    const assembled = assemble(
      others.map((kind, index) =>
        placeOfBase(String(index + 1), { kindId: kind.kindId, curatorSelected: false }),
      ),
    );

    expect(assembled.leftOut).toEqual([]);
    expect(assembled.places).toHaveLength(others.length);
    expect(assembled.places.filter((place) => place.breakOnly)).toEqual([]);
  });

  it('leaves out a hidden Venue no Curator has selected: hidden comes first', () => {
    expect(
      assemble([
        placeOfBase('7', {
          kindId: KIND_SELECTED_BY_CURATOR,
          curatorSelected: false,
          hidden: true,
        }),
      ]).leftOut,
    ).toEqual([{ placeId: '7', reason: 'hidden' }]);
  });

  it('leaves out a nested Place that is no stop, and keeps a manual Place standing in no Territory', () => {
    const assembled = assemble(
      [
        placeOfBase('7', { manual: true, parentTerritoryId: '3' }),
        placeOfBase('8', { manual: true }),
      ],
      ['7'],
    );

    expect(assembled.leftOut).toEqual([{ placeId: '7', reason: 'nested-and-manual' }]);
    expect(assembled.places.map((place) => [place.placeId, place.manual])).toEqual([['8', true]]);
  });

  it('leaves out a Place without a name in any language', () => {
    expect(assemble([placeOfBase('7', { names: [] })]).leftOut).toEqual([
      { placeId: '7', reason: 'unnamed' },
    ]);
  });

  it('keeps a Place that is closed for a time or of unknown status, with its status', () => {
    const assembled = assemble([
      placeOfBase('7', { status: 'temporarily-closed' }),
      placeOfBase('9', { status: 'unknown' }),
    ]);

    expect(assembled.places.map((place) => place.status)).toEqual([
      'temporarily-closed',
      'unknown',
    ]);
  });

  it('leaves out a Place that is closed for good: it is never offered (§4.3)', () => {
    const assembled = assemble([
      placeOfBase('7'),
      placeOfBase('8', { status: 'permanently-closed' }),
    ]);

    expect(assembled.places.map((place) => place.placeId)).toEqual(['7']);
    expect(assembled.leftOut).toEqual([{ placeId: '8', reason: 'permanently-closed' }]);
  });

  it('keeps the order it was given, which numbers the Places in a matrix', () => {
    const assembled = assemble([
      placeOfBase('3'),
      placeOfBase('5', { hidden: true }),
      placeOfBase('11'),
      placeOfBase('20'),
    ]);

    expect(assembled.places.map((place) => place.placeId)).toEqual(['3', '11', '20']);
  });
});

describe('what a version holds of a Place', () => {
  it('its names by language, the local one first, each with its mark, and where it stands', () => {
    const place = only(
      placeOfBase('7', {
        location: { latitude: 0.1234567, longitude: 0.7654321 },
        names: [
          { locale: 'eo', name: 'Malnova ponto', origin: 'source', local: true },
          { locale: 'en', name: 'Old bridge', origin: 'transliterated', local: false },
        ],
      }),
    );

    expect(place.names).toEqual([
      { locale: 'eo', name: 'Malnova ponto', origin: 'source' },
      { locale: 'en', name: 'Old bridge', origin: 'transliterated' },
    ]);
    expect(place.location).toEqual({ latitude: 0.1234567, longitude: 0.7654321 });
  });

  it('the time a visit takes, whether it is inside, and whether its Story waits for a prompt', () => {
    const place = only(
      placeOfBase('7', { typicalVisitSeconds: 2700, experience: 'inside', manual: true }),
    );

    expect(place.visitSeconds).toBe(2700);
    expect(place.experience).toBe('inside');
    expect(place.flags.inside).toBe(true);
    expect(place.manual).toBe(true);
    expect(only(placeOfBase('8')).flags.inside).toBe(false);
  });

  it('known hours as their intervals', () => {
    const intervals = [
      { opensAt: 1_000, closesAt: 2_000 },
      { opensAt: 90_000, closesAt: 95_000 },
    ];
    const place = only(
      placeOfBase(
        '7',
        {},
        { hours: { placeId: '7', confidence: 'known', intervals, warnsOfUnknownHours: false } },
      ),
    );

    expect(place.hoursConfidence).toBe('known');
    expect(place.intervals).toEqual(intervals);
  });

  it('unknown hours inside a Territory with known ones as both: unknown, and bound', () => {
    const bound = [{ opensAt: 36_000, closesAt: 72_000 }];
    const place = only(
      placeOfBase(
        '7',
        { parentTerritoryId: '3' },
        {
          hours: {
            placeId: '7',
            confidence: 'unknown',
            intervals: bound,
            warnsOfUnknownHours: false,
          },
        },
      ),
    );

    expect(place.hoursConfidence).toBe('unknown');
    expect(place.intervals).toEqual(bound);
  });

  it('nothing that bounds a visit as null, and closed for the whole horizon as an empty list', () => {
    expect(only(placeOfBase('7')).intervals).toBeNull();
    expect(
      only(
        placeOfBase(
          '8',
          {},
          {
            hours: { placeId: '8', confidence: 'known', intervals: [], warnsOfUnknownHours: false },
          },
        ),
      ).intervals,
    ).toEqual([]);
  });

  it('its own score on a theme, and the fallback of its kind and tags on every other', () => {
    const place = only(
      placeOfBase('7', {
        tags: { tourism: 'viewpoint' },
        themeScores: [{ themeId: 'history', score: 950 }],
      }),
    );

    expect(place.themeScores).toEqual([
      { themeId: 'architecture', score: 400 },
      { themeId: 'history', score: 950 },
      { themeId: 'views', score: 1000 },
    ]);
  });

  it('the popularity value as it is, not cut to a quarter (ADR-0015, point 7)', () => {
    const assembled = assemble(
      [0, 1, 17, 4_200, 987_654].map((popularity, index) =>
        placeOfBase(String(index + 1), {}, { popularity }),
      ),
    );

    expect(assembled.places.map((place) => place.popularity)).toEqual([0, 1, 17, 4_200, 987_654]);
  });

  it('whether a Source of popularity knows it, as the composite said (ADR-0015, point 7)', () => {
    const assembled = assemble([
      placeOfBase('1', {}, { popularity: 2_500, unknownPopularity: true }),
      placeOfBase('2', {}, { popularity: 2_500, unknownPopularity: false }),
    ]);

    expect(
      assembled.places.map(({ popularity, unknownPopularity }) => ({
        popularity,
        unknownPopularity,
      })),
    ).toEqual([
      { popularity: 2_500, unknownPopularity: true },
      { popularity: 2_500, unknownPopularity: false },
    ]);
  });

  it('its category, from its tags and not from its kind (ADR-0006, point 3)', () => {
    const assembled = assemble([
      placeOfBase('1', { tags: { tourism: 'artwork', artwork_type: 'mural' } }),
      placeOfBase('2', { tags: { amenity: 'place_of_worship' } }),
      placeOfBase('3', { kindId: 'nature', tags: { leisure: 'park' } }),
      placeOfBase('4', { tags: { tourism: 'attraction' } }),
      placeOfBase('5', {
        kindId: 'memorial-plaque',
        tags: { historic: 'memorial', memorial: 'plaque' },
      }),
    ]);

    expect(assembled.places.map(({ kindId, categoryId }) => [kindId, categoryId])).toEqual([
      ['sight', 'mural'],
      ['sight', 'worship'],
      ['nature', 'garden'],
      ['sight', null],
      ['memorial-plaque', null],
    ]);
    expect(cityVersionPlacesSchema.parse(assembled.places)).toEqual(assembled.places);
  });

  it('the day it was last checked, or that it never was', () => {
    expect(only(placeOfBase('7', {}, { lastCheckedOn: '2031-01-06' })).lastCheckedOn).toBe(
      '2031-01-06',
    );
    expect(only(placeOfBase('8')).lastCheckedOn).toBeNull();
  });

  it('the flags its kind and tags raise', () => {
    const place = only(
      placeOfBase('7', { tags: { amenity: 'place_of_worship', historic: 'memorial' } }),
    );

    expect(place.flags).toEqual({
      alcohol: false,
      inside: false,
      stairs: false,
      paidEntry: false,
      religious: true,
      cemeteryOrMemorial: true,
    });
  });

  it('every Place it holds is a Place of a version as the contract writes it', () => {
    const assembled = assemble(
      placeKinds.map((kind, index) =>
        placeOfBase(String(index + 1), {
          kindId: kind.kindId,
          experience: kind.defaultExperience,
          curatorSelected: true,
          tags: { historic: 'yes', amenity: 'cafe' },
        }),
      ),
    );

    expect(cityVersionPlacesSchema.safeParse(assembled.places).error).toBeUndefined();
    expect(assembled.places).toHaveLength(placeKinds.length);
  });
});

describe('whether a visit is known to cost money', () => {
  const free = rulesWith({ price: { amountMinor: 0, currency: 'XTS' }, ticketRequired: false });
  const paid = rulesWith({ price: { amountMinor: 500, currency: 'XTS' }, ticketRequired: true });

  it('a Place that states no Access Rules is not paid: its price is not known', () => {
    expect(isPaidEntry(accessOf('7', [null]))).toBe(false);
    expect(isPaidEntry(null)).toBe(false);
  });

  it('rules that state no price and ask for no ticket are not paid either', () => {
    expect(isPaidEntry(accessOf('7', [rulesWith()]))).toBe(false);
    expect(isPaidEntry(accessOf('7', [rulesWith({ ticketRequired: false })]))).toBe(false);
  });

  it('a price above nothing is paid, and a known free entry is not', () => {
    expect(isPaidEntry(accessOf('7', [paid]))).toBe(true);
    expect(isPaidEntry(accessOf('7', [free]))).toBe(false);
  });

  it('a free Place inside a paid Territory is paid: the costs add up down the tree', () => {
    expect(isPaidEntry(accessOf('7', [free, null, paid]))).toBe(true);
    expect(isPaidEntry(accessOf('7', [null, free]))).toBe(false);
  });

  it('a ticket of a price nobody states is paid; a ticket that is known to be free is not', () => {
    expect(isPaidEntry(accessOf('7', [rulesWith({ ticketRequired: true })]))).toBe(true);
    expect(
      isPaidEntry(
        accessOf('7', [
          rulesWith({ price: { amountMinor: 0, currency: 'XTS' }, ticketRequired: true }),
        ]),
      ),
    ).toBe(false);
  });

  it('lands on the Place as its flag', () => {
    expect(
      only(placeOfBase('7', {}, { access: accessOf('7', [null, paid]) })).flags.paidEntry,
    ).toBe(true);
  });
});
