// Exports the planner's own problems on a real city version to a neutral JSON
// file that `solve_gap.py` solves exactly. Run through `gap.sh`.
//
// A request is made at random (seeded), turned into a planning problem by the
// planning module's own `prepareRequest`, and planned the way `planOnce` of
// the planner plans the first option: every search it runs is a problem of its
// own, exported with the order the planner found. The planner's real answer
// (`planOption`) is checked against the replica, and a disagreement is
// printed, never hidden.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { prepareRequest } from '../../../apps/api/src/modules/planning/internal/prepare-request.ts';
import { defaultPlanningSettings } from '../../../apps/api/src/modules/planning/internal/planning.settings.ts';
import type { RouteRequest } from '../../../packages/contracts/src/index.ts';
import { currentPlannerConfig, preselectCandidates } from '../../../packages/planner/src/index.ts';
import { barredPlaces } from '../../../packages/planner/src/difference.ts';
import { runExcess } from '../../../packages/planner/src/monotony.ts';
import { planOption } from '../../../packages/planner/src/option.ts';
import { profiledProblem, profileOf } from '../../../packages/planner/src/profile.ts';
import { seededGenerator } from '../../../packages/planner/src/random.ts';
import { requestHash } from '../../../packages/planner/src/request-hash.ts';
import {
  earliestVisitStart,
  FINISH_POINT,
  groundOf,
  type Ground,
  NONE,
  START_POINT,
  stopPoint,
  timetableOf,
  travelBetween,
} from '../../../packages/planner/src/schedule.ts';
import { searchRoute } from '../../../packages/planner/src/search.ts';
import { loadCity } from './city.ts';

const { values } = parseArgs({
  options: {
    city: { type: 'string' },
    version: { type: 'string' },
    count: { type: 'string', default: '60' },
    seed: { type: 'string', default: '2026' },
    'max-places': { type: 'string', default: '30' },
    out: { type: 'string' },
  },
});
if (values.city === undefined || values.out === undefined) {
  console.error('Usage: export-problems.ts --city <id> --out <file> [--version <id>] [--count n] [--seed n] [--max-places n]');
  process.exit(2);
}
const wanted = Number(values.count);
const maxPlaces = Number(values['max-places']);

/** A small seeded generator (mulberry32); the exporter's own, so the sample is the same on every run. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = generator(Number(values.seed));
const below = (n: number): number => Math.floor(random() * n);
const pick = <T>(items: readonly T[]): T => items[below(items.length)] as T;

const city = await loadCity(values.city, values.version);
const config = currentPlannerConfig;
const settings = defaultPlanningSettings;

/** The instant of a local day and hour in the time zone of the city. */
function localInstant(day: string, hour: number, minute: number, timeZone: string): number {
  const guess = Date.parse(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(guess));
  const at = (type: string): number => Number(parts.find((part) => part.type === type)?.value);
  const shown = Date.UTC(at('year'), at('month') - 1, at('day'), at('hour'), at('minute'));
  return Math.floor((guess - (shown - guess)) / 1000);
}

const firstDay = Date.parse(`${city.manifest.horizon.firstDay}T00:00:00Z`);
const dayOf = (offset: number): string =>
  new Date(firstDay + offset * 86_400_000).toISOString().slice(0, 10);

const themeIds = [
  ...new Set(city.places.flatMap((place) => place.themeScores.map(({ themeId }) => themeId))),
].sort();
const stops = city.places.filter((place) => place.role === 'stop' && !place.breakOnly);

