/**
 * The generated set the suites run on: problems of the contract's own
 * generator, towns, and towns bent until they show one thing — a pinned
 * Place, a Break, unknown hours, a Territory, Dealbreakers, a budget that
 * holds one Place, a door that closes as the visit ends, each way of nothing
 * fitting, and an outing of the kind step S1.1-11 weighs.
 *
 * A scenario that makes something true of the answer says so in `expected`:
 * it is true by how the problem was built, whatever the planner does.
 */
import {
  type Dealbreaker,
  dealbreakerFlags,
  dealbreakers,
  type InfeasibleReason,
  type PlanningProblem,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import { currentPlannerConfig } from '@promenade/planner/config';
import fc from 'fast-check';

import {
  cleared,
  FINISH,
  HOUR,
  type IntervalSpec,
  memberArbitrary,
  MINUTE,
  paced,
  paceOf,
  placeIdAt,
  placeNode,
  type PlaceSpec,
  positions,
  problemOf,
  secondsVia,
  sharedOpenings,
  START,
  townArbitrary,
  type TownSpec,
  travelSeconds,
  withPlace,
} from './town.ts';

export const scenarios = [
  'contract',
  'town',
  'pins',
  'breaks',
  'unknown-hours',
  'territories',
  'dealbreakers',
  'single-place',
  'tight',
  'no-path',
  'budget-below-travel',
  'all-closed',
  'pinned-do-not-fit',
  'nothing-fits',
  'outing',
] as const;
export type Scenario = (typeof scenarios)[number];

/** What a scenario makes true of the answer to the first option of its problem. */
export type Expectation =
  | {
      readonly outcome: 'route';
      /** How many Places the Route holds, where the scenario fixes it. */
      readonly placeStops: number | null;
    }
  | { readonly outcome: 'infeasible'; readonly reason: InfeasibleReason };

/** One problem of the generated set. */
export interface SuiteCase {
  readonly scenario: Scenario;
  readonly problem: PlanningProblem;
  /** `null` when the scenario promises nothing about the answer. */
  readonly expected: Expectation | null;
  /**
   * The Places that lie in a Territory. Their hours are already those they
   * share with it (ADR-0029, point 3), so nothing else of the problem tells.
   */
  readonly nestedPlaceIds: readonly string[];
}

function caseOf(
  scenario: Scenario,
  spec: TownSpec,
  expected: Expectation | null = null,
  nested: readonly number[] = [],
): SuiteCase {
  return {
    scenario,
    problem: problemOf(spec),
    expected,
    nestedPlaceIds: nested.map((index) => placeIdAt(spec, index)),
  };
}

const infeasible = (reason: InfeasibleReason): Expectation => ({ outcome: 'infeasible', reason });

/** A visit that takes the Party longer than `seconds`, stated at normal pace. */
function visitLongerThan(spec: TownSpec, seconds: number): number {
  return Math.ceil(((seconds + 1) * 100) / paceOf(spec));
}

/** The walk from the start to the finish, as the Party takes it. */
function directSeconds(spec: TownSpec): number {
  return paced(spec, travelSeconds(spec, START, FINISH) ?? 0);
}

/**
 * A bench where the Outing starts: a Place nothing stands against, a minute
 * long. With it and time for it, one Place always fits, so that what the
 * scenario breaks is the only thing in the way.
 */
function withBench(spec: TownSpec, index: number): TownSpec {
  return withPlace(spec, index, (place) => ({
    ...cleared(place),
    spot: spec.start,
    visitSeconds: MINUTE,
  }));
}

/** The time budget that leaves the Party `available` seconds before the buffer. */
function withAvailable(spec: TownSpec, available: number, bufferSeconds: number): TownSpec {
  return { ...spec, timeBudgetSeconds: available + bufferSeconds, bufferSeconds };
}

const bufferArbitrary = fc.integer({ min: 0, max: 15 * MINUTE });

/**
 * A plain town may be as small as one Place, so that a failing one can be
 * reduced that far. A scenario that bends every second or third Place needs a
 * few to bend.
 */
const SEVERAL_PLACES = { min: 4, max: 30 };

// ── The scenarios ───────────────────────────────────────────────────────────

/** The generator the suites of the planner and of the verifier share, as it is. */
const contract: fc.Arbitrary<SuiteCase> = planningProblemArbitrary({ maxMembers: 5 }).map(
  (problem) => ({
    scenario: 'contract',
    // The generator names a configuration nobody has: it cannot know the planner's.
    problem: {
      ...problem,
      versions: { ...problem.versions, plannerConfigId: currentPlannerConfig.id },
    },
    expected: null,
    nestedPlaceIds: [],
  }),
);

const town: fc.Arbitrary<SuiteCase> = townArbitrary().map((spec) => caseOf('town', spec));

/** One to three pinned Places; in half of the towns nothing stands against them. */
const pins: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ places: SEVERAL_PLACES }),
    fc.array(fc.nat(999), { minLength: 1, maxLength: 3 }),
    fc.boolean(),
    fc.integer({ min: 2 * HOUR, max: 7 * HOUR }),
  )
  .map(([drawn, draws, clear, roomyBudget]) => {
    const pinned = positions(draws, drawn.places.length);
    return caseOf('pins', {
      ...drawn,
      pinned,
      places: drawn.places.map((place, index) =>
        clear && pinned.includes(index) ? cleared(place) : place,
      ),
      ...(clear ? { timeBudgetSeconds: roomyBudget, cutOffBlocks: null } : {}),
    });
  });

