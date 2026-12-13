import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { startOuting } from './advance.ts';
import { defaultTriggerConfig } from './config.ts';
import type { TriggerEvent } from './state.ts';
import { fixtures, nth } from './testing/fixtures.ts';
import { type Cue, fixOfEvent, heard, runScript } from './testing/script.ts';
import { outingArbitrary } from './testing/track-arbitraries.ts';
import { markVisited, roundedToFiveMinutes, VISIT_ROUNDING_MS } from './visits.ts';

type Visit = Extract<TriggerEvent, { type: 'visit' }>;
const visits = (events: readonly TriggerEvent[]): Visit[] =>
  events.filter((event): event is Visit => event.type === 'visit');

const STORY_MS = 60_000;

describe('the Visit rule, first branch — a trigger and a stay', () => {
  it('stayOfAMinute: a stay of 70 s at a visit planned at ten minutes is a Visit', () => {
    const { places, track } = fixtures.stayOfAMinute;
    const { events } = runScript(places, track.fixes);
    const arrival = nth(
      events.flatMap((event) => (event.type === 'arrived' ? [event] : [])),
      0,
    );
    const visit = nth(visits(events), 0);

    expect(visits(events)).toHaveLength(1);
    expect(visit).toMatchObject({ placeId: 'place-a', method: 'stay', heardPercent: 0 });
    // Decided at the first fix a minute after the arrival.
    expect(visit.roundedAtMs).toBe(roundedToFiveMinutes(arrival.atMs + 60_000));
  });

  it('walkThroughAtTenMinutes: walking through, under a minute inside, is none', () => {
    const { places, track } = fixtures.walkThroughAtTenMinutes;
    expect(visits(runScript(places, track.fixes).events)).toEqual([]);
  });

  it('shortStayAtAShortVisit: 30 % of a visit planned at 100 s is enough', () => {
    const { places, track } = fixtures.shortStayAtAShortVisit;
    expect(visits(runScript(places, track.fixes).events)).toMatchObject([
      { placeId: 'place-a', method: 'stay' },
    ]);
  });

  it('runThroughAShortVisit: under 30 s inside at a visit planned at 100 s is none', () => {
    const { places, track } = fixtures.runThroughAShortVisit;
    expect(visits(runScript(places, track.fixes).events)).toEqual([]);
  });

  it('passAtFortyMetres: no trigger, no Visit by stay', () => {
    const { places, track } = fixtures.passAtFortyMetres;
    expect(visits(runScript(places, track.fixes).events)).toEqual([]);
  });

  it('carries the share of the Story heard by then', () => {
    const { places, track } = fixtures.stayOfAMinute;
    const atA = fixOfEvent(places, track.fixes, 'arrived', 'place-a');
    const cues: Cue[] = [{ afterFix: atA + 1, input: heard('place-a', 15_000, STORY_MS) }];

    expect(visits(runScript(places, track.fixes, cues).events)).toMatchObject([
      { method: 'stay', heardPercent: 25 },
    ]);
  });
});

describe('the Visit rule, second branch — half the Story heard within two radii', () => {
  const after = (fixture: typeof fixtures.listeningAcrossTheStreet, shares: readonly number[]) =>
    runScript(
      fixture.places,
      fixture.track.fixes,
      shares.map((share, index) => ({
        afterFix: fixture.track.fixes.length - 20 + index,
        input: heard('place-a', (STORY_MS * share) / 100, STORY_MS),
      })),
    );

  it('listeningAcrossTheStreet: 30 % and 30 % heard 40 m away make a Visit', () => {
    const { events } = after(fixtures.listeningAcrossTheStreet, [30, 30]);

    expect(events.some((event) => event.type === 'arrived')).toBe(false);
    expect(visits(events)).toMatchObject([
      { placeId: 'place-a', method: 'story', heardPercent: 60 },
    ]);
  });

  it('listeningAcrossTheStreet: 40 % heard is not enough', () => {
    expect(visits(after(fixtures.listeningAcrossTheStreet, [20, 20]).events)).toEqual([]);
  });

  it('listeningFarAway: the whole Story heard 200 m away is no Visit', () => {
    const { events, state } = after(fixtures.listeningFarAway, [50, 50]);

    expect(visits(events)).toEqual([]);
    // It is still counted as heard, for the share a later Visit reports.
    expect(state.listening).toMatchObject([
      { placeId: 'place-a', heardMs: STORY_MS, heardNearMs: 0 },
    ]);
  });

  it('ignores a report about a Place the Route does not have, or of nothing heard', () => {
    const { places, track } = fixtures.listeningAcrossTheStreet;
    const { state } = runScript(places, track.fixes);

    expect(heard('place-unknown', 30_000, STORY_MS)(state, 1)).toEqual({ state, events: [] });
    expect(heard('place-a', 0, STORY_MS)(state, 1)).toEqual({ state, events: [] });
    expect(heard('place-a', Number.NaN, STORY_MS)(state, 1)).toEqual({ state, events: [] });
  });
});

