import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { advanceAll } from './advance.ts';
import type { PositionFix, TriggerState } from './state.ts';
import { fixtures, nth } from './testing/fixtures.ts';
import { type Cue, fixOfEvent, heard, runScript } from './testing/script.ts';
import { outingArbitrary } from './testing/track-arbitraries.ts';
import { offsetMeters } from './geometry.ts';

/**
 * `OUT-12`, the half of S1: when the Party strays from the Route, however far
 * and for however long, the Outing is never reset — no Visit, no automatic
 * start, nothing heard and no place on the Route is lost. Showing the way
 * back is S4.1-02.
 */

/** What the Outing remembers, which straying must never take away. */
function memory(state: TriggerState) {
  return {
    autoStarted: state.autoStarted,
    prompted: state.prompted,
    visited: state.visited,
    listening: state.listening,
    reached: state.route.reached,
    passed: state.route.passed,
    furthest: state.route.furthest,
    playing: state.stories.playing,
    offered: state.stories.offered,
  };
}

describe('OUT-12 — straying never resets the Outing', () => {
  const { places, track } = fixtures.strayFarAndComeBack;
  const atA = fixOfEvent(places, track.fixes, 'arrived', 'place-a');
  const cues: Cue[] = [{ afterFix: atA + 1, input: heard('place-a', 20_000, 60_000) }];
  const { events, state } = runScript(places, track.fixes, cues);

  it('strayFarAndComeBack: keeps the one Visit and the one automatic start', () => {
    expect(events.filter((event) => event.type === 'visit')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'story-start')).toHaveLength(1);
    // It left and came back: a second arrival, which starts nothing again (T4).
    expect(events.filter((event) => event.type === 'arrived')).toMatchObject([
      { autoStart: ['place-a'] },
      { autoStart: [] },
    ]);
  });

  it('strayFarAndComeBack: keeps what was heard of the Story, and the Story playing', () => {
    expect(state.listening).toEqual([
      { placeId: 'place-a', durationMs: 60_000, heardMs: 20_000, heardNearMs: 20_000 },
    ]);
    expect(state.stories.playing).toBe('place-a');
  });

  it('strayFarAndComeBack: the 3 km away and the ten silent minutes add no event but the leaving', () => {
    const away = track.fixes.findIndex(
      (fix: PositionFix) => fix.longitude > nth(places, 0).longitude + 0.01,
    );
    const back = track.fixes.findLastIndex(
      (fix: PositionFix) => fix.longitude > nth(places, 0).longitude + 0.01,
    );
    const before = runScript(places, track.fixes.slice(0, away), cues);
    const during = advanceAll(before.state, track.fixes.slice(away, back + 1));

    expect(during.events.map((event) => event.type)).toEqual([]);
    expect(memory(during.state)).toEqual(memory(before.state));
  });

  it('property: an excursion of any length and distance loses nothing the Outing remembers', () => {
    fc.assert(
      fc.property(
        outingArbitrary,
        fc.nat(),
        fc.integer({ min: 1, max: 50 }),
        fc.integer({ min: 2, max: 400 }),
        fc.integer({ min: 0, max: 7200 }),
        ({ places: outing, track: walk }, at, kilometres, fixes, silentSeconds) => {
          if (walk.fixes.length === 0) return;
          const cut = at % walk.fixes.length;
          const before = advanceAll(
            runScript(outing, []).state,
            walk.fixes.slice(0, cut + 1),
          ).state;
          const last = nth(walk.fixes, cut);

          // Far beyond every Place, every radius and every passing distance.
          const excursion: PositionFix[] = Array.from({ length: fixes }, (_, index) => ({
            ...offsetMeters(last, kilometres * 1000 + 10_000, index),
            timestampMs: last.timestampMs + (silentSeconds + index + 1) * 1000,
            accuracyMeters: 8,
          }));
          const after = advanceAll(before, excursion);

          const remembered = memory(before);
          const kept = memory(after.state);
          for (const key of ['autoStarted', 'prompted', 'visited', 'reached', 'passed'] as const) {
            expect(kept[key]).toEqual(expect.arrayContaining([...remembered[key]]));
          }
          expect(kept.listening).toEqual(remembered.listening);
          expect(kept.furthest).toBe(remembered.furthest);
          expect(kept.playing).toBe(remembered.playing);
          expect(kept.offered).toEqual(expect.arrayContaining([...remembered.offered]));
          // Far away, the only things that can happen are leaving, what leaving
          // offers, the Place headed for marked as passed (T8), and the Visit a
          // stay that ends there has earned.
          for (const event of after.events) {
            expect(['left', 'tell-me-on-the-way', 'passed', 'visit']).toContain(event.type);
            if (event.type === 'visit') expect(event.method).toBe('stay');
          }
        },
      ),
      { numRuns: 300, seed: 20261214 },
    );
  });
});
