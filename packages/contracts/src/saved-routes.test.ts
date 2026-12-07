import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  currentRouteVersion,
  routeEntrySchema,
  routeNameSchema,
  routeVersionSchema,
  type RouteVersion,
  type RouteVersionLineage,
} from './saved-routes.ts';
import { routeEntryArbitrary, routeVersionArbitrary } from './testing/index.ts';

type Path = readonly (string | number)[];

/** Every place in a value where a number stands. */
function numberPaths(value: unknown, path: Path = []): Path[] {
  if (typeof value === 'number') return [path];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => numberPaths(item, [...path, index]));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => numberPaths(item, [...path, key]));
  }
  return [];
}

/** A copy of `value` with the number at `path` moved off the integers by a half. */
function withFraction(value: unknown, path: Path): unknown {
  const [head, ...rest] = path;
  if (head === undefined) return (value as number) + 0.5;
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => (index === head ? withFraction(item, rest) : item));
  }
  const record = value as Record<string, unknown>;
  return { ...record, [head]: withFraction(record[head], rest) };
}

const fieldName = (path: Path): string => path.filter((part) => typeof part === 'string').join('.');

/** A version with a fixed shape, for the cases a generator would rarely hit. */
function sampleVersion(predicate: (version: RouteVersion) => boolean): RouteVersion {
  const [version] = fc.sample(routeVersionArbitrary.filter(predicate), { seed: 11, numRuns: 1 });
  if (version === undefined) throw new Error('No version was generated.');
  return version;
}

describe('routeVersionSchema', () => {
  it('round-trips every generated version unchanged, through JSON too', () => {
    fc.assert(
      fc.property(routeVersionArbitrary, (version) => {
        expect(routeVersionSchema.parse(version)).toEqual(version);
        expect(routeVersionSchema.parse(JSON.parse(JSON.stringify(version)))).toEqual(version);
      }),
      { numRuns: 300 },
    );
  });

  it('holds coordinates only in the walking lines, the Places and the start and finish asked for', () => {
    const coordinates = [
      'legLines',
      'places.location.latitude',
      'places.location.longitude',
      'request.start.centerLatitude',
      'request.start.centerLongitude',
      'request.start.latitude',
      'request.start.longitude',
      'request.finish.centerLatitude',
      'request.finish.centerLongitude',
      'request.finish.latitude',
      'request.finish.longitude',
    ];
    const tried = new Set<string>();

    fc.assert(
      fc.property(routeVersionArbitrary, (version) => {
        for (const path of numberPaths(version)) {
          const name = fieldName(path);
          if (coordinates.includes(name)) continue;
          tried.add(name);
          if (routeVersionSchema.safeParse(withFraction(version, path)).success) {
            throw new Error(`A fraction was accepted in ${path.join('.')}`);
          }
        }
      }),
      { numRuns: 100 },
    );

    for (const field of ['createdAt', 'checkedAt', 'route.startAt', 'route.legs.travelSeconds']) {
      expect(tried.has(field), field).toBe(true);
    }
  });

  it('refuses a version whose lines do not match its legs', () => {
    const version = sampleVersion(() => true);
    expect(routeVersionSchema.safeParse(version).success).toBe(true);
    expect(
      routeVersionSchema.safeParse({ ...version, legLines: version.legLines.slice(1) }).success,
    ).toBe(false);
  });

  it('lets an edited version miss a line and list violations, and a planned one neither list', () => {
    const edited = sampleVersion((version) => version.route.origin === 'edited');
    const planned = sampleVersion((version) => version.route.origin === 'planner');
    const violation = {
      code: 'over-time-budget' as const,
      stopIndex: null,
      candidateId: null,
      seconds: 720,
      dealbreaker: null,
    };

    expect(
      routeVersionSchema.safeParse({
        ...edited,
        legLines: edited.legLines.map(() => null),
        violations: [violation],
      }).success,
    ).toBe(true);
    expect(routeVersionSchema.safeParse({ ...planned, violations: [violation] }).success).toBe(
      false,
    );
  });

  it('accepts a version saved by S1.2-01, which carries nothing its edits are computed with', () => {
    const version = sampleVersion(() => true);
    const saved = { ...version };
    delete saved.travel;
    delete saved.change;

    expect(routeVersionSchema.safeParse(saved).success).toBe(true);
    expect(routeVersionSchema.safeParse({ ...version, travel: { any: ['shape'] } }).success).toBe(
      false,
    );
    expect(routeVersionSchema.safeParse({ ...version, travelTimes: [] }).success).toBe(false);
  });
});

describe('currentRouteVersion', () => {
  const version = (
    versionId: string,
    parentVersionId: string | null,
    createdAt: number,
  ): RouteVersionLineage => ({ versionId, parentVersionId, createdAt });

  it('is the last of one chain, even when a clock went back', () => {
    const first = version('a', null, 100);
    const second = version('b', 'a', 50);
    expect(currentRouteVersion([second, first])).toBe(second);
  });

  it('keeps both of two diverging versions and makes the later current', () => {
    const root = version('root', null, 100);
    const onPhone = version('phone', 'root', 300);
    const onTablet = version('tablet', 'root', 200);
    expect(currentRouteVersion([root, onPhone, onTablet])).toBe(onPhone);
    expect(currentRouteVersion([root, onTablet])).toBe(onTablet);
  });

  it('breaks a tie of the same second by the identifier, whatever the order given', () => {
    const left = version('0b', 'root', 200);
    const right = version('0a', 'root', 200);
    const root = version('root', null, 100);
    expect(currentRouteVersion([root, left, right])).toBe(left);
    expect(currentRouteVersion([right, left, root])).toBe(left);
  });

  it('has none for no versions', () => {
    expect(currentRouteVersion([])).toBeNull();
  });
});

describe('routeNameSchema', () => {
  it('takes one line of text up to its length, and nothing padded or empty', () => {
    expect(routeNameSchema.safeParse('Вечер у реки').success).toBe(true);
    expect(routeNameSchema.safeParse('x'.repeat(100)).success).toBe(true);
    expect(routeNameSchema.safeParse('x'.repeat(101)).success).toBe(false);
    expect(routeNameSchema.safeParse('').success).toBe(false);
    expect(routeNameSchema.safeParse('trailing ').success).toBe(false);
    expect(routeNameSchema.safeParse('tab\there').success).toBe(false);
  });
});

describe('routeEntrySchema (what the web build sends)', () => {
  it('reads every generated entry unchanged', () => {
    fc.assert(
      fc.property(routeEntryArbitrary, (entry) => {
        expect(routeEntrySchema.parse(JSON.parse(JSON.stringify(entry)))).toEqual(entry);
      }),
      { numRuns: 300 },
    );
  });

  it('refuses a version it does not know and a field the payload does not have', () => {
    const [entry] = fc.sample(routeEntryArbitrary, { seed: 5, numRuns: 1 });
    if (entry === undefined) throw new Error('No entry was generated.');

    expect(routeEntrySchema.safeParse({ ...entry, version: 2 }).success).toBe(false);
    expect(
      routeEntrySchema.safeParse({ ...entry, payload: { ...entry.payload, latitude: 53 } }).success,
    ).toBe(false);
  });
});
