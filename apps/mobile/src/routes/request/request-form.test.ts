import {
  dealbreakers,
  MAX_OUTING_SECONDS,
  routeRequestSchema,
  type Relaxation,
  type RequestMember,
  type RouteRequest,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import type { MapPosition } from '../../map';
import { coarsenToCell } from './cell';
import {
  buildRouteRequest,
  firstForm,
  DURATION_STEP_SECONDS,
  insideHeld,
  relaxed,
  relaxedDuration,
  steppedDuration,
  withoutPosition,
  withWhere,
  type FinishChoice,
  type RequestForm,
  type StartChoice,
} from './request-form';
import { positions, sequence } from './testing/generated';

const member: RequestMember = {
  memberId: 'me',
  interests: [{ themeId: 'history', attitude: 'like' }],
  dealbreakers: ['no-stairs', 'no-alcohol'],
  pace: 'relaxed',
};

/** A point a person picked on the map; nothing like any generated position. */
const pickedPoint: MapPosition = [12.345_678_9, -3.456_789_1];

const context = (position: MapPosition | null, optionNumber = 0) => ({
  cityId: 'a-city',
  member,
  position,
  optionNumber,
});

function requestOf(form: RequestForm, position: MapPosition | null): RouteRequest {
  const built = buildRouteRequest(form, context(position));
  if (!built.ok) throw new Error(`nothing was built: ${built.missing} is missing`);
  return built.request;
}

/** Every number anywhere in a value, with the path it stands at. */
function numbersIn(value: unknown, path = '$'): [string, number][] {
  if (typeof value === 'number') return [[path, value]];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => numbersIn(item, `${path}.${key}`));
}

const SEED = 20261202;

describe('no request sent from the device holds a position finer than the cell (invariant 8 of §3.6)', () => {
  const starts: readonly StartChoice[] = [
    { kind: 'position' },
    { kind: 'picked', position: pickedPoint },
  ];
  const finishes: readonly FinishChoice[] = [
    { kind: 'same' },
    { kind: 'position' },
    { kind: 'picked', position: pickedPoint },
  ];

  it('whatever the position and the form, the request holds only the centre of its cell and the size', () => {
    const next = sequence(SEED);
    for (const position of positions(SEED, 5_000)) {
      const start = starts[Math.floor(next() * starts.length)] ?? { kind: 'position' };
      const finish = finishes[Math.floor(next() * finishes.length)] ?? { kind: 'same' };
      const form: RequestForm = {
        ...firstForm,
        start,
        finish,
        when: next() < 0.5 ? { kind: 'now' } : { kind: 'at', startAt: Math.floor(next() * 2e9) },
        durationSeconds: steppedDuration(0, Math.floor(next() * 96)),
        goInside: next() < 0.5,
        excludeUnknownHours: next() < 0.5,
        unusualPercent: Math.floor(next() * 101),
      };
      const request = requestOf(form, position);
      const cell = coarsenToCell(position);
      const said = `${JSON.stringify(position)} with ${start.kind} → ${finish.kind}`;

      // It is a request of the contract.
      expect(routeRequestSchema.safeParse(request).success, said).toBe(true);

      // An end taken from the position is the cell of the position, whole and nothing else.
      if (start.kind === 'position') expect(request.start, said).toEqual(cell);
      if (finish.kind === 'position') expect(request.finish, said).toEqual(cell);
      if (finish.kind === 'same') expect(request.finish, said).toEqual(request.start);

      // A point picked on the map is sent as picked.
      const point = { kind: 'point', latitude: pickedPoint[1], longitude: pickedPoint[0] };
      if (start.kind === 'picked') expect(request.start, said).toEqual(point);
      if (finish.kind === 'picked') expect(request.finish, said).toEqual(point);

      // Nothing else in the request is a coordinate: the two ends are the
      // only places a latitude or a longitude stands at, and each is either
      // the centre of the cell or the picked point.
      const allowed = new Set([
        cell.centerLatitude,
        cell.centerLongitude,
        cell.sizeMeters,
        pickedPoint[0],
        pickedPoint[1],
      ]);
      for (const [path, number] of numbersIn(request)) {
        if (path.startsWith('$.start.') || path.startsWith('$.finish.')) {
          expect(allowed.has(number), `${said}: ${path} = ${number}`).toBe(true);
        } else {
          expect(
            ['$.durationSeconds', '$.unusualPercent', '$.optionNumber', '$.when.startAt'],
            `${said}: ${path}`,
          ).toContain(path);
        }
      }
    }
  });

  it('two positions in one cell send the same request, to the last character', () => {
    for (const position of positions(SEED + 1, 500)) {
      const cell = coarsenToCell(position);
      const centre: MapPosition = [cell.centerLongitude, cell.centerLatitude];
      const here = JSON.stringify(requestOf(firstForm, position));
      const there = JSON.stringify(requestOf(firstForm, centre));

      expect(here, String(position)).toBe(there);
    }
  });

  it('the position itself appears nowhere in what is sent', () => {
    const position: MapPosition = [2.006_123_456, 1.006_123_456];
    const cell = coarsenToCell(position);
    // Neither of its numbers is the centre of its cell, so finding one would be a leak.
    expect(cell.centerLongitude).not.toBe(position[0]);
    expect(cell.centerLatitude).not.toBe(position[1]);

    const sent = JSON.stringify(
      requestOf({ ...firstForm, finish: { kind: 'position' } }, position),
    );

    expect(sent).not.toContain(String(position[0]));
    expect(sent).not.toContain(String(position[1]));
  });

  it('without a position there is no request, rather than one that guesses', () => {
    expect(buildRouteRequest(firstForm, context(null))).toEqual({ ok: false, missing: 'position' });
    expect(
      buildRouteRequest(
        {
          ...firstForm,
          start: { kind: 'picked', position: pickedPoint },
          finish: { kind: 'position' },
        },
        context(null),
      ),
    ).toEqual({ ok: false, missing: 'position' });
  });

  it('a request whose ends are both picked needs no position at all', () => {
    const request = requestOf(
      { ...firstForm, start: { kind: 'picked', position: pickedPoint } },
      null,
    );

    expect(request.start).toEqual({
      kind: 'point',
      latitude: pickedPoint[1],
      longitude: pickedPoint[0],
    });
    expect(request.finish).toEqual(request.start);
  });
});

