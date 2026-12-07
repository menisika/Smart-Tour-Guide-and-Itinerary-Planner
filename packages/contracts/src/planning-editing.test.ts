import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { readJournalEntry } from './journal.ts';
import {
  carriedLegLines,
  editResultOf,
  entryEditSchema,
  placesOfEditedRoute,
  reducedProblem,
  routeEditRequestSchema,
  sameEditResult,
  serverEditSchema,
  stopKey,
} from './planning-editing.ts';
import type { RoutePlace } from './planning-wire.ts';
import { routeVersionEditedV1Schema, routeVersionSchema } from './saved-routes.ts';
import {
  planningProblemArbitrary,
  routeEntryArbitrary,
  routeVersionArbitrary,
} from './testing/index.ts';

const VERSION = '7d0c3b5e-3c55-4b8e-9d2c-0d5c6b1f0a11';
const PARENT = '1f2e3d4c-5b6a-4987-8a6b-5c4d3e2f1a00';
const ROUTE = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

function editedEntry(edit: unknown): {
  type: string;
  version: number;
  payload: Record<string, unknown>;
} {
  return {
    type: 'route.version-edited',
    version: 1,
    payload: {
      routeId: ROUTE,
      versionId: VERSION,
      parentVersionId: PARENT,
      createdAt: 1_800_000_000,
      edit,
      result: { stops: [{ type: 'place', placeId: 'place-a' }], finishAt: 1_800_003_600 },
    },
  };
}

