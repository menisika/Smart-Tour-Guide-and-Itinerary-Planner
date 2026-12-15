import type {
  ChangeRecord,
  ChangeRef,
  CityListing,
  ConsoleHistory,
  ConsoleHours,
  ConsolePlace,
  ConsolePlaceRow,
  ConsolePlaces,
  ErrorEnvelope,
} from '@promenade/contracts';

import type { IdentityClient, SignedInPerson } from '../../session/firebase-sdk.ts';

/**
 * Answers of the API for the console's tests: an invented town with
 * invented Places, shaped by the contracts the console checks every answer
 * against. No real city or Place is named here. The names a Place has in the
 * first language of the town are written in Latin letters: what matters to a
 * test is which name is shown.
 */

export const CITY_ID = 'town-a';
export const PLACE_ID = '41';
export const NEAR_ID = '42';

const at = '2026-12-01T10:00:00.000Z';

const source = (recordId: string): ChangeRef => ({
  recordId,
  origin: { kind: 'source', sourceId: 'map' },
  state: 'applied',
  at,
  sourceRecord: 'node/1001',
  licence: 'ODbL-1.0',
  checkedOn: '2026-12-01',
});
const curator: ChangeRef = {
  recordId: '900',
  origin: { kind: 'curator', curatorId: 'person-1' },
  state: 'accepted',
  at,
  sourceRecord: null,
  licence: null,
  checkedOn: '2026-12-02',
};

const square = (west: number, south: number, size: number): [number, number][][] => [
  [
    [west, south],
    [west + size, south],
    [west + size, south + size],
    [west, south + size],
    [west, south],
  ],
];

export const city: CityListing = {
  cityId: CITY_ID,
  names: [
    { locale: 'ru', name: 'Gorod A' },
    { locale: 'en', name: 'Town A' },
  ],
  regionId: 'region-a',
  timeZone: 'UTC',
  languages: ['ru', 'en'],
  boundary: { type: 'MultiPolygon', coordinates: [square(2, 1, 0.02)] },
  versionId: null,
  areas: [
    {
      areaId: 'area-a',
      names: [
        { locale: 'ru', name: 'Stary kvartal' },
        { locale: 'en', name: 'Old Quarter' },
      ],
      boundary: { type: 'MultiPolygon', coordinates: [square(2, 1, 0.01)] },
    },
  ],
};

/**
 * The Place near the first: a name with quotes of its own, in both
 * languages, so that a text that puts it in quotes nests them.
 */
export const NEAR_NAMES = { ru: 'Pekarnya «Koritsa»', en: 'The “Cinnamon” bakery' } as const;

const names = (ru: string, en: string) => [
  { locale: 'ru', name: ru, origin: 'source' as const, local: true },
  { locale: 'en', name: en, origin: 'transliterated' as const, local: false },
];

const row = (
  placeId: string,
  ru: string,
  en: string,
  more: Partial<ConsolePlaceRow> = {},
): ConsolePlaceRow => ({
  placeId,
  kindId: 'sight',
  names: names(ru, en),
  status: 'open',
  hidden: false,
  curatorSelected: false,
  areaId: 'area-a',
  location: { latitude: 1.005, longitude: 2.005 },
  isTerritory: false,
  nestedCount: 0,
  entranceCount: 0,
  flaggedNoEntrance: false,
  hours: { openingHours: 'Mo-Su 10:00-18:00', confidence: 'known' },
  views: 1200,
  keyPlace: null,
  distanceMeters: null,
  ...more,
});

export const rows: readonly ConsolePlaceRow[] = [
  row(PLACE_ID, 'Chasovaya bashnya', 'Clock Tower', { keyPlace: { how: 'views' }, views: 52_000 }),
  row('43', 'Botanicheskiy sad', 'Botanical Garden', {
    kindId: 'park',
    isTerritory: true,
    nestedCount: 3,
    entranceCount: 0,
    flaggedNoEntrance: true,
    hours: { openingHours: '24/7', confidence: 'known' },
    keyPlace: { how: 'heritage' },
    views: 21_000,
  }),
  row(NEAR_ID, NEAR_NAMES.ru, NEAR_NAMES.en, {
    kindId: 'venue',
    curatorSelected: true,
    status: 'temporarily-closed',
    hours: null,
    views: null,
    areaId: null,
  }),
  row('44', 'Solnechnye chasy', 'Sundial', {
    hours: { openingHours: 'Apr-Oct Mo-Su sunrise-sunset', confidence: 'known' },
    views: 300,
  }),
];

