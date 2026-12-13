import { type MessageKey, translate } from '@promenade/i18n';
import { distanceMeters } from '@promenade/triggers';
import { describe, expect, it } from 'vitest';

import { lineOf } from './check-log';
import { shownLine } from './log-lines';
import {
  NARRATION_BYTES,
  NARRATION_SAMPLE_RATE,
  NARRATION_SECONDS,
  narrationSamples,
  wavOf,
} from './synthetic-narration';
import {
  boundsOf,
  layTestOuting,
  mapRouteOf,
  recordedWalkOf,
  testPlaceNumber,
} from './test-outing';

/** A point given in the test, as the phone would give it: no city is named. */
const anchor = { latitude: 10, longitude: -30 };
const loop = { count: 5, radiusMeters: 200 };

describe('the test Outing, laid round any point', () => {
  const outing = layTestOuting(anchor, loop);

  it('lays its Places on the circle round the point, numbered in the order of the Route', () => {
    expect(outing.places.map((place) => place.placeId)).toEqual([
      'test-1',
      'test-2',
      'test-3',
      'test-4',
      'test-5',
    ]);
    for (const place of outing.places) {
      expect(distanceMeters(anchor, place)).toBeGreaterThan(198);
      expect(distanceMeters(anchor, place)).toBeLessThan(202);
      expect(place.plannedVisitSeconds).toBe(300);
    }
    expect(testPlaceNumber('test-4')).toBe(4);
    expect(testPlaceNumber('place-4')).toBe(0);
  });

  it('is drawn as a Route from the point round the Places and back, each Place marked as it stands', () => {
    const route = mapRouteOf(
      outing,
      { present: ['test-2'], visited: ['test-1'], passed: ['test-3'] },
      (number) => `Test place ${number}`,
    );

    expect(route.legLines).toHaveLength(6);
    expect(route.legLines[0]?.[0]).toEqual([anchor.longitude, anchor.latitude]);
    expect(route.legLines.at(-1)?.[1]).toEqual([anchor.longitude, anchor.latitude]);
    expect(route.stops.map((stop) => stop.state)).toEqual([
      'done',
      'current',
      'skipped',
      'next',
      'next',
    ]);
    expect(route.stops[1]).toMatchObject({ order: 2, label: 'Test place 2', kind: 'place' });
  });

  it('frames the point and every Place', () => {
    const [west, south, east, north] = boundsOf(outing);
    for (const place of [anchor, ...outing.places]) {
      expect(place.longitude).toBeGreaterThan(west);
      expect(place.longitude).toBeLessThan(east);
      expect(place.latitude).toBeGreaterThan(south);
      expect(place.latitude).toBeLessThan(north);
    }
  });

  it('has a recorded walk that goes round it, synthetic and the same every time', () => {
    const walk = recordedWalkOf(outing);

    expect(walk.origin).toBe('synthetic');
    expect(recordedWalkOf(outing)).toEqual(walk);
    for (const place of outing.places) {
      const nearest = Math.min(...walk.fixes.map((fix) => distanceMeters(place, fix)));
      expect(nearest).toBeLessThan(10);
    }
  });
});

describe('the synthetic Narrations', () => {
  it('are forty seconds of 16-bit mono WAV', () => {
    const wav = wavOf(narrationSamples(3));
    const view = new DataView(wav.buffer);
    const text = (at: number) => String.fromCharCode(...wav.slice(at, at + 4));

    expect(wav.length).toBe(NARRATION_BYTES);
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(24, true)).toBe(NARRATION_SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(NARRATION_SAMPLE_RATE * NARRATION_SECONDS * 2);
  });

  it('say their Place by the number of beeps at the start and at the end', () => {
    /** Beeps in a stretch: sound after a silence of a twentieth of a second or more. */
    const beepsIn = (samples: Float32Array) => {
      let beeps = 0;
      let quiet = Number.POSITIVE_INFINITY;
      for (const sample of samples) {
        if (Math.abs(sample) > 0.05) {
          if (quiet >= NARRATION_SAMPLE_RATE / 20) beeps += 1;
          quiet = 0;
        } else {
          quiet += 1;
        }
      }
      return beeps;
    };
    for (const number of [1, 4, 8]) {
      const samples = narrationSamples(number);
      // The beeps take a third of a second each; the tune begins 0.6 s after them.
      const span = Math.round(NARRATION_SAMPLE_RATE * (number * 0.32 + 0.3));
      expect(beepsIn(samples.slice(0, span))).toBe(number);
      expect(beepsIn(samples.slice(samples.length - span))).toBe(number);
    }
  });

  it('differ from one Place to the next', () => {
    expect(narrationSamples(2)).not.toEqual(narrationSamples(3));
  });
});

describe('a line of the log, on the screen and exported', () => {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate('en', key, values);

  it('names the Place, and says when the application was in the background', () => {
    expect(
      shownLine({ atMs: 1, kind: 'auto-start', detail: { place: 'test-2', app: 'background' } }, t),
    ).toEqual({ label: 'Started by itself', note: 'Test place 2 · in the background', is: 'ok' });
  });

  it('shows every change of the audio in words of its own', () => {
    const changes = ['lowered', 'restored', 'paused', 'resumed', 'taken'] as const;
    const lines = changes.map((change) =>
      shownLine({ atMs: 1, kind: 'focus', detail: { change, place: 'test-1' } }, t),
    );

    expect(lines.map((line) => line.label)).toEqual(
      changes.map((change) => t(`check.log.focus.${change}`)),
    );
    expect(new Set(lines.map((line) => line.label)).size).toBe(changes.length);
    expect(lines.every((line) => line.note === 'Test place 1')).toBe(true);
  });

  it('exports the time and the detail, and never a position', () => {
    expect(lineOf({ atMs: Date.UTC(2026, 11, 13), kind: 'fix-gap', detail: { seconds: 20 } })).toBe(
      '{"at":"2026-12-13T00:00:00.000Z","kind":"fix-gap","seconds":20}',
    );
  });
});
