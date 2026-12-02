import type { PlannedRoute } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig, type PlannerConfig } from './config.ts';
import { barredPlaces, differsEnough, freePlaceIds, sharedAllowance } from './difference.ts';
import { memberOf, placeOf, problemOf, START_AT } from './testing/problems.ts';

const config = currentPlannerConfig;
const sharing = (maxSharedPercent: number): PlannerConfig => ({
  ...config,
  options: { ...config.options, maxSharedPercent },
});

describe('the free Places of a Route', () => {
  it('are its Places but for the pinned ones, in the order of the Route, and never a Break', () => {
    const problem = problemOf([placeOf('place-a'), placeOf('place-b'), placeOf('place-c')], {
      pinnedPlaceIds: ['place-b'],
    });
    const times = { arriveAt: START_AT, visitStartAt: START_AT, departAt: START_AT };
    const route: PlannedRoute = {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber: 0,
      character: 'classic',
      startAt: START_AT,
      stops: [
        { type: 'place', placeId: 'place-c', ...times, warnings: [], why: [] },
        { type: 'break', breakId: 'break-1', ...times },
        { type: 'place', placeId: 'place-b', ...times, warnings: [], why: [] },
        { type: 'place', placeId: 'place-a', ...times, warnings: [], why: [] },
      ],
      legs: [
        { travelSeconds: 0 },
        { travelSeconds: 0 },
        { travelSeconds: 0 },
        { travelSeconds: 0 },
        { travelSeconds: 0 },
      ],
      finishAt: START_AT,
    };

    expect(freePlaceIds(problem, route)).toEqual(['place-c', 'place-a']);
  });
});

describe('whether two options differ enough (RTE-7)', () => {
  it('lets the first option be: it has nothing to differ from', () => {
    expect(differsEnough(config, [], [])).toBe(true);
    expect(differsEnough(config, ['a', 'b'], [])).toBe(true);
  });

  it('counts what both hold against the shorter of the two', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'];

    // Two of four, against one of the six: a half is the most.
    expect(differsEnough(config, ['a', 'b', 'x', 'y'], [six])).toBe(true);
    expect(differsEnough(config, ['a', 'b', 'c', 'y'], [six])).toBe(false);
    // The same Places are a half of neither when the shorter Route is the other.
    expect(differsEnough(config, six, [['a', 'b', 'x', 'y']])).toBe(true);
    expect(differsEnough(config, six, [['a', 'b', 'c', 'y']])).toBe(false);
  });

  it('never takes a part of another option for an option of its own', () => {
    expect(differsEnough(config, ['a', 'b'], [['a', 'b', 'c', 'd', 'e', 'f']])).toBe(false);
    expect(differsEnough(config, ['a'], [['a', 'b', 'c']])).toBe(false);
  });

  it('holds against every option before, not only the nearest', () => {
    const earlier = [
      ['a', 'b'],
      ['c', 'd'],
    ];

    expect(differsEnough(config, ['a', 'c'], earlier)).toBe(true);
    expect(differsEnough(config, ['a', 'b', 'c'], earlier)).toBe(false);
    expect(differsEnough(config, ['x', 'c', 'd'], earlier)).toBe(false);
  });

  it('tells nothing apart from a Route that chose no Place itself, either way', () => {
    expect(differsEnough(config, [], [['a']])).toBe(false);
    expect(differsEnough(config, ['a'], [[]])).toBe(false);
    expect(differsEnough(config, [], [[]])).toBe(false);
  });

  it('follows the configured threshold', () => {
    expect(differsEnough(sharing(0), ['a', 'x'], [['a', 'b']])).toBe(false);
    expect(differsEnough(sharing(0), ['x', 'y'], [['a', 'b']])).toBe(true);
    expect(differsEnough(sharing(99), ['a', 'b', 'x'], [['a', 'b', 'c']])).toBe(true);
    expect(differsEnough(sharing(99), ['a', 'b', 'c'], [['a', 'b', 'c']])).toBe(false);
  });
});

describe('what an option may not hold', () => {
  const liking = {
    members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })],
  };
  const scored = (placeId: string, value: number, popularity = 0) =>
    placeOf(placeId, { themeScores: [{ themeId: 'theme-a', value }], popularity });
  const problem = problemOf(
    [
      scored('place-a', 900),
      scored('place-b', 800),
      scored('place-c', 700),
      scored('place-d', 600),
      scored('place-e', 500),
      scored('place-f', 400),
    ],
    { party: liking },
  );
  const NO_CAP = Number.MAX_SAFE_INTEGER;

  it('is nothing for the first option', () => {
    expect([...barredPlaces(problem, config, [], NO_CAP)]).toEqual([]);
  });

  it('is all of an option before it but the part two options may share: the Places that score highest', () => {
    const earlier = [['place-e', 'place-b', 'place-a', 'place-d']];

    expect([...barredPlaces(problem, config, earlier, NO_CAP)].sort()).toEqual([
      'place-d',
      'place-e',
    ]);
    expect(sharedAllowance(config, 4)).toBe(2);
  });

  it('rounds the part down: of three Places one stays, of one none', () => {
    expect(
      [...barredPlaces(problem, config, [['place-c', 'place-b', 'place-a']], NO_CAP)].sort(),
    ).toEqual(['place-b', 'place-c']);
    expect([...barredPlaces(problem, config, [['place-a']], NO_CAP)]).toEqual(['place-a']);
    expect(sharedAllowance(config, 3)).toBe(1);
    expect(sharedAllowance(config, 1)).toBe(0);
  });

  it('is what any of the options before it bars', () => {
    const earlier = [
      ['place-a', 'place-b'],
      ['place-a', 'place-c', 'place-d', 'place-e'],
    ];

    // The first keeps "a"; the second keeps "a" and "c".
    expect([...barredPlaces(problem, config, earlier, NO_CAP)].sort()).toEqual([
      'place-b',
      'place-d',
      'place-e',
    ]);
  });

  it('leaves no more than the cap says, and nothing at a cap of none', () => {
    const earlier = [['place-a', 'place-b', 'place-c', 'place-d', 'place-e', 'place-f']];

    expect(barredPlaces(problem, config, earlier, NO_CAP).size).toBe(3);
    expect([...barredPlaces(problem, config, earlier, 1)].sort()).toEqual([
      'place-b',
      'place-c',
      'place-d',
      'place-e',
      'place-f',
    ]);
    expect(barredPlaces(problem, config, earlier, 0).size).toBe(6);
  });

  it('keeps the Places the option itself likes best: one that leans away from views bars the most viewed', () => {
    // Four Places that fit the Party equally; "v" is the one everybody looks up.
    const candidates = [
      scored('place-p', 500),
      scored('place-q', 500),
      scored('place-r', 500),
      scored('place-v', 500, 90_000),
    ];
    const earlier = [['place-p', 'place-q', 'place-r', 'place-v']];
    const familiar = problemOf(candidates, { party: liking, unusualPercent: 0 });
    const unusual = problemOf(candidates, { party: liking, unusualPercent: 100 });

    expect([...barredPlaces(familiar, config, earlier, NO_CAP)].sort()).toEqual([
      'place-q',
      'place-r',
    ]);
    expect([...barredPlaces(unusual, config, earlier, NO_CAP)].sort()).toEqual([
      'place-r',
      'place-v',
    ]);
  });
});
