import { describe, expect, it } from 'vitest';

import { isRejectedAsStop } from './nested-stops.ts';

describe('isRejectedAsStop', () => {
  it('rejects a nested Place that positioning cannot find', () => {
    expect(isRejectedAsStop({ parentTerritoryId: '12', manual: true })).toBe(true);
  });

  it('keeps a nested Place that stands outdoors', () => {
    expect(isRejectedAsStop({ parentTerritoryId: '12', manual: false })).toBe(false);
  });

  it('keeps a Place inside no Territory, manual or not: its Story is offered by a prompt', () => {
    expect(isRejectedAsStop({ parentTerritoryId: null, manual: true })).toBe(false);
    expect(isRejectedAsStop({ parentTerritoryId: null, manual: false })).toBe(false);
  });
});