describe('the entry of an edit', () => {
  it('No journal entry of an edit holds a coordinate: the Custom Place is adopted by identifier', () => {
    const custom = {
      op: 'custom',
      name: 'Bench by the pond',
      locale: 'en',
      point: { latitude: 1.5, longitude: 2.5 },
      visitSeconds: 1200,
      atIndex: 1,
    };
    // The point goes to the endpoint that computes the edit, and nowhere else.
    expect(serverEditSchema.safeParse(custom).success).toBe(true);
    expect(entryEditSchema.safeParse(custom).success).toBe(false);
    expect(readJournalEntry(editedEntry(custom))).toEqual({
      ok: false,
      code: 'journal.entry-invalid',
    });

    // The entry names the edit the server kept, and holds no point beside it.
    const adopt = { op: 'adopt', editId: VERSION };
    expect(readJournalEntry(editedEntry(adopt))).toMatchObject({ ok: true });
    for (const extra of [
      { point: { latitude: 1.5, longitude: 2.5 } },
      { latitude: 1.5, longitude: 2.5 },
      { location: [2.5, 1.5] },
    ]) {
      expect(readJournalEntry(editedEntry({ ...adopt, ...extra }))).toEqual({
        ok: false,
        code: 'journal.entry-invalid',
      });
    }
  });

  it('refuses a server-computed edit stated as an edit of the device', () => {
    for (const edit of [{ op: 'add', placeId: 'place-a', atIndex: 0 }, { op: 'rebuild' }]) {
      expect(entryEditSchema.safeParse(edit).success).toBe(false);
    }
  });

  it('holds only whole numbers, and refuses a coordinate added to any generated edit entry', () => {
    fc.assert(
      fc.property(
        routeEntryArbitrary.filter((entry) => entry.type === 'route.version-edited'),
        (entry) => {
          expect(routeVersionEditedV1Schema.parse(entry.payload)).toEqual(entry.payload);
          const payload = entry.payload as { edit: object; result: object };
          expect(
            readJournalEntry({
              ...entry,
              payload: { ...payload, edit: { ...payload.edit, latitude: 1.5 } },
            }),
          ).toEqual({ ok: false, code: 'journal.entry-invalid' });
          expect(
            readJournalEntry({
              ...entry,
              payload: { ...payload, result: { ...payload.result, finishAt: 1.5 } },
            }),
          ).toEqual({ ok: false, code: 'journal.entry-invalid' });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('what an edit gives', () => {
  it('compares two results by their stops in order and their finish', () => {
    const route = {
      stops: [
        { type: 'place' as const, placeId: 'a' },
        { type: 'break' as const, breakId: 'b' },
      ],
      finishAt: 100,
    };
    const result = editResultOf(route);
    expect(result).toEqual({
      stops: [
        { type: 'place', placeId: 'a' },
        { type: 'break', breakId: 'b' },
      ],
      finishAt: 100,
    });
    expect(sameEditResult(result, editResultOf(route))).toBe(true);
    expect(sameEditResult(result, { ...result, finishAt: 101 })).toBe(false);
    expect(sameEditResult(result, { ...result, stops: [...result.stops].reverse() })).toBe(false);
    // A Place and a Break option of the same identifier are not one stop.
    expect(
      sameEditResult(result, {
        ...result,
        stops: [
          { type: 'break', breakId: 'a' },
          { type: 'break', breakId: 'b' },
        ],
      }),
    ).toBe(false);
  });
});

describe('reducedProblem', () => {
  it('keeps the candidates asked for, in that order, with their times among them and the ends', () => {
    fc.assert(
      fc.property(planningProblemArbitrary(), fc.nat(), (problem, seed) => {
        const refs = problem.candidates.map((candidate) =>
          candidate.type === 'place'
            ? { type: 'place' as const, placeId: candidate.placeId }
            : { type: 'break' as const, breakId: candidate.breakId },
        );
        const keep = refs.filter((_, index) => (seed >> index) % 2 === 0).reverse();
        const reduced = reducedProblem(problem, keep);
        const nodeOf = (key: string): number => {
          if (key === 'start') return 0;
          if (key === 'finish') return 1;
          return refs.findIndex((ref) => stopKey(ref) === key) + 2;
        };
        const keys = ['start', 'finish', ...keep.map(stopKey)];

        expect(reduced.candidates.map((candidate) => candidate.type)).toEqual(
          keep.map((ref) => ref.type),
        );
        keys.forEach((from, row) => {
          keys.forEach((to, column) => {
            expect(reduced.travel.seconds[row]?.[column]).toBe(
              problem.travel.seconds[nodeOf(from)]?.[nodeOf(to)],
            );
          });
        });
        const kept = new Set(keep.map(stopKey));
        expect(reduced.pinnedPlaceIds).toEqual(
          problem.pinnedPlaceIds.filter((placeId) => kept.has(`place:${placeId}`)),
        );
      }),
      { numRuns: 100 },
    );
  });
});

describe('the Places of an edited Route', () => {
  const place = (placeId: string): RoutePlace => ({
    placeId,
    kindId: 'kind-a',
    role: 'stop',
    experience: 'outside',
    status: 'open',
    location: { latitude: 1, longitude: 1 },
    names: [{ locale: 'en', name: placeId }],
  });

  it('keeps a Place the Route no longer stops at among the spare ones, so the history names it', () => {
    const split = placesOfEditedRoute(
      [
        { type: 'place', placeId: 'c' },
        { type: 'break', breakId: 'cafe-break' },
      ],
      ['a', 'b', 'c', 'cafe'],
      [place('a'), place('b'), place('c'), place('cafe')],
      new Map([['cafe-break', 'cafe']]),
    );
    expect(split.places.map((item) => item.placeId)).toEqual(['c', 'cafe']);
    expect(split.breaks).toEqual([{ breakId: 'cafe-break', placeId: 'cafe' }]);
    expect(split.spares.map((item) => item.placeId)).toEqual(['a', 'b']);
  });

  it('carries the line of a leg whose two ends stay, and none for a leg the edit made', () => {
    const line = (n: number): [number, number][] => [
      [n, n],
      [n + 1, n + 1],
    ];
    const a = { type: 'place' as const, placeId: 'a' };
    const b = { type: 'place' as const, placeId: 'b' };
    const c = { type: 'place' as const, placeId: 'c' };
    expect(carriedLegLines([a, b, c], [line(0), line(1), line(2), line(3)], [a, c])).toEqual([
      line(0),
      null,
      line(3),
    ]);
  });
});

describe('the version of a Route', () => {
  it('refuses what its edits are computed with when a stop is no candidate of it', () => {
    const [version] = fc.sample(routeVersionArbitrary, { seed: 3, numRuns: 1 });
    const [problem] = fc.sample(planningProblemArbitrary({ maxCandidates: 0 }), {
      seed: 3,
      numRuns: 1,
    });
    if (version === undefined || problem === undefined) throw new Error('Nothing was generated.');
    const withStops = version.route.stops.length > 0;
    expect(
      routeVersionSchema.safeParse({ ...version, travel: { problem, spares: [] } }).success,
    ).toBe(!withStops);
  });

  it('is what the endpoint of server-computed edits takes as its base, with or without a ground', () => {
    fc.assert(
      fc.property(routeVersionArbitrary, (version) => {
        const base = {
          versionId: version.versionId,
          requestId: version.requestId,
          request: version.request,
          versions: version.versions,
          route: version.route,
          places: version.places,
          breaks: version.breaks,
        };
        expect(routeEditRequestSchema.safeParse({ base, edit: { op: 'rebuild' } }).success).toBe(
          true,
        );
      }),
      { numRuns: 50 },
    );
  });
});