function randomRequest(): { request: RouteRequest; startAt: number; label: string } {
  const from = pick(stops).location;
  const loop = random() < 0.6;
  const to = loop ? from : pick(stops).location;
  const minutes = pick([45, 60, 60, 75, 90, 90, 120]);
  const memberCount = random() < 0.7 ? 1 : 2;
  const members = Array.from({ length: memberCount }, (_, index) => {
    const interests = Array.from({ length: below(4) }, () => ({
      themeId: pick(themeIds),
      attitude: random() < 0.8 ? ('like' as const) : ('dislike' as const),
    }));
    const unique = [...new Map(interests.map((interest) => [interest.themeId, interest])).values()];
    return {
      memberId: `m${index}`,
      interests: unique,
      dealbreakers: [],
      pace: pick(['normal', 'normal', 'relaxed', 'brisk'] as const),
    };
  });
  const day = dayOf(below(14));
  const hour = 9 + below(10);
  const startAt = localInstant(day, hour, pick([0, 15, 30, 45]), city.manifest.timeZone);
  const request: RouteRequest = {
    cityId: city.manifest.cityId,
    travelMode: 'foot',
    members,
    start: { kind: 'point', latitude: from.latitude, longitude: from.longitude },
    finish: { kind: 'point', latitude: to.latitude, longitude: to.longitude },
    when: { kind: 'at', startAt },
    durationSeconds: minutes * 60,
    goInside: random() < 0.8,
    unusualPercent: pick([0, 25, 50, 50, 75, 100]),
    excludeUnknownHours: random() < 0.2,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: random() < 0.15 ? 'requested' : 'auto',
    optionNumber: 0,
  };
  return {
    request,
    startAt,
    label: `${minutes} min, ${memberCount} member(s), ${loop ? 'loop' : 'one way'}, ${day} ${hour}h`,
  };
}

/** Everything one search of the planner is given, and what it found. */
interface ExportedProblem {
  id: string;
  label: string;
  step: 'first-search' | 'without-the-door-rule' | 'with-a-break';
  /** True for the search whose Route the planner offered. */
  final: boolean;
  rules: {
    runLength: number;
    /** What a Place beyond the run costs, already times the members of the Party. */
    penalty: number;
    mustBreak: boolean;
    doorSeconds: number;
    maxFreePlaces: number;
  };
  startAt: number;
  deadline: number;
  stops: {
    id: string;
    isBreak: boolean;
    pinned: boolean;
    worth: number;
    runKind: number;
    walkFromStart: number;
    visitSeconds: number;
    alwaysOpen: boolean;
    opensAt: number[];
    closesAt: number[];
  }[];
  /** Seconds between the points 0 (start), 1 (finish) and stop `i` at `i + 2`; -1 for no path. */
  travel: number[][];
  planner: {
    order: number[];
    worth: number;
    excess: number;
    objective: number;
    places: number;
    millis: number;
  };
}