/** A Break the request asks for, or an Outing long enough to get one unasked (`RTE-5`). */
const breaks: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ places: SEVERAL_PLACES, breaks: { min: 1, max: 3 } }),
    fc.boolean(),
    fc.integer({ min: 4 * HOUR, max: 8 * HOUR }),
  )
  .map(([drawn, asked, longBudget]) => {
    // One option nothing stands against: where the Break is missing, time is.
    const options = drawn.breaks.map((option, index) =>
      index === 0 ? { ...option, detached: false, hours: null } : option,
    );
    return caseOf(
      'breaks',
      asked
        ? { ...drawn, breaks: options, breakRequired: true }
        : {
            ...drawn,
            breaks: options,
            breakRequired: false,
            timeBudgetSeconds: longBudget,
            bufferSeconds: Math.ceil(longBudget / 10),
          },
    );
  });

/** Two Places in three are visited inside and have unknown hours (`RTE-13`). */
const unknownHours: fc.Arbitrary<SuiteCase> = fc
  .tuple(townArbitrary({ places: SEVERAL_PLACES }), fc.boolean())
  .map(([drawn, exclude]) =>
    caseOf('unknown-hours', {
      ...drawn,
      allowInside: true,
      excludeUnknownHours: exclude,
      members: drawn.members.map((member) => ({
        ...member,
        dealbreakers: member.dealbreakers.filter((dealbreaker) => dealbreaker !== 'no-inside'),
      })),
      places: drawn.places.map((place, index) =>
        index % 3 === 0
          ? place
          : {
              ...place,
              inside: true,
              hours: null,
              status: place.status === 'temporarily-closed' ? 'open' : place.status,
            },
      ),
    }),
  );

interface TerritorySpec {
  readonly x: number;
  readonly y: number;
  readonly opensAfter: number;
  readonly length: number;
  /** A second opening later in the day, for a Territory that closes at midday. */
  readonly reopens: { readonly closedFor: number; readonly length: number } | null;
}

const territoryArbitrary: fc.Arbitrary<TerritorySpec> = fc.record({
  x: fc.nat(10),
  y: fc.nat(10),
  opensAfter: fc.integer({ min: -HOUR, max: 90 * MINUTE }),
  length: fc.integer({ min: 40 * MINUTE, max: 4 * HOUR }),
  reopens: fc.option(
    fc.record({
      closedFor: fc.integer({ min: 10 * MINUTE, max: HOUR }),
      length: fc.integer({ min: 30 * MINUTE, max: 3 * HOUR }),
    }),
    { nil: null },
  ),
});

function openingsOf(territory: TerritorySpec): IntervalSpec[] {
  const first = { opensAfter: territory.opensAfter, length: territory.length };
  if (territory.reopens === null) return [first];
  return [
    first,
    {
      opensAfter: first.opensAfter + first.length + territory.reopens.closedFor,
      length: territory.reopens.length,
    },
  ];
}

