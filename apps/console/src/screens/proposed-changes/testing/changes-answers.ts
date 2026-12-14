import type {
  AppliedChange,
  ChangeRecord,
  ConsoleChange,
  ConsoleChanges,
  ConsoleHeldRun,
  ConsoleHistory,
  HeldRun,
  QueueChange,
  QueuePlace,
} from '@promenade/contracts';

import { CITY_ID } from '../../testing/console-answers.ts';

/**
 * Answers of the API for the tests of the queue of Proposed Changes: an
 * invented town with invented Places, its held run of the map, its groups of
 * changes and what was applied without a person, shaped by the contracts the
 * console checks every answer against. No real city or Place is named here.
 */

const names = (ru: string, en: string) => [
  { locale: 'ru', name: ru, origin: 'source' as const, local: true },
  { locale: 'en', name: en, origin: 'transliterated' as const, local: false },
];

const place = (
  placeId: string,
  ru: string,
  en: string,
  kindId: string,
  more: Partial<QueuePlace> = {},
): QueuePlace => ({
  placeId,
  kindId,
  names: names(ru, en),
  keyPlace: null,
  views: null,
  areaId: 'area-a',
  ...more,
});

export const PLACES = {
  crafts: place('61', 'Dom remyosel', 'House of Crafts', 'sight', {
    keyPlace: { how: 'views' },
    views: 41_200,
  }),
  diner: place('62', 'Stolovaya «Kolos»', 'The “Ear of Wheat” canteen', 'venue', { views: 830 }),
  meeting: place('63', 'Kafe «Vstrecha»', 'Café Meeting', 'venue'),
  cottage: place('64', 'Domik pryanika', 'Gingerbread Cottage', 'venue'),
  doner: place('65', 'Shaurma u mosta', 'Kebab by the Bridge', 'venue'),
  bakery: place('66', 'Pekarnya «Koritsa»', 'The “Cinnamon” bakery', 'venue'),
} as const;

const mapEvidence = (recordId: string, retrievedOn = '2026-11-22') =>
  ({
    kind: 'source',
    recordId,
    snapshotId: 'snapshot-41',
    revision: null,
    upstreamDate: '2026-11-21',
    retrievedOn,
  }) as const;

const record = (
  recordId: string,
  placeId: string,
  subject: ChangeRecord['subject'],
  more: Partial<ChangeRecord> = {},
): ChangeRecord => ({
  recordId,
  placeId,
  subject,
  origin: { kind: 'source', sourceId: 'map' },
  evidence: mapEvidence('node/7001'),
  state: 'proposed',
  createdAt: '2026-11-22T08:00:00.000Z',
  decidedAt: null,
  decidedBy: null,
  undoes: null,
  supersededBy: null,
  runId: '41',
  ...more,
});

const hours = (openingHours: string) => ({ openingHours, hoursConfidence: 'known' as const });

export const CLOSURE_ID = '1001';
export const HOURS_ID = '1003';
export const REFUSED_ID = '1010';
export const HELD_ID = '7';

export const closure = record(
  CLOSURE_ID,
  PLACES.crafts.placeId,
  { kind: 'closed', from: 'open', to: 'permanently-closed' },
  { evidence: mapEvidence('node/7001'), createdAt: '2026-10-21T08:00:00.000Z' },
);

const changes = {
  closure: {
    record: closure,
    current: 'open',
    sort: 'closure',
    waiting: 'opened-area',
    licence: 'ODbL-1.0',
  },
  temporary: {
    record: record(
      '1002',
      PLACES.diner.placeId,
      { kind: 'closed', from: 'open', to: 'temporarily-closed' },
      { evidence: mapEvidence('node/7002'), createdAt: '2026-10-30T08:00:00.000Z' },
    ),
    current: 'open',
    sort: 'closure',
    waiting: 'protected-place',
    licence: 'ODbL-1.0',
  },
  meeting: {
    record: record(
      HOURS_ID,
      PLACES.meeting.placeId,
      {
        kind: 'attribute',
        attribute: 'openingHours',
        from: hours('Mo-Fr 11:00-15:00'),
        to: hours('Mo-Fr 11:00-16:00; Sa 12:00-16:00'),
      },
      { evidence: mapEvidence('node/7003'), createdAt: '2026-11-07T08:00:00.000Z' },
    ),
    current: hours('Mo-Fr 11:00-15:00'),
    sort: 'hours',
    waiting: 'set-by-curator',
    licence: 'ODbL-1.0',
  },
  cottage: {
    record: record(
      '1004',
      PLACES.cottage.placeId,
      {
        kind: 'attribute',
        attribute: 'openingHours',
        from: hours('11:00-23:00'),
        to: hours('10:00-22:00'),
      },
      { evidence: mapEvidence('node/7004'), createdAt: '2026-10-30T08:00:00.000Z' },
    ),
    current: hours('11:00-23:00'),
    sort: 'hours',
    waiting: 'set-by-curator',
    licence: 'ODbL-1.0',
  },
} satisfies Record<string, QueueChange>;

