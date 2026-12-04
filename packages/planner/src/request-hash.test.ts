import type { PlanningProblem } from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { requestHash } from './request-hash.ts';
import {
  breakOf,
  memberOf,
  placeOf,
  problemOf,
  reordered,
  shuffledOrder,
} from './testing/problems.ts';

const HOUR = 3600;

/** A problem that uses every field the hash reads. */
function sample(): PlanningProblem {
  return problemOf(
    [
      placeOf('place-1', {
        themeScores: [
          { themeId: 'theme-a', value: 700 },
          { themeId: 'theme-b', value: 100 },
        ],
        hours: { confidence: 'known', intervals: [{ opensAt: 1_000_000, closesAt: 1_010_000 }] },
        popularity: 40,
      }),
      placeOf('place-2', { kind: 'kind-b', experience: 'inside' }),
      breakOf('break-1'),
    ],
    {
      party: {
        members: [
          memberOf({
            themeWeights: [{ themeId: 'theme-a', value: 1000 }],
            dealbreakers: ['no-alcohol'],
          }),
        ],
      },
      pinnedPlaceIds: ['place-1'],
      requestedKindIds: ['kind-b'],
    },
  );
}

/** One change of the problem per field: each must change the hash. */
const changes: Readonly<Record<string, (problem: PlanningProblem) => PlanningProblem>> = {
  'the Travel Mode': (problem) => ({ ...problem, travelMode: 'bicycle' }),
  'the start': (problem) => ({ ...problem, startAt: problem.startAt + 1 }),
  'the time budget': (problem) => ({ ...problem, timeBudgetSeconds: 3 * HOUR + 1 }),
  'the buffer': (problem) => ({ ...problem, bufferSeconds: problem.bufferSeconds + 1 }),
  'going inside': (problem) => ({ ...problem, allowInside: !problem.allowInside }),
  'the familiar ↔ unusual setting': (problem) => ({ ...problem, unusualPercent: 51 }),
  'the exclusion of unknown hours': (problem) => ({ ...problem, excludeUnknownHours: true }),
  'the pinned Places': (problem) => ({ ...problem, pinnedPlaceIds: ['place-2'] }),
  'the Break asked for': (problem) => ({ ...problem, break: { required: true } }),
  'a Break the Party would like': (problem) => ({
    ...problem,
    break: { required: false, wanted: true },
  }),
  'the kinds asked for': (problem) => ({ ...problem, requestedKindIds: [] }),
  'the version of the city data': (problem) => ({
    ...problem,
    versions: {
      ...problem.versions,
      cityVersion: { ...problem.versions.cityVersion, versionId: 'version-2' },
    },
  }),
  'the versions of the scores': (problem) => ({
    ...problem,
    versions: { ...problem.versions, scoreVersions: ['scores-2'] },
  }),
  'the planner configuration': (problem) => ({
    ...problem,
    versions: { ...problem.versions, plannerConfigId: 'planner-other' },
  }),
  'the pace of a member': (problem) => ({
    ...problem,
    party: { members: [memberOf({ ...problem.party.members[0], pacePercent: 125 })] },
  }),
  'a weight of a member': (problem) => ({
    ...problem,
    party: {
      members: [
        memberOf({
          ...problem.party.members[0],
          themeWeights: [{ themeId: 'theme-a', value: -1000 }],
        }),
      ],
    },
  }),
  'a Dealbreaker of a member': (problem) => ({
    ...problem,
    party: { members: [memberOf({ ...problem.party.members[0], dealbreakers: [] })] },
  }),
  'a score of a Place': (problem) => ({
    ...problem,
    candidates: problem.candidates.map((candidate) =>
      candidate.type === 'place' && candidate.placeId === 'place-1'
        ? { ...candidate, themeScores: [{ themeId: 'theme-a', value: 701 }] }
        : candidate,
    ),
  }),
  'the category of a Place': (problem) => ({
    ...problem,
    candidates: problem.candidates.map((candidate) =>
      candidate.type === 'place' && candidate.placeId === 'place-1'
        ? { ...candidate, category: 'category-a' }
        : candidate,
    ),
  }),
  'a Place no Source knows': (problem) => ({
    ...problem,
    candidates: problem.candidates.map((candidate) =>
      candidate.type === 'place' && candidate.placeId === 'place-1'
        ? { ...candidate, unknownPopularity: true }
        : candidate,
    ),
  }),
  'the hours of a Place': (problem) => ({
    ...problem,
    candidates: problem.candidates.map((candidate) =>
      candidate.type === 'place' && candidate.placeId === 'place-1'
        ? { ...candidate, hours: { confidence: 'unknown' as const } }
        : candidate,
    ),
  }),
  'the length of a Break': (problem) => ({
    ...problem,
    candidates: problem.candidates.map((candidate) =>
      candidate.type === 'break' ? { ...candidate, visitSeconds: 601 } : candidate,
    ),
  }),
  'a travel time': (problem) => ({
    ...problem,
    travel: {
      ...problem.travel,
      seconds: problem.travel.seconds.map((row, from) =>
        row.map((seconds, to) => (from === 2 && to === 3 ? 61 : seconds)),
      ),
    },
  }),
  'a missing path': (problem) => ({
    ...problem,
    travel: {
      ...problem.travel,
      seconds: problem.travel.seconds.map((row, from) =>
        row.map((seconds, to) => (from === 2 && to === 3 ? null : seconds)),
      ),
    },
  }),
};

describe('the hash of a request', () => {
  it('is a whole number of 32 bits, the same for the same problem', () => {
    fc.assert(
      fc.property(planningProblemArbitrary(), (problem) => {
        const hash = requestHash(problem);

        expect(Number.isInteger(hash)).toBe(true);
        expect(hash).toBeGreaterThanOrEqual(0);
        expect(hash).toBeLessThanOrEqual(0xffffffff);
        expect(requestHash(JSON.parse(JSON.stringify(problem)) as typeof problem)).toBe(hash);
      }),
      { numRuns: 300 },
    );
  });

  it('does not depend on the order in which the problem lists its candidates', () => {
    fc.assert(
      fc.property(planningProblemArbitrary(), fc.integer({ min: 0 }), (problem, seed) => {
        const order = shuffledOrder(problem.candidates.length, seed);

        expect(requestHash(reordered(problem, order))).toBe(requestHash(problem));
      }),
      { numRuns: 300 },
    );
  });

  it.each(Object.keys(changes))('changes with %s', (name) => {
    const problem = sample();
    const changed = changes[name]?.(problem) ?? problem;

    expect(requestHash(changed)).not.toBe(requestHash(problem));
  });

  it('is that of a problem written before a Place had a category and a mark of being unknown, or a Break a wish, where they are absent or false', () => {
    const problem = {
      ...sample(),
      versions: { ...sample().versions, plannerConfigId: 'planner-1' },
    };
    const statedFalse = {
      ...problem,
      break: { ...problem.break, wanted: false },
      candidates: problem.candidates.map((candidate) =>
        candidate.type === 'place' ? { ...candidate, unknownPopularity: false } : candidate,
      ),
    };

    // The hash the function of S1.1-10 gave this problem: the corpus of the
    // engines holds such problems, and their Routes stay as they were.
    expect(requestHash(problem)).toBe(3_563_827_404);
    expect(requestHash(statedFalse)).toBe(3_563_827_404);
  });

  it('leaves the option number to the seed, which takes it separately', () => {
    const problem = sample();

    expect(requestHash({ ...problem, optionNumber: 4 })).toBe(requestHash(problem));
  });
});