/**
 * Every second Place lies in one of one or two Territories: within a block of
 * its Entrance, open only while the Territory is and — where it has hours of its
 * own — while both are. A Place whose hours never meet the Territory's is
 * closed for the whole horizon.
 */
const territories: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ places: { min: 6, max: 30 } }),
    fc.array(territoryArbitrary, { minLength: 1, maxLength: 2 }),
  )
  .map(([drawn, drawnTerritories]) => {
    const nested: number[] = [];
    const places = drawn.places.map((place, index): PlaceSpec => {
      const territory = drawnTerritories[Math.trunc(index / 2) % drawnTerritories.length];
      if (index % 2 === 1 || territory === undefined) return place;

      nested.push(index);
      const openings = openingsOf(territory);
      return {
        ...place,
        spot: {
          x: territory.x + (place.spot.x % 2),
          y: territory.y + (place.spot.y % 2),
          height: place.spot.height,
        },
        hours: place.hours === null ? openings : sharedOpenings(place.hours, openings),
      };
    });
    return caseOf('territories', { ...drawn, places }, null, nested);
  });

const FLAGS = ['alcohol', 'stairs', 'paidEntry', 'religious', 'cemeteryOrMemorial'] as const;

/** The Place with the flag that breaks the Dealbreaker. */
function breaking(place: PlaceSpec, dealbreaker: Dealbreaker): PlaceSpec {
  const flag = dealbreakerFlags[dealbreaker];
  return flag === 'inside'
    ? { ...place, inside: true }
    : { ...place, flags: { ...place.flags, [flag]: true } };
}

/**
 * A Party of up to five, each member with Dealbreakers of their own, in a
 * town where every second Place breaks one (`PRF-3`, `PTY-7`).
 */
const dealbreakerTowns: fc.Arbitrary<SuiteCase> = townArbitrary({
  places: SEVERAL_PLACES,
  members: { min: 1, max: 5 },
  member: memberArbitrary({ min: 1, max: 3 }),
}).map((drawn) =>
  caseOf('dealbreakers', {
    ...drawn,
    places: drawn.places.map((place, index) => {
      if (index % 2 === 0) return place;
      const flag = FLAGS[Math.trunc(index / 2) % FLAGS.length] ?? 'alcohol';
      return {
        ...place,
        inside: place.inside || index % 5 === 0,
        flags: { ...place.flags, [flag]: true },
      };
    }),
  }),
);

/**
 * A budget that holds one Place (`RTE-11`). The first Place fits with at most
 * two minutes to spare. Every other visit is longer than the time itself, or
 * — one at a time — longer than what any other visit would leave: no Route
 * holds two Places, and one always holds one.
 */
const singlePlace: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ places: { min: 2, max: 10 }, breaks: { min: 0, max: 0 } }),
    fc.integer({ min: 0, max: 2 * MINUTE }),
    fc.boolean(),
    fc.integer({ min: 0, max: 30 }),
    bufferArbitrary,
  )
  .map(([drawn, spare, oneAtATime, sharePercent, bufferSeconds]) => {
    const base = withPlace(
      { ...drawn, pinned: [], breakRequired: false, cutOffBlocks: null },
      0,
      (place) => ({ ...cleared(place), visitSeconds: Math.max(place.visitSeconds, 5 * MINUTE) }),
    );
    const available = (secondsVia(base, 0) ?? 0) + spare;
    const visit = paced(base, base.places[0]?.visitSeconds ?? 0);
    const least =
      (oneAtATime ? Math.max(Math.trunc(available / 2), available - visit) : available) +
      Math.trunc((available * sharePercent) / 100);

    return caseOf(
      'single-place',
      withAvailable(
        {
          ...base,
          places: base.places.map((place, index) =>
            index === 0 ? place : { ...place, visitSeconds: visitLongerThan(base, least) },
          ),
        },
        available,
        bufferSeconds,
      ),
      { outcome: 'route', placeStops: 1 },
    );
  });

/**
 * A pinned Place on an edge, to the second. Either its door closes exactly as
 * the visit ends, or the time runs out exactly as the Party reaches the
 * finish: the Route exists. One second less of either, and the pinned Place
 * cannot be met.
 */