describe('the Visit rule, third branch — marked by hand', () => {
  const state = startOuting({
    travelMode: 'foot',
    config: defaultTriggerConfig,
    places: fixtures.passAtFortyMetres.places,
  });

  it('records a Visit by hand, once', () => {
    const marked = markVisited(state, 'place-a', 1_795_000_150_000);

    expect(marked.events).toEqual([
      {
        type: 'visit',
        placeId: 'place-a',
        roundedAtMs: 1_795_000_200_000,
        method: 'manual',
        heardPercent: 0,
      },
    ]);
    expect(markVisited(marked.state, 'place-a', 1_795_000_160_000).events).toEqual([]);
  });

  it('refuses a Place the Route does not have', () => {
    expect(markVisited(state, 'place-unknown', 1).events).toEqual([]);
  });
});

describe('a Visit leaves the device with no position', () => {
  it('rounds the time to the nearest five minutes', () => {
    const fiveMinutes = 1_794_999_900_000;
    expect(fiveMinutes % VISIT_ROUNDING_MS).toBe(0);
    expect(roundedToFiveMinutes(fiveMinutes + 149_999)).toBe(fiveMinutes);
    expect(roundedToFiveMinutes(fiveMinutes + 150_000)).toBe(fiveMinutes + VISIT_ROUNDING_MS);
  });

  it('property: a Visit event never carries a position', () => {
    let withVisit = 0;
    fc.assert(
      fc.property(
        outingArbitrary,
        fc.array(fc.record({ at: fc.nat(), share: fc.integer({ min: 1, max: 60 }) }), {
          maxLength: 6,
        }),
        ({ places, track }, reports) => {
          const cues: Cue[] = reports.flatMap(({ at, share }) => {
            const place = places[at % Math.max(1, places.length)];
            if (place === undefined || track.fixes.length === 0) return [];
            return [
              {
                afterFix: at % track.fixes.length,
                input: heard(place.placeId, (STORY_MS * share) / 100, STORY_MS),
              },
            ];
          });
          const { events } = runScript(places, track.fixes, cues);
          const coordinates = new Set(
            [...places, ...track.fixes].flatMap((point) => [point.latitude, point.longitude]),
          );

          for (const visit of visits(events)) {
            withVisit += 1;
            expect(Object.keys(visit).sort()).toEqual([
              'heardPercent',
              'method',
              'placeId',
              'roundedAtMs',
              'type',
            ]);
            for (const value of Object.values(visit)) {
              if (typeof value === 'number') expect(coordinates.has(value)).toBe(false);
            }
            expect(visit.roundedAtMs % VISIT_ROUNDING_MS).toBe(0);
            expect(visit.heardPercent).toBeGreaterThanOrEqual(0);
            expect(visit.heardPercent).toBeLessThanOrEqual(100);
          }
          // One Visit per Place at most.
          const placeIds = visits(events).map((visit) => visit.placeId);
          expect(new Set(placeIds).size).toBe(placeIds.length);
        },
      ),
      { numRuns: 400, seed: 20261213 },
    );

    // Otherwise the property would hold for rules that never record a Visit.
    expect(withVisit).toBeGreaterThan(100);
  });
});