export const heldRun: HeldRun = {
  heldRunId: HELD_ID,
  regionId: 'region-a',
  checkId: 'map',
  sourceIds: ['map', 'wikidata'],
  heldAt: '2026-11-29T03:10:00.000Z',
  state: 'held',
  closures: { would: 41, limit: 20 },
  area: {
    areaId: 'area-a',
    names: [
      { locale: 'ru', name: 'Stary kvartal' },
      { locale: 'en', name: 'Old Quarter' },
    ],
    places: 196,
    changed: 41,
    perMille: 209,
    limitPerMille: 50,
    minimumPlaces: 10,
  },
  over: { closures: true, share: true },
  would: { closures: 41, kinds: 17, moves: 9, hours: 212, names: 388, other: 6, created: 0 },
  decidedAt: null,
  decidedBy: null,
};

const applied = (
  recordId: string,
  queuePlace: QueuePlace,
  to: string,
  createdAt: string,
): AppliedChange => ({
  record: record(
    recordId,
    queuePlace.placeId,
    { kind: 'attribute', attribute: 'openingHours', from: null, to: hours(to) },
    { state: 'applied', createdAt, decidedAt: null, evidence: mapEvidence(`node/${recordId}`) },
  ),
  place: queuePlace,
  sort: 'hours',
  reason: 'filled-empty',
  licence: 'ODbL-1.0',
});

export const appliedChanges: readonly AppliedChange[] = [
  applied('1005', PLACES.doner, 'Mo-Su 10:00-23:00', '2026-11-07T09:00:00.000Z'),
  applied('1006', PLACES.bakery, 'Mo-Th 08:00-20:00', '2026-11-09T09:00:00.000Z'),
];

const areas = [
  {
    areaId: 'area-a',
    names: [
      { locale: 'ru', name: 'Stary kvartal' },
      { locale: 'en', name: 'Old Quarter' },
    ],
    openedToCurator: true,
  },
];

const kinds = [
  { kindId: 'sight', role: 'stop' as const },
  { kindId: 'venue', role: 'stop' as const },
];

/** The queue as the usual drawing has it: a held run, closures, a low-risk group of hours, what was applied. */
export const queue: ConsoleChanges = {
  cityId: CITY_ID,
  figures: {
    waiting: 4,
    held: 1,
    appliedUnreviewed: 2,
    significant30Days: 324,
    typicalWeek: 78,
    worstWeek: 87,
  },
  heldRuns: [heldRun],
  groups: [
    {
      groupId: '41:closure',
      sort: 'closure',
      run: { runId: '41', sourceId: 'map', checkId: 'map', at: '2026-11-22T04:00:00.000Z' },
      lowRisk: false,
      places: [
        { place: PLACES.crafts, changes: [changes.closure] },
        { place: PLACES.diner, changes: [changes.temporary] },
      ],
    },
    {
      groupId: '41:hours',
      sort: 'hours',
      run: { runId: '41', sourceId: 'map', checkId: 'map', at: '2026-11-22T04:00:00.000Z' },
      lowRisk: true,
      places: [
        { place: PLACES.meeting, changes: [changes.meeting] },
        { place: PLACES.cottage, changes: [changes.cottage] },
      ],
    },
  ],
  applied: [...appliedChanges],
  areas,
  kinds,
  nextMapCheckAt: '2026-11-29T04:00:00.000Z',
};

