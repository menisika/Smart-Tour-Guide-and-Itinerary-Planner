import type { RouteEndpoint, RouteRequest } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import {
  boundsOfForm,
  cityOfRequest,
  outsideEnd,
  stageOfAnswer,
  withAnotherOption,
  type Stage,
} from './flow';
import {
  boundsOfOption,
  endsOf,
  mapRoutesOf,
  nameOf,
  nextOptionNumber,
  optionOfMapRoute,
  shownOptions,
} from './offered';
import { firstForm } from './request-form';
import {
  cityList,
  classicRoute,
  inTown,
  ok,
  otherRoute,
  outOfTown,
  places,
  refused,
  response,
  START_AT,
  threeOptions,
  town,
  unreachable,
} from './testing/answers';

function optionsStage(): Extract<Stage, { kind: 'options' }> {
  const stage = stageOfAnswer(threeOptions());
  if (stage.kind !== 'options') throw new Error(`expected options, got ${stage.kind}`);
  return stage;
}

describe('the step an answer of the API leads to', () => {
  it('shows the first options, looking at the first of them', () => {
    const stage = optionsStage();

    expect(stage.offer.routes.map((offered) => offered.route.optionNumber)).toEqual([0, 1, 2]);
    expect(stage).toMatchObject({ chosen: 0, opened: false, more: { kind: 'idle' } });
    expect(stage.offer.checkedAt).toBe(START_AT - 480);
  });

  it('says that nothing fits, with the reason, the ways out and when the Party would have left', () => {
    const stage = stageOfAnswer(
      ok(
        response({
          outcome: 'infeasible',
          reason: 'budget-below-travel',
          relaxations: [{ relax: 'time-budget', addSeconds: 600 }],
        }),
      ),
    );

    expect(stage).toMatchObject({
      kind: 'infeasible',
      reason: 'budget-below-travel',
      relaxations: [{ relax: 'time-budget', addSeconds: 600 }],
      startAt: START_AT,
    });
  });

  it('tells an end outside the city from every other refusal, and keeps when to try again', () => {
    expect(stageOfAnswer(refused('planning.outside-any-city'))).toEqual({
      kind: 'nowhere',
      cityId: null,
      end: 'start',
    });
    expect(stageOfAnswer(refused('request.too-many', 90))).toEqual({
      kind: 'refused',
      code: 'request.too-many',
      retryAfterSeconds: 90,
    });
    expect(stageOfAnswer(unreachable)).toEqual({ kind: 'offline' });
  });

  it('names the end the city does not hold: the API refuses either with the same code', () => {
    const point = ([longitude, latitude]: readonly [number, number]): RouteEndpoint => ({
      kind: 'point',
      longitude,
      latitude,
    });
    const beyond: readonly [number, number] = [2.02, 1.005];
    const request = (
      start: readonly [number, number],
      finish: readonly [number, number],
    ): RouteRequest => ({
      cityId: town.cityId,
      travelMode: 'foot',
      members: [{ memberId: 'me', interests: [], dealbreakers: [], pace: 'normal' }],
      start: point(start),
      finish: point(finish),
      when: { kind: 'now' },
      durationSeconds: 10_800,
      goInside: false,
      unusualPercent: 50,
      excludeUnknownHours: false,
      pinnedPlaceIds: [],
      requestedKindIds: [],
      break: 'auto',
      optionNumber: 0,
    });
    const outside = (start: readonly [number, number], finish: readonly [number, number]) =>
      stageOfAnswer(refused('planning.outside-any-city'), request(start, finish), town);

    expect(outside(inTown, beyond)).toEqual({
      kind: 'nowhere',
      cityId: town.cityId,
      end: 'finish',
    });
    expect(outside(beyond, inTown)).toEqual({ kind: 'nowhere', cityId: town.cityId, end: 'start' });
    expect(outside(beyond, outOfTown)).toMatchObject({ end: 'both' });
    // A round trip has one end to move.
    expect(outside(beyond, beyond)).toMatchObject({ end: 'start' });
    // Both inside, one too far from a street: the device cannot tell which.
    expect(outside(inTown, inTown)).toMatchObject({ end: null });
    // "Near me" sent to the nearest city: a start the server refuses is in no city at all.
    const nearMe = (start: readonly [number, number], finish: readonly [number, number]) =>
      stageOfAnswer(refused('planning.outside-any-city'), request(start, finish), town, true);
    expect(nearMe(beyond, beyond)).toEqual({ kind: 'nowhere', cityId: null, end: 'start' });
    expect(nearMe(beyond, outOfTown)).toEqual({ kind: 'nowhere', cityId: null, end: 'start' });
    // Its finish, picked past the boundary, is still the finish of that city.
    expect(nearMe(inTown, beyond)).toEqual({ kind: 'nowhere', cityId: town.cityId, end: 'finish' });
    // An end taken from the position is the centre of its cell.
    expect(
      outsideEnd(
        {
          ...request(inTown, inTown),
          start: { kind: 'cell', centerLongitude: 2.02, centerLatitude: 1.005, sizeMeters: 150 },
        },
        town,
      ),
    ).toBe('start');
  });

  it('does not take "no further option" for an answer to the first options', () => {
    expect(stageOfAnswer(ok(response({ outcome: 'no-further-option' })))).toMatchObject({
      kind: 'refused',
      code: 'server.unexpected',
    });
  });
});