/** The problem of one search, with the stops that cannot be on any Route left out (nothing else is). */
function exportSearch(
  id: string,
  label: string,
  step: ExportedProblem['step'],
  ground: Ground,
  rules: ExportedProblem['rules'],
  order: readonly number[],
  millis: number,
): ExportedProblem {
  // A stop is left out only when no chain of stops can bring the Party to it in time and on to
  // the finish: the earliest start of a visit through any chain (windows counted), and the
  // least walking from it to the finish (visits and windows ignored, which only understates).
  const count = ground.stops.length;
  const earliest = new Array<number>(count).fill(NONE);
  const relaxForward = (): void => {
    let changed = true;
    while (changed) {
      changed = false;
      for (let to = 0; to < count; to += 1) {
        const stop = ground.stops[to]!;
        if (stop.isBreak && !rules.mustBreak) continue;
        const legs: [number, number][] = [[ground.startAt, START_POINT]];
        ground.stops.forEach((from, index) => {
          if (index !== to && earliest[index] !== NONE && !(from.isBreak && !rules.mustBreak)) {
            legs.push([(earliest[index] as number) + from.visitSeconds, stopPoint(index)]);
          }
        });
        for (const [departAt, point] of legs) {
          const leg = travelBetween(ground, point, stopPoint(to));
          if (leg === NONE) continue;
          const start = earliestVisitStart(stop, departAt + leg);
          if (start !== NONE && (earliest[to] === NONE || start < (earliest[to] as number))) {
            earliest[to] = start;
            changed = true;
          }
        }
      }
    }
  };
  relaxForward();
  const tail = new Array<number>(count).fill(Number.MAX_SAFE_INTEGER);
  for (let round = 0; round < count; round += 1) {
    for (let from = 0; from < count; from += 1) {
      let best = travelBetween(ground, stopPoint(from), FINISH_POINT);
      best = best === NONE ? Number.MAX_SAFE_INTEGER : best;
      for (let to = 0; to < count; to += 1) {
        const leg = travelBetween(ground, stopPoint(from), stopPoint(to));
        if (leg !== NONE && to !== from) best = Math.min(best, leg + (tail[to] as number));
      }
      tail[from] = Math.min(tail[from] as number, best);
    }
  }
  const usable: number[] = [];
  ground.stops.forEach((stop, index) => {
    if (stop.isBreak && !rules.mustBreak) return; // no Break is ever on a Route that needs none
    const start = earliest[index] as number;
    if (start === NONE) return;
    if (start + stop.visitSeconds + (tail[index] as number) > ground.deadline) return;
    usable.push(index);
  });
  for (const index of order) {
    if (!usable.includes(index)) throw new Error('The planner used a stop that cannot be on a Route.');
  }
  const points = [START_POINT, FINISH_POINT, ...usable.map(stopPoint)];
  const travel = points.map((from) => points.map((to) => travelBetween(ground, from, to)));
  const renumber = new Map(usable.map((index, position) => [index, position]));
  const excess = runExcess(ground, order, rules.runLength);
  const worth = order.reduce((sum, index) => sum + (ground.stops[index]?.worth ?? 0), 0);
  return {
    id,
    label,
    step,
    final: false,
    rules,
    startAt: ground.startAt,
    deadline: ground.deadline,
    stops: usable.map((index) => {
      const stop = ground.stops[index]!;
      const source = stop.source;
      return {
        id: 'option' in source ? source.option.breakId : source.place.placeId,
        isBreak: stop.isBreak,
        pinned: stop.pinned,
        worth: stop.worth,
        runKind: stop.runKind,
        walkFromStart: stop.walkFromStart,
        visitSeconds: stop.visitSeconds,
        alwaysOpen: stop.alwaysOpen,
        opensAt: [...stop.opensAt],
        closesAt: [...stop.closesAt],
      };
    }),
    travel,
    planner: {
      order: order.map((index) => renumber.get(index)!),
      worth,
      excess,
      objective: worth - rules.penalty * excess,
      places: order.filter((index) => !ground.stops[index]?.isBreak).length,
      millis,
    },
  };
}

if (config.monotony.penalty === null) {
  throw new Error('The gap is measured for a configuration that prices monotony; this one does not.');
}

const exported: ExportedProblem[] = [];
const skipped = { noRoute: 0, tooBig: 0, mismatch: 0 };
const sizes: number[] = [];
let tried = 0;
const started = Date.now();

