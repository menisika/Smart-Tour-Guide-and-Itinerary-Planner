import { routeRequestSchema } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { PARTY_UNUSUAL_PERCENT, partyRouteRequest } from './party-request.ts';

const outing = {
  cityId: 'city-1',
  startAt: 1_900_000_000,
  durationSeconds: 3 * 3600,
  meetingPoint: { latitude: 10.5, longitude: 20.25 },
  meetingPointName: null,
  mode: 'quiet' as const,
  travelMode: 'foot' as const,
};

describe('the Route request of a Party (PTY-7, RTE-16)', () => {
  it('holds one member per answer, with their liked themes, Dealbreakers and pace, in the order given', () => {
    const request = partyRouteRequest(outing, [
      {
        memberId: '00000000-0000-4000-8000-000000000001',
        answer: {
          name: 'A',
          language: 'ru',
          likedThemes: ['history', 'nature'],
          dealbreakers: ['no-alcohol'],
          pace: 'brisk',
          wish: 'по набережной',
        },
      },
      {
        memberId: '00000000-0000-4000-8000-000000000002',
        answer: {
          name: 'B',
          language: 'en',
          likedThemes: [],
          dealbreakers: [],
          pace: 'relaxed',
          wish: null,
        },
      },
    ]);

    expect(routeRequestSchema.parse(request)).toEqual(request);
    expect(request.members).toEqual([
      {
        memberId: '00000000-0000-4000-8000-000000000001',
        interests: [
          { themeId: 'history', attitude: 'like' },
          { themeId: 'nature', attitude: 'like' },
        ],
        dealbreakers: ['no-alcohol'],
        pace: 'brisk',
      },
      {
        memberId: '00000000-0000-4000-8000-000000000002',
        interests: [],
        dealbreakers: [],
        pace: 'relaxed',
      },
    ]);
    // The Wish is kept with the answer, and is no part of the request until it is understood (`RTE-2`).
    expect(JSON.stringify(request)).not.toContain('набережной');
  });

  it('plans at the time and for the length the Organizer set, from the meeting point and back to it', () => {
    const request = partyRouteRequest(outing, []);

    expect(request).toMatchObject({
      cityId: 'city-1',
      travelMode: 'foot',
      when: { kind: 'at', startAt: 1_900_000_000 },
      durationSeconds: 3 * 3600,
      start: { kind: 'point', latitude: 10.5, longitude: 20.25 },
      finish: { kind: 'point', latitude: 10.5, longitude: 20.25 },
      unusualPercent: PARTY_UNUSUAL_PERCENT,
      optionNumber: 0,
    });
  });
});