describe('"another option" (RTE-7, RTE-8)', () => {
  it('asks for the number after the last option shown', () => {
    expect(nextOptionNumber(optionsStage().offer)).toBe(3);
  });

  it('adds the new option to those shown and looks at it', () => {
    const stage = withAnotherOption(
      { ...optionsStage(), opened: true },
      ok(response({ outcome: 'options', routes: [otherRoute(3, 'classic')] })),
    );

    expect(stage.offer.routes.map((offered) => offered.route.optionNumber)).toEqual([0, 1, 2, 3]);
    expect(stage).toMatchObject({ chosen: 3, opened: false, more: { kind: 'idle' } });
    // The Places of the options shown before are still known.
    expect(stage.offer.places.has('place-3')).toBe(true);
    expect(nextOptionNumber(stage.offer)).toBe(4);
  });

  it('never shows the same option twice', () => {
    const stage = withAnotherOption(
      optionsStage(),
      ok(response({ outcome: 'options', routes: [otherRoute(2, 'relaxed')] })),
    );

    expect(stage.offer.routes.map((offered) => offered.route.optionNumber)).toEqual([0, 1, 2]);
  });

  it('keeps the options shown when there is no further one, or the asking failed', () => {
    const before = optionsStage();

    expect(withAnotherOption(before, ok(response({ outcome: 'no-further-option' })))).toEqual({
      ...before,
      more: { kind: 'none' },
    });
    expect(withAnotherOption(before, unreachable)).toEqual({
      ...before,
      more: { kind: 'offline' },
    });
    expect(withAnotherOption(before, refused('request.too-many', 30))).toEqual({
      ...before,
      more: { kind: 'refused', code: 'request.too-many', retryAfterSeconds: 30 },
    });
  });
});

