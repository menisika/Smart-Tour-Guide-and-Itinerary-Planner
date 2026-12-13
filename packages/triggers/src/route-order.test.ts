import { describe, expect, it } from 'vitest';

import { advanceAll, startOuting } from './advance.ts';
import { defaultTriggerConfig } from './config.ts';
import type { TriggerEvent, TriggerPlace } from './state.ts';
import { distanceMeters } from './geometry.ts';
import { planPlace, syntheticTrack } from './synthetic-track.ts';
import { fixtures, nth } from './testing/fixtures.ts';

type RouteEvent = Extract<TriggerEvent, { type: 'passed' | 'replanning-offered' }>;
const isRouteEvent = (event: TriggerEvent): event is RouteEvent =>
  event.type === 'passed' || event.type === 'replanning-offered';

function routeEvents(places: readonly TriggerPlace[], fixes: Parameters<typeof advanceAll>[1]) {
  const state = startOuting({ travelMode: 'foot', config: defaultTriggerConfig, places });
  return advanceAll(state, fixes).events.filter(isRouteEvent);
}

describe('T8 — a Place that was passed is marked "skipped — listen anyway?"', () => {
  it('passAtFortyMetres: passing 40 m to the side marks the Place, once', () => {
    const { places, track } = fixtures.passAtFortyMetres;

    expect(routeEvents(places, track.fixes)).toMatchObject([
      { type: 'passed', sceneId: 'place-a', placeIds: ['place-a'] },
    ]);
  });

  it('passAtFortyMetres: the mark falls once the Party is beyond 1.5 × three radii', () => {
    const { places, track } = fixtures.passAtFortyMetres;
    const [passed] = routeEvents(places, track.fixes);
    const index = track.fixes.findIndex((item) => item.timestampMs === passed?.atMs);
    const place = nth(places, 0);

    expect(distanceMeters(place, nth(track.fixes, index))).toBeGreaterThan(112.5);
    expect(distanceMeters(place, nth(track.fixes, index - 1))).toBeLessThanOrEqual(112.5);
    expect(nth(track.fixes, index).longitude).toBeGreaterThan(place.longitude);
  });

  it('a fix that wavers at the edge of the passing distance passes nothing', () => {
    const place = planPlace('place-a', { east: 100, north: 0 });
    const track = syntheticTrack({ description: 'Wavers 70–80 m from a Place.' }, [
      { kind: 'walk', to: { east: 30, north: 0 } },
      { kind: 'jump', east: -10, north: 0 },
      { kind: 'stand', seconds: 1 },
      { kind: 'stand', seconds: 1 },
      { kind: 'jump', east: -10, north: 0 },
      { kind: 'stand', seconds: 1 },
      { kind: 'walk', to: { east: 100, north: 0 } },
      { kind: 'stand', seconds: 5 },
    ]);

    expect(routeEvents([place], track.fixes)).toEqual([]);
  });

  it('farFromEveryPlace: a Place the Party never came near is not passed', () => {
    const { places, track } = fixtures.farFromEveryPlace;
    expect(routeEvents(places, track.fixes)).toEqual([]);
  });

  it('twoPlacesApart: Places arrived at are not passed', () => {
    const { places, track } = fixtures.twoPlacesApart;
    expect(routeEvents(places, track.fixes)).toEqual([]);
  });

  it('does not interrupt what plays: a passed Place starts and queues nothing', () => {
    const { places, track } = fixtures.passAtFortyMetres;
    const state = startOuting({ travelMode: 'foot', config: defaultTriggerConfig, places });
    const { events, state: after } = advanceAll(state, track.fixes);

    expect(events.map((event) => event.type)).toEqual(['passed']);
    expect(after.stories).toMatchObject({ playing: null, queue: [] });
    expect(after.route.passed).toEqual(['place-a']);
  });

  it('passes only the Place the Party heads for, not one further along the Route', () => {
    // The Route goes first to a Place 500 m away; the walk passes 40 m from
    // the second Place, which comes later on the Route.
    const { places, track } = fixtures.passAtFortyMetres;
    const first = planPlace('place-first', { east: 0, north: 500 });

    expect(routeEvents([first, ...places], track.fixes)).toEqual([]);
  });
});

describe('T9 — arriving out of order is allowed, and replanning is offered', () => {
  it('shortcutPastThePlaceBetween: arriving at the third offers replanning for the second', () => {
    const { places, track } = fixtures.shortcutPastThePlaceBetween;
    const state = startOuting({ travelMode: 'foot', config: defaultTriggerConfig, places });
    const { events } = advanceAll(state, track.fixes);
    const offer = events.findIndex((event) => event.type === 'replanning-offered');

    expect(events[offer]).toMatchObject({
      type: 'replanning-offered',
      sceneId: 'place-c',
      skipped: ['place-b'],
    });
    // The arrival stands: it comes first, and its Story starts as at any arrival.
    expect(events[offer - 1]).toMatchObject({ type: 'arrived', sceneId: 'place-c' });
    expect(events.filter((event) => event.type === 'story-start')).toHaveLength(1);
  });

  it('inTheOrderOfTheRoute: arriving in order offers nothing', () => {
    const { places, track } = fixtures.inTheOrderOfTheRoute;
    expect(routeEvents(places, track.fixes)).toEqual([]);
  });

  it('backToThePlaceLeftBehind: coming back to the Place left behind offers nothing more', () => {
    const { places, track } = fixtures.backToThePlaceLeftBehind;
    const events = routeEvents(places, track.fixes);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'replanning-offered', sceneId: 'place-c' });
  });

  it('a first arrival past the start offers replanning for the Places before it', () => {
    const { places, track } = fixtures.twoPlacesApart;
    // The Route lists the second Place first: arriving at the first one skips it.
    const reversed = [nth(places, 1), nth(places, 0)];
    const offers = routeEvents(reversed, track.fixes.slice(0, 120));

    expect(offers).toMatchObject([
      { type: 'replanning-offered', sceneId: 'place-a', skipped: ['place-b'] },
    ]);
  });
});
