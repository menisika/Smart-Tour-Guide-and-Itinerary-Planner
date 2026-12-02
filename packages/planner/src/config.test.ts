import { describe, expect, it } from 'vitest';

import {
  currentPlannerConfig,
  plannerConfigById,
  plannerConfigFaults,
  plannerConfigs,
} from './config.ts';

describe('the planner configuration', () => {
  it('holds the score scale, the weight of popularity, the limit and the ceiling per kind', () => {
    expect(currentPlannerConfig).toEqual({
      id: 'planner-1',
      scoreScale: 1_000_000,
      popularityWeight: 250,
      preselection: { limit: 150, kindCeiling: 50 },
    });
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
    });

    expect(faults).toHaveLength(5);
  });

  it('refuses a weight of popularity that would leave whole numbers', () => {
    expect(
      plannerConfigFaults({ ...currentPlannerConfig, popularityWeight: 1_000_000_000 }),
    ).toHaveLength(1);
  });
});