describe('the request a form becomes (RTE-1)', () => {
  const picked: RequestForm = { ...firstForm, start: { kind: 'picked', position: pickedPoint } };

  it('carries the city, the person as the one member, on foot, with what the form says', () => {
    const request = requestOf(
      { ...picked, durationSeconds: 5400, goInside: true, unusualPercent: 100 },
      null,
    );

    expect(request).toMatchObject({
      cityId: 'a-city',
      travelMode: 'foot',
      members: [member],
      when: { kind: 'now' },
      durationSeconds: 5400,
      goInside: true,
      unusualPercent: 100,
      excludeUnknownHours: false,
      pinnedPlaceIds: [],
      requestedKindIds: [],
      break: 'auto',
      optionNumber: 0,
    });
  });

  it('asks for no going inside while the Profile rules it out, and asks again once it is lifted', () => {
    const indoorsOff: RequestMember = { ...member, dealbreakers: ['no-stairs', 'no-inside'] };
    const wanted: RequestForm = { ...picked, goInside: true };
    const built = buildRouteRequest(wanted, { ...context(null), member: indoorsOff });
    if (!built.ok) throw new Error('nothing was built');

    // The planner drops every Place that needs going inside: the switch has nothing to allow.
    expect(insideHeld(wanted, indoorsOff)).toBe(true);
    expect(built.request.goInside).toBe(false);
    expect(built.request.members[0]?.dealbreakers).toEqual(['no-stairs', 'no-inside']);

    // Lifted for this request by a relaxation, the Dealbreaker holds nothing back.
    const lifted = relaxed(wanted, { relax: 'dealbreaker', dealbreaker: 'no-inside' }, 0);
    const again = buildRouteRequest(lifted, { ...context(null), member: indoorsOff });
    expect(insideHeld(lifted, indoorsOff)).toBe(false);
    expect(again.ok && again.request.goInside).toBe(true);

    // Without the Dealbreaker the form says it alone.
    expect(insideHeld(wanted, member)).toBe(false);
    expect(requestOf(wanted, null).goInside).toBe(true);
  });

  it('asks for "another option" by the number it is given (RTE-8)', () => {
    const built = buildRouteRequest(picked, context(null, 3));

    expect(built.ok && built.request.optionNumber).toBe(3);
  });

  it('says that the start is missing while none is said', () => {
    expect(buildRouteRequest({ ...firstForm, start: { kind: 'unset' } }, context(null))).toEqual({
      ok: false,
      missing: 'start',
    });
  });

  it('steps the time by a quarter of an hour, from a quarter of an hour to a day', () => {
    expect(steppedDuration(3600, 1)).toBe(4500);
    expect(steppedDuration(3600, -1)).toBe(2700);
    expect(steppedDuration(900, -1)).toBe(900);
    expect(steppedDuration(MAX_OUTING_SECONDS, 1)).toBe(MAX_OUTING_SECONDS);
  });

  it('starts at the position for "near me", and at a point to be picked in a city or an area', () => {
    const inCity = withWhere(firstForm, { kind: 'city', cityId: 'a-city' });
    expect(inCity.start).toEqual({ kind: 'unset' });
    expect(withWhere(inCity, { kind: 'near-me' }).start).toEqual({ kind: 'position' });

    // A point already picked stays picked, wherever the Outing is said to be.
    expect(withWhere(picked, { kind: 'area', cityId: 'a-city', areaId: 'an-area' }).start).toEqual(
      picked.start,
    );
    expect(withWhere(picked, { kind: 'near-me' }).start).toEqual(picked.start);
  });

  it('without the position, an end that was to be taken from it is to be picked', () => {
    const form = withoutPosition({ ...firstForm, finish: { kind: 'position' } });

    expect(form.start).toEqual({ kind: 'unset' });
    expect(form.finish).toEqual({ kind: 'same' });
    expect(withoutPosition(picked)).toEqual(picked);
  });
});