/** The same queue with nothing waiting: only what was applied without a person. */
export const emptyQueue: ConsoleChanges = {
  ...queue,
  figures: { ...queue.figures, waiting: 0, held: 0 },
  heldRuns: [],
  groups: [],
};

/** The closure of the usual drawing in detail. */
export const closureDetail: ConsoleChange = {
  change: {
    record: closure,
    current: 'open',
    sort: 'closure',
    waiting: 'opened-area',
    applied: null,
    licence: 'ODbL-1.0',
  },
  place: PLACES.crafts,
  others: [],
  undo: null,
};

/** The hours of the low-risk group in detail, with another Source proposing something else. */
export const hoursDetail: ConsoleChange = {
  change: { ...changes.meeting, waiting: 'set-by-curator', applied: null },
  place: PLACES.meeting,
  others: [
    {
      record: record(
        '1007',
        PLACES.meeting.placeId,
        {
          kind: 'attribute',
          attribute: 'openingHours',
          from: hours('Mo-Fr 11:00-15:00'),
          to: hours('Mo-Fr 10:00-15:00'),
        },
        {
          origin: { kind: 'freshness-check', checkId: 'website' },
          evidence: {
            kind: 'freshness-check',
            address: 'https://meeting.example.test/',
            checkedAt: '2026-11-24T06:00:00.000Z',
            sha256: '9f2c00000000000000000000000000000000000000000000000000000000a41e',
            fragment: 'Mon–Fri 10:00–15:00',
          },
          runId: null,
        },
      ),
      current: hours('Mo-Fr 11:00-15:00'),
      sort: 'hours',
      waiting: 'read-from-page',
      licence: null,
    },
  ],
  undo: null,
};

/** An accepted change whose undo is refused: a later record changed the same attribute (`--refused`). */
export const refusedDetail: ConsoleChange = {
  change: {
    record: record(
      REFUSED_ID,
      PLACES.cottage.placeId,
      {
        kind: 'attribute',
        attribute: 'openingHours',
        from: hours('11:00-23:00'),
        to: hours('10:00-22:00'),
      },
      {
        state: 'accepted',
        createdAt: '2026-10-30T08:00:00.000Z',
        decidedAt: '2026-11-08T08:00:00.000Z',
        decidedBy: 'person-2',
      },
    ),
    current: hours('Mo-Su 10:00-22:00'),
    sort: 'hours',
    waiting: null,
    applied: null,
    licence: 'ODbL-1.0',
  },
  place: PLACES.cottage,
  others: [],
  undo: {
    allowed: false,
    reason: 'changed-since',
    later: { recordId: '1011', at: '2026-11-20T10:00:00.000Z' },
  },
};

export const APPLIED_ID = '1005';

/** A change applied without a person, in detail: it can be undone. */
export const appliedDetail: ConsoleChange = {
  change: {
    record: appliedChanges[0]?.record ?? closure,
    current: hours('Mo-Su 10:00-23:00'),
    sort: 'hours',
    waiting: null,
    applied: 'filled-empty',
    licence: 'ODbL-1.0',
  },
  place: PLACES.doner,
  others: [],
  undo: { allowed: true },
};

/** The held run of the map in detail, with the runs of its Sources before it. */
export const heldDetail: ConsoleHeldRun = {
  run: heldRun,
  history: [
    {
      runId: '44',
      sourceId: 'map',
      at: '2026-11-29T03:10:00.000Z',
      read: 44_702,
      proposed: 0,
      applied: 0,
      outcome: 'held',
    },
    {
      runId: '41',
      sourceId: 'map',
      at: '2026-11-22T03:10:00.000Z',
      read: 44_641,
      proposed: 324,
      applied: 0,
      outcome: 'passed',
    },
    {
      runId: '38',
      sourceId: 'map',
      at: '2026-11-15T03:10:00.000Z',
      read: 44_598,
      proposed: 71,
      applied: 52,
      outcome: 'passed',
    },
    {
      runId: '35',
      sourceId: 'map',
      at: '2026-11-08T03:10:00.000Z',
      read: null,
      proposed: 0,
      applied: 0,
      outcome: 'failed',
    },
  ],
};

