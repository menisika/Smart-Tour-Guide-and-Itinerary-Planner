import { FIRST_OPTIONS } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import {
  bufferSecondsOf,
  currentPlannerConfig,
  plannerConfigById,
  plannerConfigFaults,
  plannerConfigs,
} from './config.ts';

describe('the planner configuration', () => {
  /** The first version, as it planned every Route of S1.1-10: it is never edited. */
  const first = {
    id: 'planner-1',
    scoreScale: 1_000_000,
    popularityWeight: 250,
    popularityRanking: 'top-quarter',
    worth: { referenceVisitSeconds: null, ownPercent: 100, insideBonusPercent: 0 },
    preselection: { limit: 150, kindCeiling: 50 },
    bufferPercent: 10,
    breaks: { afterSeconds: 3 * 3600 },
    monotony: { countedOver: 'kind', runLength: 3, penalty: null },
    stops: { firstStopMinWalkSeconds: 0 },
    search: {
      iterations: 100,
      returnAfter: 20,
      maxRemoved: 3,
      maxMoves: 1000,
      coreSteps: 20_000,
    },
    options: {
      profiles: [
        { character: 'classic', unusualShift: -50, timeSharePercent: 100 },
        { character: 'unusual', unusualShift: 50, timeSharePercent: 100 },
        { character: 'relaxed', unusualShift: 0, timeSharePercent: 75 },
      ],
      followTheLean: false,
      maxSharedPercent: 50,
      firstMaxSharePercent: 100,
      minPercentOfFirst: 0,
      attempts: 3,
      limit: 12,
    },
    reasons: { themes: 2 },
    party: null,
    relaxations: { startShiftTries: 8 },
  };

  it('holds every number of the planner that is not in a request, the first version as it was', () => {
    expect(plannerConfigById('planner-1')).toEqual(first);
  });

  it("holds the second version: the first with the numbers of a local's outing (S1.1-11)", () => {
    expect(plannerConfigById('planner-2')).toEqual({
      ...first,
      id: 'planner-2',
      popularityWeight: 1000,
      popularityRanking: 'known-rank',
      worth: { referenceVisitSeconds: 600, ownPercent: 25, insideBonusPercent: 300 },
      monotony: { countedOver: 'category', runLength: 3, penalty: 125_000 },
      stops: { firstStopMinWalkSeconds: 60 },
      options: {
        ...first.options,
        profiles: [
          { character: 'classic', unusualShift: 0, timeSharePercent: 100 },
          { character: 'unusual', unusualShift: 50, timeSharePercent: 100 },
          { character: 'relaxed', unusualShift: 0, timeSharePercent: 75 },
        ],
        followTheLean: true,
        firstMaxSharePercent: 50,
        minPercentOfFirst: 50,
      },
    });
  });

  it('plans new Routes with the third version: the second with the rounds of a Party (S1.11-01)', () => {
    expect(currentPlannerConfig).toEqual({
      ...plannerConfigById('planner-2'),
      id: 'planner-3',
      party: { rounds: 2, leanPercent: 100 },
    });
    expect(plannerConfigs.map((config) => config.id)).toEqual([
      'planner-1',
      'planner-2',
      'planner-3',
    ]);
  });

  it('states the buffer of a request as its share of the time budget, rounded up', () => {
    expect(bufferSecondsOf(currentPlannerConfig, 3 * 3600)).toBe(18 * 60);
    expect(bufferSecondsOf(currentPlannerConfig, 3601)).toBe(361);
    expect(bufferSecondsOf(currentPlannerConfig, 0)).toBe(0);
    expect(bufferSecondsOf({ ...currentPlannerConfig, bufferPercent: 0 }, 3600)).toBe(0);
  });

  it('is versioned: every version has its own identifier and is found by it', () => {
    const ids = plannerConfigs.map((config) => config.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const config of plannerConfigs) expect(plannerConfigById(config.id)).toBe(config);
    expect(plannerConfigById(currentPlannerConfig.id)).toBe(currentPlannerConfig);
    expect(plannerConfigById('no-such-version')).toBeUndefined();
  });

  it('cannot be changed in place, so a stored Route keeps meaning what it meant', () => {
    expect(Object.isFrozen(plannerConfigs)).toBe(true);
    for (const config of plannerConfigs) {
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.preselection)).toBe(true);
      expect(Object.isFrozen(config.breaks)).toBe(true);
      expect(Object.isFrozen(config.monotony)).toBe(true);
      expect(Object.isFrozen(config.worth)).toBe(true);
      expect(Object.isFrozen(config.stops)).toBe(true);
      expect(Object.isFrozen(config.search)).toBe(true);
      expect(Object.isFrozen(config.options)).toBe(true);
      expect(Object.isFrozen(config.options.profiles)).toBe(true);
      expect(config.options.profiles.every(Object.isFrozen)).toBe(true);
      expect(Object.isFrozen(config.reasons)).toBe(true);
      expect(Object.isFrozen(config.relaxations)).toBe(true);
      if (config.party !== null) expect(Object.isFrozen(config.party)).toBe(true);
    }
  });

  it('finds no fault in any version', () => {
    for (const config of plannerConfigs) expect(plannerConfigFaults(config)).toEqual([]);
  });

  it('names what is wrong with a configuration that cannot be used', () => {
    const faults = plannerConfigFaults({
      id: '',
      scoreScale: 0,
      popularityWeight: -1,
      popularityRanking: 'known-rank',
      worth: { referenceVisitSeconds: 0, ownPercent: 101, insideBonusPercent: -1 },
      preselection: { limit: 0, kindCeiling: 2.5 },
      bufferPercent: 101,
      breaks: { afterSeconds: 0 },
      monotony: { countedOver: 'kind', runLength: 0, penalty: -1 },
      stops: { firstStopMinWalkSeconds: -1 },
      search: { iterations: -1, returnAfter: 0, maxRemoved: 65_537, maxMoves: 0, coreSteps: 0.5 },
      options: {
        profiles: [{ character: 'classic', unusualShift: 101, timeSharePercent: 0 }],
        followTheLean: false,
        maxSharedPercent: 100,
        firstMaxSharePercent: 0,
        minPercentOfFirst: 101,
        attempts: 0,
        limit: 0,
      },
      reasons: { themes: -1 },
      party: { rounds: 9, leanPercent: 0 },
      relaxations: { startShiftTries: 1.5 },
    });

    expect(faults).toHaveLength(28);
    expect(new Set(faults).size).toBe(28);
  });

  it('cannot do without a profile of an option', () => {
    expect(
      plannerConfigFaults({
        ...currentPlannerConfig,
        options: { ...currentPlannerConfig.options, profiles: [] },
      }),
    ).toEqual(['There is at least one profile of an option.']);
  });

  it('gives each of the first options a character of its own', () => {
    const characters = currentPlannerConfig.options.profiles.map((profile) => profile.character);

    expect(new Set(characters).size).toBe(characters.length);
    expect(characters.length).toBeGreaterThanOrEqual(FIRST_OPTIONS);
  });

  it('accepts a search of no iterations: the Route is then the first one built', () => {
    expect(
      plannerConfigFaults({
        ...currentPlannerConfig,
        search: { ...currentPlannerConfig.search, iterations: 0 },
      }),
    ).toEqual([]);
  });

  it('refuses a weight of popularity that would leave whole numbers', () => {
    expect(
      plannerConfigFaults({ ...currentPlannerConfig, popularityWeight: 1_000_000_000 }),
    ).toHaveLength(1);
  });
});