describe('a relaxation is one tap: the one change the planner named (RTE-10)', () => {
  const answeredStartAt = 1_800_000_000;
  const strict: RequestForm = {
    ...firstForm,
    start: { kind: 'picked', position: pickedPoint },
    goInside: false,
    excludeUnknownHours: true,
    break: 'requested',
    pinnedPlaceIds: ['place-1', 'place-2'],
  };
  const relaxations: readonly [Relaxation, Partial<RequestForm>][] = [
    [
      { relax: 'time-budget', addSeconds: 1200 },
      // Twenty minutes asked for, rounded up to the step of the form.
      { durationSeconds: strict.durationSeconds + 1800 },
    ],
    [
      { relax: 'start-time', shiftSeconds: 3600 },
      { when: { kind: 'at', startAt: answeredStartAt + 3600 } },
    ],
    [
      { relax: 'start-time', shiftSeconds: -1800 },
      { when: { kind: 'at', startAt: answeredStartAt - 1800 } },
    ],
    [{ relax: 'allow-inside' }, { goInside: true }],
    [{ relax: 'include-unknown-hours' }, { excludeUnknownHours: false }],
    [{ relax: 'dealbreaker', dealbreaker: 'no-stairs' }, { liftedDealbreakers: ['no-stairs'] }],
    [{ relax: 'pinned-place', placeId: 'place-1' }, { pinnedPlaceIds: ['place-2'] }],
    [{ relax: 'break' }, { break: 'auto' }],
  ];

  it.each(relaxations)('%j changes that and nothing else', (relaxation, change) => {
    expect(relaxed(strict, relaxation, answeredStartAt)).toEqual({ ...strict, ...change });
  });

  it('adds time in whole steps of the form, so that the button, its note and the request agree', () => {
    // A quarter of an hour, and the planner asks for 542 seconds more: half an hour, not 24 minutes.
    expect(relaxedDuration(900, 542)).toBe(1800);
    expect(relaxedDuration(10_800, 900)).toBe(11_700);
    for (const duration of [900, 2700, 10_800]) {
      for (const add of [1, 59, 542, 899, 900, 901, 3600, 5000]) {
        const result = relaxedDuration(duration, add);
        expect(result % DURATION_STEP_SECONDS).toBe(0);
        expect(result).toBeGreaterThanOrEqual(duration + add);
        expect(result - (duration + add)).toBeLessThan(DURATION_STEP_SECONDS);
      }
    }
  });

  it('never asks for more than a day', () => {
    const long = { ...strict, durationSeconds: MAX_OUTING_SECONDS - 60 };

    expect(
      relaxed(long, { relax: 'time-budget', addSeconds: 3600 }, answeredStartAt).durationSeconds,
    ).toBe(MAX_OUTING_SECONDS);
  });

  it.each(dealbreakers)(
    'lifts the Dealbreaker "%s" for this request only: the member loses it, the Profile does not',
    (dealbreaker) => {
      const everything: RequestMember = { ...member, dealbreakers: [...dealbreakers] };
      const form = relaxed(strict, { relax: 'dealbreaker', dealbreaker }, answeredStartAt);
      const built = buildRouteRequest(form, { ...context(null), member: everything });

      expect(built.ok && built.request.members[0]?.dealbreakers).toEqual(
        dealbreakers.filter((item) => item !== dealbreaker),
      );
      // The member the Profile gave is as it was.
      expect(everything.dealbreakers).toEqual([...dealbreakers]);
      expect(built.ok && routeRequestSchema.safeParse(built.request).success).toBe(true);
    },
  );
});