const tight: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ places: { min: 2, max: 12 }, breaks: { min: 0, max: 0 } }),
    fc.constantFrom('closing' as const, 'budget' as const),
    fc.boolean(),
    fc.integer({ min: 0, max: 10 * MINUTE }),
    fc.integer({ min: 10 * MINUTE, max: 2 * HOUR }),
    bufferArbitrary,
  )
  .map(([drawn, edge, fits, openBefore, spare, bufferSeconds]) => {
    const pinned = withPlace(
      { ...drawn, pinned: [0], breakRequired: false, cutOffBlocks: null },
      0,
      (place) => ({ ...cleared(place), visitSeconds: Math.max(place.visitSeconds, 5 * MINUTE) }),
    );
    const base = withBench(pinned, 1);
    const via = secondsVia(base, 0) ?? 0;
    const arrival = paced(base, travelSeconds(base, START, placeNode(0)) ?? 0);
    const visit = paced(base, base.places[0]?.visitSeconds ?? 0);
    const short = fits ? 0 : 1;

    const spec =
      edge === 'closing'
        ? withAvailable(
            withPlace(base, 0, (place) => ({
              ...place,
              hours: [{ opensAfter: arrival - openBefore, length: openBefore + visit - short }],
            })),
            via + spare,
            bufferSeconds,
          )
        : withAvailable(base, via - short, bufferSeconds);

    return caseOf(
      'tight',
      spec,
      fits ? { outcome: 'route', placeStops: null } : infeasible('pinned-do-not-fit'),
    );
  });

/** No path leaves the start, or none reaches the finish. */
const noPath: fc.Arbitrary<SuiteCase> = fc
  .tuple(townArbitrary(), fc.constantFrom('start' as const, 'finish' as const, 'both' as const))
  .map(([drawn, which]) =>
    caseOf(
      'no-path',
      {
        ...drawn,
        pinned: [],
        startDetached: which !== 'finish',
        finishDetached: which !== 'start',
      },
      infeasible('no-path'),
    ),
  );

/**
 * The walk from the start to the finish alone takes longer than the time
 * before the buffer, by one second or by all of it; in half of the towns the
 * buffer is larger than the whole budget. Nothing else is in the way: with
 * time enough, the bench at the start is a Route.
 */
const budgetBelowTravel: fc.Arbitrary<SuiteCase> = fc
  .tuple(townArbitrary(), fc.nat(), bufferArbitrary, fc.boolean())
  .map(([drawn, shortDraw, bufferSeconds, swallowed]) => {
    const apart =
      drawn.start.x === drawn.finish.x && drawn.start.y === drawn.finish.y
        ? { ...drawn, finish: { ...drawn.finish, x: drawn.finish.x + 1 } }
        : drawn;
    const base = withBench({ ...apart, pinned: [], breakRequired: false, cutOffBlocks: null }, 0);
    const direct = directSeconds(base);
    const shortBy = 1 + (shortDraw % direct);

    return caseOf(
      'budget-below-travel',
      swallowed
        ? { ...base, timeBudgetSeconds: bufferSeconds, bufferSeconds: bufferSeconds + shortBy }
        : withAvailable(base, direct - shortBy, bufferSeconds),
      infeasible('budget-below-travel'),
    );
  });

/**
 * There are Places to go to — the bench at the start for one, which the time
 * would hold — and each is closed from the start to the last second the
 * Party could be anywhere: closed for the whole horizon, closed since before
 * the start, or opening when the time is up. Nothing else stands against any
 * of them, but that some lie too far for the time.
 */
const allClosed: fc.Arbitrary<SuiteCase> = fc
  .tuple(townArbitrary(), bufferArbitrary, fc.integer({ min: 0, max: 2 * HOUR }))
  .map(([drawn, bufferSeconds, spare]) => {
    const base = withBench({ ...drawn, pinned: [], breakRequired: false, cutOffBlocks: null }, 0);
    const available = directSeconds(base) + paced(base, MINUTE) + spare;
    const closed = (place: PlaceSpec, index: number): IntervalSpec[] => {
      // Each in one of the three ways, and by a different margin, down to none at all.
      const way = (index + drawn.idOffset) % 3;
      const margin = place.popularity % 3;
      if (way === 1) return [{ opensAfter: -(HOUR + margin), length: HOUR }];
      if (way === 2) return [{ opensAfter: available + margin, length: HOUR }];
      return [];
    };

    return caseOf(
      'all-closed',
      withAvailable(
        {
          ...base,
          places: base.places.map((place, index) => ({
            ...cleared(place),
            visitSeconds:
              index === 0 ? place.visitSeconds : Math.max(place.visitSeconds, 4 * MINUTE),
            hours: closed(place, index),
          })),
        },
        available,
        bufferSeconds,
      ),
      infeasible('all-closed'),
    );
  });