export const places = (only: readonly ConsolePlaceRow[] = rows): ConsolePlaces => ({
  cityId: CITY_ID,
  counts: { places: 28, territories: 4, keyPlaces: 2, territoriesWithoutEntrance: 1 },
  keyPlaces: { views: 1, heritage: 1, curator: 0, removedByCurator: 0 },
  areas: [
    {
      areaId: 'area-a',
      names: [
        { locale: 'ru', name: 'Stary kvartal' },
        { locale: 'en', name: 'Old Quarter' },
      ],
      openedToCurator: false,
    },
  ],
  kinds: [
    { kindId: 'sight', role: 'stop' },
    { kindId: 'park', role: 'stop' },
    { kindId: 'venue', role: 'stop' },
  ],
  matching: only.length,
  places: [...only],
});

export const place: ConsolePlace = {
  placeId: PLACE_ID,
  regionId: 'region-a',
  cityId: CITY_ID,
  languages: ['ru', 'en'],
  attributes: {
    'name:ru': {
      value: { name: 'Chasovaya bashnya', origin: 'source', local: true },
      setBy: source('1'),
      confirmedBy: null,
    },
    'name:en': {
      value: { name: 'Clock Tower', origin: 'transliterated', local: false },
      setBy: source('1'),
      confirmedBy: null,
    },
    kindId: { value: 'sight', setBy: source('1'), confirmedBy: null },
    experience: { value: 'outside', setBy: source('1'), confirmedBy: null },
    status: { value: 'open', setBy: source('1'), confirmedBy: source('5') },
    typicalVisitSeconds: { value: 1800, setBy: curator, confirmedBy: null },
    location: {
      value: { latitude: 1.005, longitude: 2.005 },
      setBy: source('1'),
      confirmedBy: null,
    },
    openingHours: {
      value: { openingHours: 'Mo-Su 10:00-18:00', hoursConfidence: 'known' },
      setBy: source('1'),
      confirmedBy: null,
    },
    price: { value: { amountMinor: 500, currency: 'XTS' }, setBy: curator, confirmedBy: null },
    ticketRequired: { value: true, setBy: curator, confirmedBy: null },
    keyPlace: {
      value: { how: 'views' },
      setBy: { ...curator, recordId: '901', origin: { kind: 'derived', rule: 'key-places' } },
      confirmedBy: null,
    },
  },
  isTerritory: false,
  flaggedNoEntrance: false,
  parent: null,
  nested: [],
  area: {
    areaId: 'area-a',
    names: [
      { locale: 'ru', name: 'Stary kvartal' },
      { locale: 'en', name: 'Old Quarter' },
    ],
    openedToCurator: false,
  },
  links: [
    { sourceId: 'map', recordId: 'node/1001', linkedBy: 'source' },
    { sourceId: 'map', recordId: 'node/1002', linkedBy: 'curator' },
    { sourceId: 'wikidata', recordId: 'Q900000001', linkedBy: 'source' },
  ],
  mergedInto: null,
  mergedFrom: [
    {
      place: {
        placeId: NEAR_ID,
        kindId: 'venue',
        names: names(NEAR_NAMES.ru, NEAR_NAMES.en),
        location: { latitude: 1.0055, longitude: 2.0052 },
      },
      links: [{ sourceId: 'map', recordId: 'node/1002' }],
    },
  ],
  protection: { curatorDecided: true, referred: false },
};

export const history: ConsoleHistory = {
  placeId: PLACE_ID,
  entries: [
    {
      record: {
        recordId: '903',
        placeId: NEAR_ID,
        subject: {
          kind: 'merged',
          into: PLACE_ID,
          links: [{ sourceId: 'map', recordId: 'node/1002' }],
        },
        origin: { kind: 'curator', curatorId: 'person-1' },
        evidence: { kind: 'curator', note: null },
        state: 'accepted',
        createdAt: '2026-12-03T10:00:00.000Z',
        decidedAt: '2026-12-03T10:00:00.000Z',
        decidedBy: 'person-1',
        undoes: null,
        supersededBy: null,
        runId: null,
      },
      licence: null,
      undo: { allowed: false, reason: 'not-a-change', later: null },
    },
    {
      record: {
        recordId: '900',
        placeId: PLACE_ID,
        subject: { kind: 'attribute', attribute: 'typicalVisitSeconds', from: 2700, to: 1800 },
        origin: { kind: 'curator', curatorId: 'person-1' },
        evidence: { kind: 'curator', note: null },
        state: 'accepted',
        createdAt: '2026-12-02T10:00:00.000Z',
        decidedAt: '2026-12-02T10:00:00.000Z',
        decidedBy: 'person-1',
        undoes: null,
        supersededBy: null,
        runId: null,
      },
      licence: null,
      undo: { allowed: true },
    },
    {
      record: {
        recordId: '1',
        placeId: PLACE_ID,
        subject: { kind: 'created', initial: { kindId: 'sight' }, adopted: false },
        origin: { kind: 'source', sourceId: 'map' },
        evidence: {
          kind: 'source',
          recordId: 'node/1001',
          snapshotId: null,
          revision: null,
          upstreamDate: null,
          retrievedOn: '2026-12-01',
        },
        state: 'applied',
        createdAt: at,
        decidedAt: at,
        decidedBy: null,
        undoes: null,
        supersededBy: null,
        runId: null,
      },
      licence: 'ODbL-1.0',
      undo: { allowed: false, reason: 'not-a-change', later: null },
    },
  ],
  places: [
    {
      placeId: NEAR_ID,
      kindId: 'venue',
      names: names(NEAR_NAMES.ru, NEAR_NAMES.en),
      location: { latitude: 1.0055, longitude: 2.0052 },
    },
  ],
};

