import { describe, expect, it } from 'vitest';

import {
  bufferSecondsOf,
  currentPlannerConfig,
  plannerConfigById,
  plannerConfigFaults,
  plannerConfigs,
} from './config.ts';

describe('the planner configuration', () => {
  it('holds every number of the planner that is not in a request', () => {
    expect(currentPlannerConfig).toEqual({
      id: 'planner-1',
      scoreScale: 1_000_000,
      popularityWeight: 250,
      preselection: { limit: 150, kindCeiling: 50 },
      bufferPercent: 10,
      breaks: { afterSeconds: 3 * 3600 },
      monotony: { runLength: 3 },
      search: {
        iterations: 100,
        returnAfter: 20,
        maxRemoved: 3,
        maxMoves: 1000,
        coreSteps: 20_000,
      },
    });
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
      expect(Object.isFrozen(config.search)).toBe(true);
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
      preselection: { limit: 0, kindCeiling: 2.5 },
      bufferPercent: 101,
      breaks: { afterSeconds: 0 },
      monotony: { runLength: 0 },
      search: { iterations: -1, returnAfter: 0, maxRemoved: 65_537, maxMoves: 0, coreSteps: 0.5 },
    });

    expect(faults).toHaveLength(13);
    expect(new Set(faults).size).toBe(13);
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
