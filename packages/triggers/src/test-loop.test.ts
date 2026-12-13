import { describe, expect, it } from 'vitest';

import { advanceAll, startOuting } from './advance.ts';
import { defaultTriggerConfig } from './config.ts';
import { storyEnded } from './stories.ts';
import { planPlace, syntheticTrack } from './synthetic-track.ts';
import { loopPoints, loopWalk, TEST_LOOP_COUNT, TEST_LOOP_RADIUS } from './test-loop.ts';
import type { TriggerEvent } from './state.ts';

describe('the test loop: a test area laid round any point', () => {
  it('stands its Places evenly on the circle, clockwise from north', () => {
    expect(loopPoints({ count: 4, radiusMeters: 100 })).toEqual([
      { east: 0, north: 100 },
      { east: 100, north: 0 },
      { east: 0, north: -100 },
      { east: -100, north: -0 },
    ]);
  });

  it.each([TEST_LOOP_COUNT.min, 6, TEST_LOOP_COUNT.max])(
    'with %i Places at the smallest circle, each Place is a scene of its own',
    (count) => {
      const places = loopPoints({ count, radiusMeters: TEST_LOOP_RADIUS.min }).map((at, index) =>
        planPlace(`test-${index + 1}`, at),
      );
      const state = startOuting({ travelMode: 'foot', config: defaultTriggerConfig, places });
      expect(state.scenes).toHaveLength(count);
    },
  );

  it('its walk arrives at every Place in the order of the Route, with a Visit and a Story each', () => {
    const loop = { count: 6, radiusMeters: 150 };
    const places = loopPoints(loop).map((at, index) => planPlace(`test-${index + 1}`, at));
    const track = syntheticTrack(
      { description: 'The walk of a test loop.', noiseMeters: 3, seed: 7 },
      loopWalk(loop, { standSeconds: 75 }),
    );

    let state = startOuting({ travelMode: 'foot', config: defaultTriggerConfig, places });
    const events: TriggerEvent[] = [];
    for (const fix of track.fixes) {
      const step = advanceAll(state, [fix]);
      state = step.state;
      events.push(...step.events);
      // Each Story is heard to its end before the next Place.
      for (const event of step.events) {
        if (event.type === 'left' && state.stories.playing !== null) {
          const ended = storyEnded(state, state.stories.playing, fix.timestampMs);
          state = ended.state;
          events.push(...ended.events);
        }
      }
    }

    const ids = places.map((place) => place.placeId);
    expect(
      events.filter((event) => event.type === 'arrived').map((event) => event.sceneId),
    ).toEqual(ids);
    expect(
      events.flatMap((event) => (event.type === 'story-start' ? [event.placeId] : [])),
    ).toEqual(ids);
    expect(events.flatMap((event) => (event.type === 'visit' ? [event.placeId] : []))).toEqual(ids);
    expect(
      events.some((event) => event.type === 'passed' || event.type === 'replanning-offered'),
    ).toBe(false);
  });
});