const pinObstacles = [
  'permanently-closed',
  'closed-for-the-horizon',
  'no-path',
  'dealbreaker',
  'inside-not-allowed',
  'visit-too-long',
] as const;

/**
 * One pinned Place that cannot be met, for one reason at a time, beside a
 * Place that fits: without the pin the request has a Route.
 */
const pinnedDoNotFit: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ places: { min: 2, max: 14 } }),
    fc.constantFrom(...pinObstacles),
    fc.constantFrom(...dealbreakers),
    fc.integer({ min: 10 * MINUTE, max: 3 * HOUR }),
    bufferArbitrary,
  )
  .map(([drawn, obstacle, dealbreaker, spare, bufferSeconds]) => {
    const cleanPin = withPlace(
      { ...drawn, pinned: [0], breakRequired: false, cutOffBlocks: null },
      0,
      cleared,
    );
    const base = withBench(cleanPin, 1);
    const available = directSeconds(base) + paced(base, MINUTE) + spare;

    const blocked = (place: PlaceSpec): PlaceSpec => {
      switch (obstacle) {
        case 'permanently-closed':
          return { ...place, status: 'permanently-closed' };
        case 'closed-for-the-horizon':
          return { ...place, hours: [] };
        case 'no-path':
          return { ...place, detached: true };
        case 'dealbreaker':
          return breaking(place, dealbreaker);
        case 'inside-not-allowed':
          return { ...place, inside: true };
        case 'visit-too-long':
          return { ...place, visitSeconds: visitLongerThan(base, available) };
      }
    };

    const spec: TownSpec = {
      ...withPlace(base, 0, blocked),
      ...(obstacle === 'inside-not-allowed' ? { allowInside: false } : {}),
      ...(obstacle === 'dealbreaker'
        ? {
            members: base.members.map((member, index) =>
              index === 0 && !member.dealbreakers.includes(dealbreaker)
                ? { ...member, dealbreakers: [...member.dealbreakers, dealbreaker] }
                : member,
            ),
          }
        : {}),
    };

    return caseOf(
      'pinned-do-not-fit',
      withAvailable(spec, available, bufferSeconds),
      infeasible('pinned-do-not-fit'),
    );
  });

/**
 * The request asks for a Break and no Break can be taken — there is no
 * option, or every option is closed for the whole horizon, or off the paths —
 * while a Place fits: nothing else is in the way.
 */
const nothingFits: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({ breaks: { min: 1, max: 3 } }),
    fc.constantFrom('no-option' as const, 'closed' as const, 'off-the-paths' as const),
    fc.integer({ min: 10 * MINUTE, max: 3 * HOUR }),
    bufferArbitrary,
  )
  .map(([drawn, obstacle, spare, bufferSeconds]) => {
    const base = withBench({ ...drawn, pinned: [], breakRequired: true, cutOffBlocks: null }, 0);
    const options =
      obstacle === 'no-option'
        ? []
        : base.breaks.map((option) =>
            obstacle === 'closed' ? { ...option, hours: [] } : { ...option, detached: true },
          );

    return caseOf(
      'nothing-fits',
      withAvailable(
        { ...base, breaks: options },
        directSeconds(base) + paced(base, MINUTE) + spare,
        bufferSeconds,
      ),
      infeasible('nothing-fits'),
    );
  });

/**
 * The categories the Places of an outing are seen as. A draw past the list
 * gives the first, so that one category holds about half of the Places and
 * runs of it are there to be made; the last draw gives none.
 */
const CATEGORY_IDS = ['category-a', 'category-b', 'category-c', 'category-d'];
const CATEGORY_DRAWS = 2 * CATEGORY_IDS.length;

