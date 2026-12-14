import type {
  ConsoleCheckRuns,
  ConsoleFreshnessChecks,
  ConsoleSources,
  ConsoleWebsites,
  ListedPlace,
} from '@promenade/contracts';

import { CITY_ID } from '../../testing/console-answers.ts';

/**
 * Answers of the API for the tests of the page of Sources: the Sources of an
 * invented town with their ledger, its doubtful matches, the Freshness
 * Checks with their runs, what the website check found and the Places to
 * check in person — shaped by the contracts the console checks every answer
 * against. No real city or Place is named here.
 */

const names = (ru: string, en: string) => [
  { locale: 'ru', name: ru, origin: 'source' as const, local: true },
  { locale: 'en', name: en, origin: 'transliterated' as const, local: false },
];

const listed = (placeId: string, ru: string, en: string, kindId = 'venue'): ListedPlace => ({
  placeId,
  kindId,
  names: names(ru, en),
  keyPlace: null,
  views: null,
});

export const sources: ConsoleSources = {
  cityId: CITY_ID,
  sources: [
    {
      sourceId: 'map',
      role: 'map',
      checkId: 'map',
      licence: 'ODbL-1.0',
      scope: 'country',
      lastRun: {
        at: '2026-11-22T03:10:00.000Z',
        state: 'succeeded',
        records: 44_641,
        unanswered: 0,
      },
      matching: { kind: 'base' },
    },
    {
      sourceId: 'wikidata',
      role: 'wikidata',
      checkId: 'wikidata',
      licence: 'CC0-1.0',
      scope: 'city',
      lastRun: { at: '2026-11-24T03:10:00.000Z', state: 'succeeded', records: 2514, unanswered: 0 },
      matching: { kind: 'share', perMille: 480 },
    },
    {
      sourceId: 'qrank',
      role: 'popularity',
      checkId: 'popularity',
      licence: 'CC0-1.0',
      scope: 'city',
      lastRun: { at: '2026-11-24T03:20:00.000Z', state: 'succeeded', records: 461, unanswered: 0 },
      matching: { kind: 'by-link' },
    },
    {
      sourceId: 'websites',
      role: 'websites',
      checkId: 'website',
      licence: null,
      scope: 'city',
      lastRun: { at: '2026-11-24T05:00:00.000Z', state: 'succeeded', records: 38, unanswered: 2 },
      matching: { kind: 'by-address' },
    },
  ],
  coverage: {
    country: {
      id: 'region-a',
      names: [
        { locale: 'ru', name: 'Strana A' },
        { locale: 'en', name: 'Country A' },
      ],
      places: 44_641,
      unreviewed: 41_020,
    },
    region: {
      id: 'region-a-north',
      names: [
        { locale: 'ru', name: 'Severny kray' },
        { locale: 'en', name: 'Northern Province' },
      ],
      places: 6_120,
      unreviewed: 5_404,
    },
    city: {
      id: CITY_ID,
      names: [
        { locale: 'ru', name: 'Gorod A' },
        { locale: 'en', name: 'Town A' },
      ],
      places: 2_514,
      unreviewed: 1_816,
    },
  },
  doubtful: {
    unlinked: 1316,
    decided: 85,
    pairs: [
      {
        sourceId: 'wikidata',
        sourceRole: 'wikidata',
        recordId: 'Q900000301',
        record: {
          names: ['Palats Ratushny'],
          classes: ['Q900000201'],
          location: { latitude: 1.0052, longitude: 2.0048 },
        },
        place: {
          placeId: '71',
          kindId: 'venue',
          names: names('Kafe «Palats»', 'Café Palace'),
          location: { latitude: 1.0056, longitude: 2.0049 },
          mapRecord: 'node/3862667450',
        },
        distanceMeters: 53,
        score: 640,
        nameScore: 750,
        areaId: 'area-a',
        createdAt: '2026-11-22T03:10:00.000Z',
      },
      {
        sourceId: 'wikidata',
        sourceRole: 'wikidata',
        recordId: 'Q900000302',
        record: { names: ['Budynak byloy shkoly'], classes: ['Q900000202'], location: null },
        place: {
          placeId: '72',
          kindId: 'memorial-plaque',
          names: names('Doska na zdanii byvshey shkoly', 'Plaque on the former school'),
          location: { latitude: 1.0042, longitude: 2.0061 },
          mapRecord: 'node/9812258818',
        },
        distanceMeters: 36,
        score: 700,
        nameScore: 880,
        areaId: 'area-a',
        createdAt: '2026-11-22T03:10:00.000Z',
      },
    ],
  },
};