describe('the options as the screen and the map show them (RTE-9, RTE-13, RTE-19)', () => {
  const options = shownOptions(optionsStage().offer, 'en');
  const [classic] = options;
  if (classic === undefined) throw new Error('no option');

  it('gives every stop its Place, its number, its times, its reasons and its warnings', () => {
    expect(
      classic.stops.map(({ order, type, name, visitSeconds, warnings }) => ({
        order,
        type,
        name,
        visitSeconds,
        warnings,
      })),
    ).toEqual([
      { order: 1, type: 'place', name: 'Botanical Garden', visitSeconds: 1800, warnings: [] },
      {
        order: 2,
        type: 'place',
        name: 'Museum of Clocks',
        visitSeconds: 1800,
        warnings: ['unknown-hours'],
      },
      // A Break is taken at the Place the answer names for it.
      { order: 3, type: 'break', name: 'Coffee by the Bridge', visitSeconds: 1200, warnings: [] },
      // No name in the language of the person: the local one, with its language.
      {
        order: 4,
        type: 'place',
        name: 'Letny teatr',
        visitSeconds: 1200,
        warnings: ['temporarily-closed'],
      },
    ]);
    expect(classic.stops[3]?.lang).toBe('ru');
    expect(classic.stops[0]?.why[0]).toMatchObject({ feature: 'theme', themeId: 'nature' });
    expect(classic.walkMeters).toBeGreaterThan(500);
  });

  it('names a Place in the language of the person, by its exact code or its language', () => {
    const [garden] = places;
    if (garden === undefined) throw new Error('no Place');

    expect(nameOf(garden, 'ru')).toEqual({ name: 'Botanichesky sad', lang: 'ru' });
    expect(nameOf(garden, 'en-GB')).toEqual({ name: 'Botanical Garden', lang: 'en' });
    expect(nameOf(garden, 'de')).toEqual({ name: 'Botanichesky sad', lang: 'ru' });
  });

  it('draws every option as its stops in order with the walking line of every leg, the chosen one last', () => {
    const routes = mapRoutesOf(options, 1);

    expect(routes.map((route) => [route.id, route.emphasis])).toEqual([
      ['option-0', 'other'],
      ['option-2', 'other'],
      ['option-1', 'chosen'],
    ]);
    const drawn = routes.find((route) => route.id === 'option-0');
    expect(drawn?.legLines).toEqual(classicRoute(0).legLines);
    expect(drawn?.legLines).toHaveLength(classic.stops.length + 1);
    expect(drawn?.stops.map(({ id, order, kind, label }) => [id, order, kind, label])).toEqual([
      ['place-1', 1, 'place', 'Botanical Garden'],
      ['place-2', 2, 'place', 'Museum of Clocks'],
      ['break-1', 3, 'break', 'Coffee by the Bridge'],
      ['place-3', 4, 'place', 'Letny teatr'],
    ]);
    expect(drawn?.stops[0]?.position).toEqual([2.0025, 1.0074]);
    expect(optionOfMapRoute('option-12')).toBe(12);
    expect(optionOfMapRoute('something else')).toBeNull();
  });

  it('starts and ends an option where its walking line does, and shows the whole of it', () => {
    expect(endsOf(classic)).toEqual({ start: [...inTown], finish: [...inTown] });

    const bounds = boundsOfOption(classic);
    if (bounds === null) throw new Error('no bounds');
    const [west, south, east, north] = bounds;
    for (const [longitude, latitude] of classic.legLines.flat()) {
      expect(longitude).toBeGreaterThan(west);
      expect(longitude).toBeLessThan(east);
      expect(latitude).toBeGreaterThan(south);
      expect(latitude).toBeLessThan(north);
    }
  });
});

describe('the city of a request, and what the map shows while it is stated', () => {
  const cities = cityList.cities;

  it('is the city the person chose, when it has published data', () => {
    const inCity = { ...firstForm, where: { kind: 'city', cityId: town.cityId } } as const;

    expect(cityOfRequest(inCity, cities, null)?.cityId).toBe(town.cityId);
    expect(
      cityOfRequest(
        { ...firstForm, where: { kind: 'city', cityId: 'a-town-to-come' } },
        cities,
        null,
      ),
    ).toBeNull();
  });

  it('for "near me" is the city the start is in, else the nearest: the picked point before the position', () => {
    expect(cityOfRequest(firstForm, cities, inTown)?.cityId).toBe(town.cityId);
    // Past the boundary the start may still be near the streets: the server, which knows them, judges.
    expect(cityOfRequest(firstForm, cities, outOfTown)?.cityId).toBe(town.cityId);
    expect(cityOfRequest(firstForm, [], outOfTown)).toBeNull();
    expect(cityOfRequest(firstForm, cities, null)).toBeNull();
    expect(
      cityOfRequest(
        { ...firstForm, start: { kind: 'picked', position: inTown } },
        cities,
        outOfTown,
      )?.cityId,
    ).toBe(town.cityId);
  });

  it('shows the area or the city chosen, and for "near me" the surroundings of the person', () => {
    expect(boundsOfForm({ kind: 'city', cityId: town.cityId }, cities, null, null)).toEqual([
      2, 1, 2.012, 1.011,
    ]);
    expect(
      boundsOfForm(
        { kind: 'area', cityId: town.cityId, areaId: 'a-town-gardens' },
        cities,
        null,
        null,
      ),
    ).toEqual([2, 1.006, 2.012, 1.011]);

    const around = boundsOfForm({ kind: 'near-me' }, cities, inTown, town);
    expect(around?.[0]).toBeLessThan(inTown[0]);
    expect(around?.[2]).toBeGreaterThan(inTown[0]);
    expect((around?.[2] ?? 0) - (around?.[0] ?? 0)).toBeLessThan(0.02);

    // Until the position is known, the city there is.
    expect(boundsOfForm({ kind: 'near-me' }, cities, null, town)).toEqual([2, 1, 2.012, 1.011]);
    expect(boundsOfForm({ kind: 'near-me' }, cities, null, null)).toBeNull();
  });
});