export const hours: ConsoleHours = {
  placeId: PLACE_ID,
  timeZone: 'UTC',
  firstDay: '2026-12-14',
  days: 14,
  proposed: false,
  confidence: 'known',
  intervals: Array.from({ length: 14 }, (_, day) => ({
    opensAt: Date.UTC(2026, 11, 14 + day, 10) / 1000,
    closesAt: Date.UTC(2026, 11, 14 + day, 18) / 1000,
  })),
  warnsOfUnknownHours: false,
  levels: [],
};

export const refused: ErrorEnvelope = {
  error: { code: 'access.refused', message: 'needs a role' },
};

export const curatorPerson: SignedInPerson = {
  personId: 'person-1',
  name: 'Someone Long-Named',
  address: 'someone.with.a.long.address@example.test',
  claimedRoles: ['curator'],
};

/** An identity provider with one person, or nobody, signed in. */
export function identityWith(person: SignedInPerson | null): () => Promise<IdentityClient> {
  const client: IdentityClient = {
    watch: (listener) => {
      queueMicrotask(() => {
        listener(person);
      });
      return () => undefined;
    },
    signInWithGoogle: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
    token: () => Promise.resolve(person === null ? null : 'token-of-the-person'),
  };
  return () => Promise.resolve(client);
}

/** The Place near the first, as its page shows it. */
export const nearPlace: ConsolePlace = {
  ...place,
  placeId: NEAR_ID,
  attributes: {
    ...place.attributes,
    'name:ru': {
      value: { name: NEAR_NAMES.ru, origin: 'source', local: true },
      setBy: source('2'),
      confirmedBy: null,
    },
    'name:en': {
      value: { name: NEAR_NAMES.en, origin: 'transliterated', local: false },
      setBy: source('2'),
      confirmedBy: null,
    },
    kindId: { value: 'venue', setBy: source('2'), confirmedBy: null },
    location: {
      value: { latitude: 1.0055, longitude: 2.0052 },
      setBy: source('2'),
      confirmedBy: null,
    },
    keyPlace: { value: null, setBy: null, confirmedBy: null },
  },
  links: [{ sourceId: 'map', recordId: 'node/2001', linkedBy: 'source' }],
  mergedFrom: [],
  protection: { curatorDecided: false, referred: false },
};

/** The record a Curator's addition of the Place near to the Key Places writes. */
export const keyAdded: ChangeRecord = {
  recordId: '910',
  placeId: NEAR_ID,
  subject: { kind: 'attribute', attribute: 'keyPlace', from: null, to: { how: 'curator' } },
  origin: { kind: 'curator', curatorId: 'person-1' },
  evidence: { kind: 'curator', note: null },
  state: 'accepted',
  createdAt: '2026-12-04T10:00:00.000Z',
  decidedAt: '2026-12-04T10:00:00.000Z',
  decidedBy: 'person-1',
  undoes: null,
  supersededBy: null,
  runId: null,
};

/** The answers of an API that knows the town, the person's roles and the Places above. */
export function answersFor(
  roles: readonly string[],
  placesAnswer: ConsolePlaces | ErrorEnvelope = places(),
) {
  const ok = (body: unknown) => ({ status: 200, body });
  const placesStatus =
    'error' in placesAnswer ? (placesAnswer.error.code === 'access.refused' ? 403 : 500) : 200;
  return {
    '/api/compatibility': ok({ minimumClientVersion: {} }),
    '/api/console/me': roles.length === 0 ? { status: 403, body: refused } : ok({ roles }),
    '/api/cities': ok({ cities: [city] }),
    [`/api/console/cities/${CITY_ID}/places`]: { status: placesStatus, body: placesAnswer },
    [`/api/console/places/${PLACE_ID}`]: ok(place),
    [`/api/console/places/${PLACE_ID}/history`]: ok(history),
    [`/api/console/places/${PLACE_ID}/hours`]: ok(hours),
    [`/api/console/places/${NEAR_ID}`]: ok(nearPlace),
    // The Curator's addition of the Place near to the list of Key Places.
    [`/api/console/places/${NEAR_ID}/edits`]: ok({
      records: [keyAdded],
      place: {
        ...nearPlace,
        attributes: {
          ...nearPlace.attributes,
          keyPlace: {
            value: { how: 'curator' },
            setBy: { ...curator, recordId: keyAdded.recordId },
            confirmedBy: null,
          },
        },
      },
    }),
  } satisfies Record<string, { status: number; body: unknown }>;
}