export const checks: ConsoleFreshnessChecks = {
  checks: [
    {
      checkId: 'map',
      everyDays: 7,
      enabled: true,
      lastRunAt: '2026-11-22T03:10:00.000Z',
      nextRunAt: '2026-11-29T03:10:00.000Z',
      lastOutcome: 'succeeded',
      lastFailure: null,
      found: { kind: 'changes', count: 324 },
    },
    {
      checkId: 'wikidata',
      everyDays: 7,
      enabled: true,
      lastRunAt: '2026-11-24T03:10:00.000Z',
      nextRunAt: '2026-12-01T03:10:00.000Z',
      lastOutcome: 'succeeded',
      lastFailure: null,
      found: { kind: 'nothing-new' },
    },
    {
      checkId: 'popularity',
      everyDays: 30,
      enabled: true,
      lastRunAt: '2026-11-24T03:20:00.000Z',
      nextRunAt: '2026-12-24T03:20:00.000Z',
      lastOutcome: 'succeeded',
      lastFailure: null,
      found: { kind: 'nothing-new' },
    },
    {
      checkId: 'website',
      everyDays: 91,
      enabled: false,
      lastRunAt: '2026-11-24T05:00:00.000Z',
      nextRunAt: '2027-02-23T05:00:00.000Z',
      lastOutcome: 'succeeded',
      lastFailure: null,
      found: { kind: 'answering', perMille: 629 },
    },
  ],
};

export const mapRuns: ConsoleCheckRuns = {
  checkId: 'map',
  runs: [
    {
      runId: '44',
      at: '2026-11-29T03:10:00.000Z',
      read: 44_702,
      proposed: 0,
      applied: 0,
      outcome: 'held',
    },
    {
      runId: '41',
      at: '2026-11-22T03:10:00.000Z',
      read: 44_641,
      proposed: 324,
      applied: 0,
      outcome: 'succeeded',
    },
    {
      runId: '38',
      at: '2026-11-15T03:10:00.000Z',
      read: 44_598,
      proposed: 71,
      applied: 52,
      outcome: 'succeeded',
    },
    {
      runId: '35',
      at: '2026-11-08T03:10:00.000Z',
      read: null,
      proposed: 0,
      applied: 0,
      outcome: 'failed',
    },
  ],
};

export const READING_ID = '501';

export const websites: ConsoleWebsites = {
  cityId: CITY_ID,
  figures: { read: 38, answering: 629, notAnswering: 211, hoursInMarkup: 85, hoursInText: 401 },
  fragments: [
    {
      readingId: READING_ID,
      place: listed('81', 'Galereya «Labirint»', 'Labyrinth Gallery', 'sight'),
      address: 'https://labyrinth.example.test/about',
      checkedAt: '2026-11-24T05:00:00.000Z',
      sha256: '9f2c11111111111111111111111111111111111111111111111111111111a41e',
      fragment: 'Open: Mon–Fri 10:00–21:00, Sat–Sun 10:00–18:00',
      markupHours: null,
      current: {
        openingHours: 'Mo-Fr:10:00-21:00,St-Su:10:00-18:00',
        setBy: {
          recordId: '1201',
          origin: { kind: 'source', sourceId: 'map' },
          state: 'applied',
          at: '2026-11-22T03:10:00.000Z',
          sourceRecord: 'node/4521584904',
          licence: 'ODbL-1.0',
          checkedOn: '2026-11-22',
        },
        readable: false,
      },
    },
    {
      readingId: '502',
      place: listed('82', 'Usadba nad prudom', 'Manor by the Pond', 'sight'),
      address: 'https://manor.example.test/',
      checkedAt: '2026-11-24T05:01:00.000Z',
      sha256: '1a2b22222222222222222222222222222222222222222222222222222222c3d4',
      fragment: 'Open daily 9:00 to 17:00',
      markupHours: 'Mo-Su 09:00-17:00',
      current: { openingHours: null, setBy: null, readable: false },
    },
  ],
  inPerson: [
    {
      place: listed('91', 'Kafe «Yummi»', 'Yummy Café'),
      reason: 'website-gone',
      lastConfirmedAt: null,
    },
    {
      place: listed('92', 'Sushi u reki', 'Sushi by the River'),
      reason: 'no-website',
      lastConfirmedAt: null,
    },
    {
      place: listed('93', 'Cheburechnaya', 'The Pastry Shop'),
      reason: 'no-website',
      lastConfirmedAt: '2025-01-27T10:00:00.000Z',
    },
  ],
};

/** The answers of the page of Sources, by path. */
export function sourcesAnswers() {
  const ok = (body: unknown) => ({ status: 200, body });
  return {
    [`/api/console/cities/${CITY_ID}/sources`]: ok(sources),
    '/api/console/freshness-checks': ok(checks),
    '/api/console/freshness-checks/map/runs': ok(mapRuns),
    '/api/console/freshness-checks/website/runs': ok({ checkId: 'website', runs: [] }),
    [`/api/console/cities/${CITY_ID}/websites`]: ok(websites),
    '/api/console/freshness-checks/website': ok({ ...checks.checks[3], enabled: true }),
    '/api/console/freshness-checks/map/start': {
      status: 202,
      body: { checkId: 'map', launch: { launchId: 'launch-2', launched: true } },
    },
    '/api/console/doubtful-matches/decide': ok({ decided: true }),
    [`/api/console/website-readings/${READING_ID}/hours`]: ok({
      readingId: READING_ID,
      state: 'entered',
      records: [],
    }),
    '/api/console/places/91/confirm': ok({
      place: {
        placeId: '91',
        kindId: 'venue',
        names: names('Kafe «Yummi»', 'Yummy Café'),
        location: { latitude: 1.005, longitude: 2.005 },
      },
      records: [],
    }),
  };
}
