import { readFileSync } from 'node:fs';

import {
  dealbreakerFlags,
  dealbreakers,
  infeasibleReasons,
  partyPacePercent,
  type PlanningProblem,
  planningProblemSchema,
  routeCharacters,
} from '@promenade/contracts';
import { currentPlannerConfig, plannerConfigById } from '@promenade/planner/config';
import { describe, expect, it } from 'vitest';

import { answerProblem, type CorpusAnswer, type CorpusEntry } from './answer.ts';
import { corpusFile, expectedHashesFile } from './engines.ts';

/**
 * The corpus is what the two engines are compared on, so it has to make them
 * compute everything a Route is checked for (S1.1-05): a constraint no
 * request of the corpus binds is a constraint the comparison never sees.
 *
 * These tests read the committed corpus and answer it on the server's engine.
 * What they count is counted on the answers of the planner as it is, so a
 * change of the planner that leaves a line below at zero is a reason to
 * extend the corpus in `scripts/generate-corpus.ts`.
 */
const entries = readFileSync(corpusFile, 'utf8')
  .split('\n')
  .filter((line) => line !== '')
  .map((line) => JSON.parse(line) as CorpusEntry);
const problemOf = new Map(entries.map((entry) => [entry.id, entry.problem]));

describe('the requests of the corpus', () => {
  it('are planning problems the schema of the contract accepts, each under a name of its own', () => {
    for (const entry of entries) {
      expect(planningProblemSchema.parse(entry.problem), entry.id).toEqual(entry.problem);
    }
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
  });

  it('name configurations the planner holds', () => {
    for (const entry of entries) {
      expect(plannerConfigById(entry.problem.versions.plannerConfigId), entry.id).toBeDefined();
    }
  });

  it('name the first configuration and the current one, each for requests of its own (S1.1-11)', () => {
    const named = (id: string) =>
      entries.filter((entry) => entry.problem.versions.plannerConfigId === id).length;

    expect(named('planner-1')).toBeGreaterThanOrEqual(360);
    expect(named('planner-2')).toBeGreaterThanOrEqual(80);
    // The Party's rounds (S1.11-01): the current configuration plans the requests of a Party.
    expect(currentPlannerConfig.id).toBe('planner-3');
    expect(named(currentPlannerConfig.id)).toBeGreaterThanOrEqual(36);
  });

  it('have one expected hash each, in the order of the corpus', () => {
    const hashed = readFileSync(expectedHashesFile, 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => line.split('  ')[1]);

    expect(hashed).toEqual(entries.map((entry) => entry.id));
  });

  it.each([
    ['solo', 100],
    ['party', 30],
    ['edge', 6],
    ['town', 30],
    ['pins', 12],
    ['breaks', 12],
    ['unknown-hours', 10],
    ['territories', 12],
    ['dealbreakers', 12],
    ['single-place', 6],
    ['tight', 10],
    ['no-path', 4],
    ['budget-below-travel', 4],
    ['all-closed', 4],
    ['pinned-do-not-fit', 10],
    ['nothing-fits', 4],
    ['options', 12],
    ['large', 2],
    ['way-out', 10],
    ['outing', 30],
    ['now-town', 10],
    ['now-options', 8],
  ])('hold the group "%s": %i requests at least', (group, least) => {
    expect(
      entries.filter((entry) => entry.id.startsWith(`${group}-`)).length,
    ).toBeGreaterThanOrEqual(least);
  });
});