/** The history of a Place of the queue: created, then the change proposed. */
export function historyOf(placeId: string, proposed: ChangeRecord): ConsoleHistory {
  return {
    placeId,
    entries: [
      {
        record: record(
          `${placeId}0`,
          placeId,
          { kind: 'created', initial: { status: 'open' }, adopted: false },
          { state: 'applied', createdAt: '2026-10-01T08:00:00.000Z', runId: '1' },
        ),
        licence: 'ODbL-1.0',
        undo: { allowed: false, reason: 'not-a-change', later: null },
      },
      ...(proposed.state === 'accepted'
        ? [
            {
              record: proposed,
              licence: 'ODbL-1.0',
              undo: {
                allowed: false as const,
                reason: 'changed-since' as const,
                later: { recordId: '1011', at: '2026-11-20T10:00:00.000Z' },
              },
            },
            {
              record: record(
                '1011',
                placeId,
                {
                  kind: 'attribute',
                  attribute: 'openingHours',
                  from: hours('10:00-22:00'),
                  to: hours('Mo-Su 10:00-22:00'),
                },
                {
                  origin: { kind: 'curator', curatorId: 'person-2' },
                  evidence: { kind: 'curator', note: null },
                  state: 'accepted',
                  createdAt: '2026-11-20T10:00:00.000Z',
                  decidedAt: '2026-11-20T10:00:00.000Z',
                  decidedBy: 'person-2',
                  runId: null,
                },
              ),
              licence: null,
              undo: { allowed: true as const },
            },
          ]
        : [
            {
              record: proposed,
              licence: 'ODbL-1.0',
              undo:
                proposed.state === 'applied'
                  ? { allowed: true as const }
                  : { allowed: false as const, reason: 'not-applied' as const, later: null },
            },
          ]),
    ],
    places: [],
  };
}

/** What an answer of the queue's actions gives: the records it wrote. */
export const decided = (
  state: 'accepted' | 'rejected',
): { readonly records: readonly ChangeRecord[] } => ({
  records: [
    {
      ...changes.meeting.record,
      state,
      decidedAt: '2026-12-14T10:00:00.000Z',
      decidedBy: 'person-1',
    },
  ],
});

/** The answers of the queue, by path, for an API that knows the town above. */
export function changesAnswers(answer: ConsoleChanges = queue) {
  const ok = (body: unknown) => ({ status: 200, body });
  return {
    [`/api/console/cities/${CITY_ID}/changes`]: ok(answer),
    [`/api/console/changes/${CLOSURE_ID}`]: ok(closureDetail),
    [`/api/console/changes/${HOURS_ID}`]: ok(hoursDetail),
    [`/api/console/changes/${REFUSED_ID}`]: ok(refusedDetail),
    [`/api/console/changes/${APPLIED_ID}`]: ok(appliedDetail),
    [`/api/console/held-runs/${HELD_ID}`]: ok(heldDetail),
    [`/api/console/places/${PLACES.crafts.placeId}/history`]: ok(
      historyOf(PLACES.crafts.placeId, closure),
    ),
    [`/api/console/places/${PLACES.meeting.placeId}/history`]: ok(
      historyOf(PLACES.meeting.placeId, changes.meeting.record),
    ),
    [`/api/console/places/${PLACES.cottage.placeId}/history`]: ok(
      historyOf(PLACES.cottage.placeId, refusedDetail.change.record),
    ),
    [`/api/console/places/${PLACES.doner.placeId}/history`]: ok(
      historyOf(PLACES.doner.placeId, appliedChanges[0]?.record ?? closure),
    ),
    [`/api/console/changes/${HOURS_ID}/accept`]: ok(decided('accepted')),
    [`/api/console/changes/${HOURS_ID}/reject`]: ok(decided('rejected')),
    [`/api/console/changes/${HOURS_ID}/edit-accept`]: ok(decided('accepted')),
    ['/api/console/change-groups/accept']: ok(decided('accepted')),
    [`/api/console/held-runs/${HELD_ID}/release`]: {
      status: 202,
      body: {
        run: { ...heldRun, state: 'releasing' },
        launch: { launchId: 'launch-1', launched: true },
      },
    },
  };
}