function categoryOf(draw: number): string | undefined {
  if (draw >= CATEGORY_DRAWS - 1) return undefined;
  return CATEGORY_IDS[draw] ?? CATEGORY_IDS[0];
}

/**
 * An outing as step S1.1-11 weighs it (ADR-0006, points 3 and 5; ADR-0015,
 * point 7): Places seen as one of a few categories, whatever their kind —
 * half of them as one —, and some as none; one in four that no Source of popularity knows; a Place
 * visited inside for an hour or so, with nothing against it; now and then a
 * Place right at the start; and a Party that, as often as not, would like a
 * Break it did not ask for. Nothing is pinned and no Break is asked for, so
 * that what shapes the Route is what the planner weighs.
 */
const outing: fc.Arbitrary<SuiteCase> = fc
  .tuple(
    townArbitrary({
      places: { min: 6, max: 40 },
      breaks: { min: 0, max: 2 },
      budgetSeconds: { min: 90 * MINUTE, max: 5 * HOUR },
    }),
    fc.array(fc.nat(CATEGORY_DRAWS - 1), { minLength: 40, maxLength: 40 }),
    fc.array(fc.nat(3), { minLength: 40, maxLength: 40 }),
    fc.integer({ min: 45 * MINUTE, max: 90 * MINUTE }),
    fc.boolean(),
    fc.boolean(),
  )
  .map(([drawn, categories, known, longVisit, atTheDoor, wanted]) =>
    caseOf('outing', {
      ...drawn,
      pinned: [],
      breakRequired: false,
      breakWanted: wanted,
      places: drawn.places.map((place, index): PlaceSpec => {
        const category = categoryOf(categories[index] ?? CATEGORY_DRAWS);
        const seen: PlaceSpec = {
          ...place,
          ...(category !== undefined && { category }),
          ...(known[index] === 0 && { unknownPopularity: true }),
        };
        if (index === 0) return { ...cleared(seen), inside: true, visitSeconds: longVisit };
        if (index === 1 && atTheDoor) return { ...cleared(seen), spot: drawn.start };
        return seen;
      }),
    }),
  );

/** Each scenario by its name. */
export const scenarioArbitraries: Readonly<Record<Scenario, fc.Arbitrary<SuiteCase>>> = {
  contract,
  town,
  pins,
  breaks,
  'unknown-hours': unknownHours,
  territories,
  dealbreakers: dealbreakerTowns,
  'single-place': singlePlace,
  tight,
  'no-path': noPath,
  'budget-below-travel': budgetBelowTravel,
  'all-closed': allClosed,
  'pinned-do-not-fit': pinnedDoNotFit,
  'nothing-fits': nothingFits,
  outing,
};

/** How often each scenario is drawn, out of the sum of these. */
const WEIGHTS: Readonly<Record<Scenario, number>> = {
  contract: 4,
  town: 6,
  pins: 3,
  breaks: 3,
  'unknown-hours': 2,
  territories: 3,
  dealbreakers: 3,
  'single-place': 2,
  tight: 2,
  'no-path': 1,
  'budget-below-travel': 1,
  'all-closed': 1,
  'pinned-do-not-fit': 1,
  'nothing-fits': 1,
  // Drawn on its own, by the properties of S1.1-11: in the mix it would change
  // every problem of the set S1.1-05 gates the planner with, and the corpus
  // of the engines that is cut from it.
  outing: 0,
};

/** The scenarios the generated set mixes: every one but those drawn on their own. */
export const mixedScenarios: readonly Scenario[] = scenarios.filter(
  (scenario) => WEIGHTS[scenario] > 0,
);

/** The generated set: every scenario of the mix. */
export const suiteCaseArbitrary: fc.Arbitrary<SuiteCase> = fc.oneof(
  ...mixedScenarios.map((scenario) => ({
    weight: WEIGHTS[scenario],
    arbitrary: scenarioArbitraries[scenario],
  })),
);

/** The same cases for the same seed, on every machine. */
export function sampleCases(seed: number, count: number, scenario?: Scenario): SuiteCase[] {
  const arbitrary = scenario === undefined ? suiteCaseArbitrary : scenarioArbitraries[scenario];
  return fc.sample(arbitrary, { seed, numRuns: count });
}