describe('the answers to the corpus', () => {
  const answers: CorpusAnswer[] = entries.map((entry) => answerProblem(entry));

  /** How many answers are a Route of which `holds` is true; the problem comes with it. */
  const routes = (
    holds: (
      route: Extract<CorpusAnswer['answer'], { outcome: 'route' }>['route'],
      problem: PlanningProblem,
    ) => boolean = () => true,
  ): number =>
    answers.filter(({ id, answer }) => {
      const problem = problemOf.get(id);
      return answer.outcome === 'route' && problem !== undefined && holds(answer.route, problem);
    }).length;

  const placeStops = answers.flatMap(({ answer }) =>
    answer.outcome === 'route' ? answer.route.stops.filter((stop) => stop.type === 'place') : [],
  );

  it('hold no Route the verifier rejects, and every leg has its time in the matrix', () => {
    for (const { id, answer, violations, legs } of answers) {
      expect(violations, id).toEqual([]);
      if (answer.outcome === 'route') {
        expect(
          legs.every((seconds) => seconds !== null),
          id,
        ).toBe(true);
      }
    }
  });

  it('are Routes for a hundred requests or more: the search is what the engines run', () => {
    expect(routes()).toBeGreaterThanOrEqual(100);
    expect(routes((route) => route.stops.length >= 6)).toBeGreaterThanOrEqual(10);
    expect(routes((route) => route.stops.length === 1)).toBeGreaterThanOrEqual(10);
  });

  it.each([0, 1, 2, 3, 4, 5])('hold a Route for option %i', (optionNumber) => {
    expect(routes((route) => route.optionNumber === optionNumber)).toBeGreaterThanOrEqual(1);
  });

  it('hold the answer that no further option exists', () => {
    expect(
      answers.filter(({ answer }) => answer.outcome === 'no-further-option').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it.each(routeCharacters)('hold a Route of the character %s', (character) => {
    expect(routes((route) => route.character === character)).toBeGreaterThanOrEqual(3);
  });

  it.each(infeasibleReasons)('say that nothing fits for the reason %s', (reason) => {
    expect(
      answers.filter(({ answer }) => answer.outcome === 'infeasible' && answer.reason === reason)
        .length,
    ).toBeGreaterThanOrEqual(4);
  });

  it.each([
    'time-budget',
    'start-time',
    'allow-inside',
    'include-unknown-hours',
    'dealbreaker',
    'pinned-place',
    'break',
  ])('offer the way out "%s"', (relax) => {
    const offered = answers.filter(
      ({ answer }) =>
        answer.outcome === 'infeasible' &&
        answer.relaxations.some((relaxation) => relaxation.relax === relax),
    );

    expect(offered.length).toBeGreaterThanOrEqual(2);
  });

  it.each(dealbreakers)('offer the owner of the Dealbreaker %s to lift it', (dealbreaker) => {
    const offered = answers.filter(
      ({ answer }) =>
        answer.outcome === 'infeasible' &&
        answer.relaxations.some(
          (relaxation) =>
            relaxation.relax === 'dealbreaker' && relaxation.dealbreaker === dealbreaker,
        ),
    );

    expect(offered.length).toBeGreaterThanOrEqual(1);
  });

  it.each(['theme', 'popular', 'off-the-beaten-path', 'on-the-way', 'pinned'])(
    'give the reason "%s" for a stop',
    (feature) => {
      expect(
        placeStops.filter((stop) => stop.why.some((reason) => reason.feature === feature)).length,
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(['unknown-hours', 'temporarily-closed'] as const)('warn of "%s" at a stop', (warning) => {
    expect(
      placeStops.filter((stop) => stop.warnings.includes(warning)).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('hold Routes that wait for a door, and visits inside known hours of one opening and of several', () => {
    const known = (intervals: number) => (placeId: string, problem: PlanningProblem) =>
      problem.candidates.some(
        (candidate) =>
          candidate.type === 'place' &&
          candidate.placeId === placeId &&
          candidate.hours.confidence === 'known' &&
          (intervals === 1
            ? candidate.hours.intervals.length === 1
            : candidate.hours.intervals.length > 1),
      );
    const visiting = (hours: (placeId: string, problem: PlanningProblem) => boolean) =>
      routes((route, problem) =>
        route.stops.some((stop) => stop.type === 'place' && hours(stop.placeId, problem)),
      );

    expect(
      placeStops.filter((stop) => stop.visitStartAt > stop.arriveAt).length,
    ).toBeGreaterThanOrEqual(3);
    expect(visiting(known(1))).toBeGreaterThanOrEqual(5);
    expect(visiting(known(2))).toBeGreaterThanOrEqual(5);
  });

  it('hold Routes with a pinned Place, with a Break asked for and with one unasked', () => {
    const hasBreak = (route: { stops: readonly { type: string }[] }) =>
      route.stops.some((stop) => stop.type === 'break');

    expect(routes((_, problem) => problem.pinnedPlaceIds.length > 0)).toBeGreaterThanOrEqual(5);
    expect(
      routes((route, problem) => hasBreak(route) && problem.break.required),
    ).toBeGreaterThanOrEqual(3);
    expect(
      routes((route, problem) => hasBreak(route) && !problem.break.required),
    ).toBeGreaterThanOrEqual(3);
  });

  it.each(dealbreakers)(
    'hold a Route of a Party whose Dealbreaker %s forbids a candidate',
    (dealbreaker) => {
      const bound = routes(
        (_, problem) =>
          problem.party.members.some((member) => member.dealbreakers.includes(dealbreaker)) &&
          problem.candidates.some(
            (candidate) =>
              candidate.type === 'place' && candidate.flags[dealbreakerFlags[dealbreaker]],
          ),
      );

      expect(bound).toBeGreaterThanOrEqual(2);
    },
  );

  it('hold Routes of several members, at a slower and at a faster pace, outside only, and without unknown hours', () => {
    expect(routes((_, problem) => problem.party.members.length > 1)).toBeGreaterThanOrEqual(10);
    expect(routes((_, problem) => partyPacePercent(problem.party) > 100)).toBeGreaterThanOrEqual(5);
    expect(routes((_, problem) => partyPacePercent(problem.party) < 100)).toBeGreaterThanOrEqual(5);
    expect(routes((_, problem) => !problem.allowInside)).toBeGreaterThanOrEqual(5);
    expect(routes((_, problem) => problem.excludeUnknownHours)).toBeGreaterThanOrEqual(5);
  });

  it('hold Routes of the configuration of S1.1-11 that weigh what it added: a visit inside, a category, a Place no Source knows, a Break the Party would like', () => {
    const now = (_: unknown, problem: PlanningProblem) =>
      problem.versions.plannerConfigId === 'planner-2';
    const placeOf = (problem: PlanningProblem, placeId: string) =>
      problem.candidates.find(
        (candidate) => candidate.type === 'place' && candidate.placeId === placeId,
      );
    const visiting = (holds: (place: ReturnType<typeof placeOf>) => boolean) =>
      routes(
        (route, problem) =>
          now(route, problem) &&
          route.stops.some(
            (stop) => stop.type === 'place' && holds(placeOf(problem, stop.placeId)),
          ),
      );

    expect(routes(now)).toBeGreaterThanOrEqual(40);
    expect(
      visiting((place) => place?.type === 'place' && place.experience === 'inside'),
    ).toBeGreaterThanOrEqual(5);
    expect(
      visiting((place) => place?.type === 'place' && place.category !== undefined),
    ).toBeGreaterThanOrEqual(20);
    expect(
      visiting((place) => place?.type === 'place' && place.unknownPopularity === true),
    ).toBeGreaterThanOrEqual(10);
    expect(
      routes(
        (route, problem) =>
          now(route, problem) &&
          problem.break.wanted === true &&
          route.stops.some((stop) => stop.type === 'break'),
      ),
    ).toBeGreaterThanOrEqual(3);
  });

  it('hold a Route out of more Places than the search works on, so that the preselection orders a long list', () => {
    const beyondTheLimit = routes((_, problem) => {
      const limit = plannerConfigById(problem.versions.plannerConfigId)?.preselection.limit;
      const places = problem.candidates.filter((candidate) => candidate.type === 'place').length;
      return limit !== undefined && places > limit;
    });

    expect(beyondTheLimit).toBeGreaterThanOrEqual(2);
  });
});