while (exported.length < wanted && tried < wanted * 60) {
  tried += 1;
  const { request, startAt, label } = randomRequest();
  let prepared;
  try {
    prepared = prepareRequest({ request, startAt, city, settings, config });
  } catch {
    continue; // a start too far from every street
  }
  const problem = prepared.problem;
  const seed = requestHash(problem);

  // The planner's own answer for the first option.
  const answer = planOption(problem, config, seed, 0, []);
  if (answer === null || !answer.found) {
    skipped.noRoute += 1;
    continue;
  }

  // The same plan, step by step (`planOnce` of the planner, first option), to export each search.
  const profile = profileOf(config, 0, problem);
  const planned = profiledProblem(problem, profile, false);
  const barred = barredPlaces(planned, config, [], Number.MAX_SAFE_INTEGER);
  const preselection = preselectCandidates(planned, config, barred);
  const ground = groundOf(planned, preselection, config.monotony.countedOver);
  const penalty = config.monotony.penalty * planned.party.members.length;
  const freeCount = preselection.places.filter((entry) => !entry.pinned).length;
  const maxFreePlaces = Math.max(1, Math.trunc((freeCount * config.options.firstMaxSharePercent) / 100));
  const run = (mustBreak: boolean, door: number) => {
    const rules = {
      ...config.search,
      runLength: config.monotony.runLength,
      monotonyPenalty: penalty,
      mustBreak,
      firstStopMinWalkSeconds: door,
      maxFreePlaces,
    };
    const at = performance.now();
    const outcome = searchRoute(ground, rules, seededGenerator(seed, 0));
    return { outcome, millis: Math.round(performance.now() - at) };
  };
  const holdsPlace = (order: readonly number[]): boolean =>
    order.some((index) => ground.stops[index]?.isBreak === false);

  const searches: { step: ExportedProblem['step']; mustBreak: boolean; door: number; order: readonly number[]; millis: number }[] = [];
  let door = config.stops.firstStopMinWalkSeconds;
  let first = run(request.break === 'requested', door);
  if (!first.outcome.found) continue;
  searches.push({ step: 'first-search', mustBreak: request.break === 'requested', door, order: first.outcome.order, millis: first.millis });
  if (door > 0 && !holdsPlace(first.outcome.order)) {
    door = 0;
    first = run(request.break === 'requested', door);
    if (!first.outcome.found) continue;
    searches.push({ step: 'without-the-door-rule', mustBreak: request.break === 'requested', door, order: first.outcome.order, millis: first.millis });
  }
  let finalOrder = first.outcome.order;
  const table = timetableOf(ground, finalOrder);
  if (table === null) continue;
  const isLong = table.finishAt - planned.startAt > config.breaks.afterSeconds;
  if ((isLong || problem.break.wanted === true) && request.break !== 'requested' && preselection.breaks.length > 0) {
    const withBreak = run(true, door);
    if (withBreak.outcome.found) {
      searches.push({ step: 'with-a-break', mustBreak: true, door, order: withBreak.outcome.order, millis: withBreak.millis });
      if (timetableOf(ground, withBreak.outcome.order) !== null && holdsPlace(withBreak.outcome.order)) {
        finalOrder = withBreak.outcome.order;
        searches[searches.length - 1]!.step = 'with-a-break';
      }
    }
  }

  // The replica must end where the planner did.
  const offered = answer.route.stops.map((stop) => (stop.type === 'place' ? stop.placeId : stop.breakId));
  const replicated = finalOrder.map((index) => {
    const source = ground.stops[index]!.source;
    return 'option' in source ? source.option.breakId : source.place.placeId;
  });
  if (offered.join('|') !== replicated.join('|')) {
    skipped.mismatch += 1;
    console.error(`  replica differs from planOption for: ${label}`);
    continue;
  }

  const requestId = `r${String(tried).padStart(4, '0')}`;
  // A search that found no Place is not a Route of the product: the planner searches again.
  const kept = searches.filter((search) => holdsPlace(search.order));
  const made = kept.map((search) =>
    exportSearch(
      `${requestId}-${search.step}`,
      label,
      search.step,
      ground,
      {
        runLength: config.monotony.runLength,
        penalty,
        mustBreak: search.mustBreak,
        doorSeconds: search.door,
        maxFreePlaces,
      },
      search.order,
      search.millis,
    ),
  );
  const finalProblem = made.find((one, index) => kept[index]?.order === finalOrder);
  if (finalProblem !== undefined) finalProblem.final = true;
  const placeCount = Math.max(...made.map((one) => one.stops.filter((stop) => !stop.isBreak).length));
  if (placeCount > maxPlaces) {
    skipped.tooBig += 1;
    continue;
  }
  sizes.push(placeCount);
  exported.push(...made);
}

mkdirSync(dirname(values.out), { recursive: true });
writeFileSync(
  values.out,
  JSON.stringify({
    format: 'yardsticks-problems-1',
    cityVersion: city.manifest.versionId,
    plannerConfigId: config.id,
    seed: Number(values.seed),
    problems: exported,
  }),
);
sizes.sort((a, b) => a - b);
const requests = sizes.length;
console.log(
  `exported ${exported.length} problems of ${requests} requests (${tried} drawn; ` +
    `${skipped.noRoute} without a Route, ${skipped.tooBig} over ${maxPlaces} Places, ${skipped.mismatch} replica mismatches) ` +
    `in ${Math.round((Date.now() - started) / 1000)} s`,
);
console.log(`Places per problem after leaving out those that cannot be on a Route: median ${sizes[Math.floor(requests / 2)]}, largest ${sizes.at(-1)}`);
console.log(`written ${values.out}`);
