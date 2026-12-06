import {
  routeEntrySchema,
  routeRequestSchema,
  routeVersionSchema,
  type RouteRequest,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { offerOf, offerWith } from '../request/offered';
import { classicRoute, otherRoute, response } from '../request/testing/answers';
import {
  deletedEntry,
  firstVersionOfOption,
  nameFromText,
  renamedEntry,
  summaryOf,
  versionCreatedEntry,
} from './saved-route';

const request: RouteRequest = routeRequestSchema.parse({
  cityId: 'town',
  travelMode: 'foot',
  members: [{ memberId: 'me', interests: [], dealbreakers: [], pace: 'normal' }],
  start: { kind: 'point', latitude: 1.005, longitude: 2.006 },
  finish: { kind: 'point', latitude: 1.005, longitude: 2.006 },
  when: { kind: 'now' },
  durationSeconds: 7200,
  goInside: false,
  unusualPercent: 50,
  excludeUnknownHours: false,
  pinnedPlaceIds: [],
  requestedKindIds: [],
  break: 'auto',
  optionNumber: 0,
});

const making = () => {
  let count = 0;
  return {
    newId: () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`,
    now: () => 1_700_000_000,
  };
};

const first = response({
  outcome: 'options',
  routes: [classicRoute(0), otherRoute(1, 'unusual')],
});
const offer = offerOf(first, first.answer.outcome === 'options' ? first.answer.routes : []);

describe('a version made from an offered option', () => {
  it('holds everything the answer held of the option, as the contract writes a version', () => {
    const version = firstVersionOfOption(offer, 1, request, making());
    expect(version).not.toBeNull();
    if (version === null) return;
    expect(routeVersionSchema.safeParse(version).success).toBe(true);
    expect(version).toMatchObject({
      parentVersionId: null,
      createdAt: 1_700_000_000,
      requestId: first.requestId,
      versions: first.versions,
      checkedAt: first.checkedAt,
      violations: [],
      request: { ...request, optionNumber: 1 },
    });
    expect(version.route.optionNumber).toBe(1);
    expect(version.legLines).toHaveLength(version.route.legs.length);
    // Every Place its stops name is in it, in ascending order of identifier.
    const ids = version.places.map((place) => place.placeId);
    expect(ids).toEqual([...ids].sort());
    for (const stop of version.route.stops) {
      if (stop.type === 'place') expect(ids).toContain(stop.placeId);
    }
  });

  it('names the stored request of the answer the option came in, also after "another option"', () => {
    const another = { ...first, requestId: '9b2f6d6e-1111-4b7e-9a57-3f2f6f1f0a99' };
    const grown = offerWith(offer, another, [otherRoute(2, 'relaxed')]);
    const version = firstVersionOfOption(grown, 2, request, making());
    expect(version?.requestId).toBe(another.requestId);
    expect(firstVersionOfOption(grown, 0, request, making())?.requestId).toBe(first.requestId);
  });

  it('is none for an option the offer does not hold', () => {
    expect(firstVersionOfOption(offer, 7, request, making())).toBeNull();
  });

  it('is told to the server by an entry that has no field for a coordinate', () => {
    const version = firstVersionOfOption(offer, 0, request, making());
    if (version === null) throw new Error('no version');
    const entry = versionCreatedEntry(version);
    expect(routeEntrySchema.safeParse(entry).success).toBe(true);
    expect(JSON.stringify(entry)).not.toMatch(/latitude|longitude|location|legLines/);
    expect(entry.payload).toMatchObject({ requestId: first.requestId, optionNumber: 0 });
  });

  it('is summarised by what the collection shows without opening it', () => {
    const version = firstVersionOfOption(offer, 0, request, making());
    if (version === null) throw new Error('no version');
    expect(summaryOf(version)).toMatchObject({
      versionId: version.versionId,
      cityId: 'town',
      travelMode: 'foot',
      origin: 'planner',
      violationCount: 0,
      startAt: version.route.startAt,
      finishAt: version.route.finishAt,
    });
  });
});

describe('the entries of a rename and a delete', () => {
  it('are entries of the contract', () => {
    const routeId = '4d3c2b1a-0000-4000-8000-000000000001';
    expect(routeEntrySchema.safeParse(renamedEntry(routeId, 'Walk', 5)).success).toBe(true);
    expect(routeEntrySchema.safeParse(renamedEntry(routeId, null, 5)).success).toBe(true);
    expect(routeEntrySchema.safeParse(deletedEntry(routeId, 5)).success).toBe(true);
  });
});

describe('the name a person types', () => {
  it('is trimmed, and nothing at all takes the name away', () => {
    expect(nameFromText('  Sunday  ')).toEqual({ kind: 'name', name: 'Sunday' });
    expect(nameFromText('   ')).toEqual({ kind: 'name', name: null });
    expect(nameFromText('')).toEqual({ kind: 'name', name: null });
  });

  it('is refused when it is too long or has a line break', () => {
    expect(nameFromText('x'.repeat(101))).toEqual({ kind: 'invalid' });
    expect(nameFromText('one\ntwo')).toEqual({ kind: 'invalid' });
  });
});
