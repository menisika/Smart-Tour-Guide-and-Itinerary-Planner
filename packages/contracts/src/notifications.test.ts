import { describe, expect, it } from 'vitest';

import { notificationIntentSchema, notificationKinds } from './notifications.ts';

const held = {
  kind: 'run-held',
  recipient: { kind: 'administrators' },
  payload: {
    heldRunId: '12',
    regionId: 'region',
    checkId: 'map',
    closures: { would: 41, limit: 20 },
    area: { areaId: 'area', wouldPerMille: 209, limitPerMille: 50 },
    consolePath: '/changes/held/12',
  },
};

describe('an intent to notify', () => {
  it('says what happened and where to look', () => {
    expect(notificationIntentSchema.parse(held)).toEqual(held);
    expect(notificationIntentSchema.parse({ ...held, dueAt: '2030-01-07T12:30:00Z' }).dueAt).toBe(
      '2030-01-07T12:30:00Z',
    );
  });

  it('carries nothing beyond its schema: no position, no words of another person', () => {
    expect(() =>
      notificationIntentSchema.parse({
        ...held,
        payload: { ...held.payload, location: { latitude: 1, longitude: 2 } },
      }),
    ).toThrow();
    expect(() =>
      notificationIntentSchema.parse({ ...held, payload: { ...held.payload, note: 'text' } }),
    ).toThrow();
    expect(() => notificationIntentSchema.parse({ ...held, text: 'text' })).toThrow();
  });

  it('points at a path of the console, and nowhere else', () => {
    for (const consolePath of ['https://elsewhere.test/', 'changes/held/12', '/changes?q=<b>']) {
      expect(() =>
        notificationIntentSchema.parse({ ...held, payload: { ...held.payload, consolePath } }),
      ).toThrow();
    }
  });

  it('knows every kind it lists', () => {
    expect(notificationKinds).toEqual(['run-held']);
    expect(() => notificationIntentSchema.parse({ ...held, kind: 'story-ready' })).toThrow();
  });
});
