import {
  dealbreakers,
  paces,
  type RequestMember,
  type RouteEndpoint,
  type RouteRequest,
  themeIds,
} from '@promenade/contracts';

import { requestsOfRunFile, type RouteRunFile, type RunRequest } from './run-file.ts';

/**
 * The requests a benchmark adds to those of a file of a run (S1.1-12): made
 * from the file itself, so that they ask in the same city, near the same
 * places and on the same days as the requests a person wrote — the city is
 * named by the data and only there.
 *
 * The same file and seed give the same requests, so that two benchmarks ask
 * the same; a different seed asks something else of the same city.
 */

/** How far a generated start or finish lies from a point of the file, at most: walking distance. */
const MOVE_METRES = 600;
/** Metres in a degree of latitude, and of longitude on the equator. */
const METRES_PER_DEGREE = 111_320;
/** How a generated instant is moved from the instant of a request of the file: up to six hours either way. */
const SHIFT_STEP_SECONDS = 30 * 60;
const SHIFT_STEPS = 12;
/** The lengths a generated request asks for: three quarters of an hour to four hours, by quarters. */
const SHORTEST_SECONDS = 45 * 60;
const LENGTH_STEP_SECONDS = 15 * 60;
const LENGTH_STEPS = 13;

/** A generator of whole numbers that gives the same sequence for the same seed (Mulberry32). */
function seeded(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

type Draw = (below: number) => number;

/** One of the values, drawn. */
function oneOf<T>(draw: Draw, values: readonly T[]): T {
  const value = values[draw(values.length)];
  if (value === undefined) throw new RangeError('There is nothing to draw from.');
  return value;
}

/** Several different values, drawn in the order of the list. */
function someOf<T>(draw: Draw, values: readonly T[], count: number): T[] {
  const left = [...values];
  const drawn: T[] = [];
  while (drawn.length < count && left.length > 0) {
    drawn.push(...left.splice(draw(left.length), 1));
  }
  return drawn;
}

/** A point of the file moved by up to {@link MOVE_METRES} north or south and east or west. */
function movedPoint(draw: Draw, point: { latitude: number; longitude: number }): RouteEndpoint {
  const north = draw(2 * MOVE_METRES + 1) - MOVE_METRES;
  const east = draw(2 * MOVE_METRES + 1) - MOVE_METRES;
  const latitude = point.latitude + north / METRES_PER_DEGREE;
  const longitude =
    point.longitude + east / (METRES_PER_DEGREE * Math.cos((point.latitude * Math.PI) / 180));
  const fifth = (degrees: number) => Math.round(degrees * 100_000) / 100_000;
  return { kind: 'point', latitude: fifth(latitude), longitude: fifth(longitude) };
}

/**
 * A member of a Party: up to four themes marked, the last of two or more
 * sometimes disliked, sometimes a Dealbreaker, and a pace.
 */
function generatedMember(draw: Draw, memberId: string): RequestMember {
  const themes = someOf(draw, themeIds, draw(5));
  const dislikesLast = themes.length > 1 && draw(4) === 0;
  return {
    memberId,
    interests: themes.map((themeId, index) => ({
      themeId,
      attitude: dislikesLast && index === themes.length - 1 ? 'dislike' : 'like',
    })),
    dealbreakers: draw(5) === 0 ? [oneOf(draw, dealbreakers)] : [],
    pace: oneOf(draw, paces),
  };
}

/** A count with its noun. */
const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * `count` requests made from the requests of the file, numbered after them.
 * Each takes the Travel Mode and, moved by up to six hours, the instant of a
 * request of the file; it starts near a point of the file and comes back
 * there or ends near another; its length, its Party and their Profiles,
 * familiar or unusual, going inside, a Break and known hours are drawn.
 */
export function generatedRequests(file: RouteRunFile, count: number, seed: number): RunRequest[] {
  const stored = requestsOfRunFile(file);
  const points = stored.flatMap(({ request }) =>
    [request.start, request.finish].filter((endpoint) => endpoint.kind === 'point'),
  );
  if (points.length === 0) {
    throw new RangeError('The file has no request from a point to make others near.');
  }
  const draw = seeded(seed);

  return Array.from({ length: count }, (_unused, index) => {
    const like = oneOf(draw, stored).request;
    const startAt =
      (like.when.kind === 'at' ? like.when.startAt : 0) +
      (draw(2 * SHIFT_STEPS + 1) - SHIFT_STEPS) * SHIFT_STEP_SECONDS;
    const start = movedPoint(draw, oneOf(draw, points));
    const finish = draw(3) === 0 ? movedPoint(draw, oneOf(draw, points)) : start;
    const durationSeconds = SHORTEST_SECONDS + draw(LENGTH_STEPS) * LENGTH_STEP_SECONDS;
    const partySize = draw(4) === 0 ? 2 + draw(2) : 1;
    const members = Array.from({ length: partySize }, (_member, member) =>
      generatedMember(draw, `member-${member + 1}`),
    );
    const request: RouteRequest = {
      cityId: file.cityId,
      travelMode: like.travelMode,
      members,
      start,
      finish,
      when: { kind: 'at', startAt },
      durationSeconds,
      goInside: draw(5) !== 0,
      unusualPercent: draw(11) * 10,
      excludeUnknownHours: draw(7) === 0,
      pinnedPlaceIds: [],
      requestedKindIds: [],
      break: draw(6) === 0 ? 'requested' : 'auto',
      optionNumber: 0,
    };
    const liked = members.flatMap(({ interests }) =>
      interests.filter(({ attitude }) => attitude === 'like').map(({ themeId }) => themeId),
    );
    const label =
      `Generated ${stored.length + index + 1}: ${durationSeconds / 60} min, ` +
      `${counted(partySize, 'person', 'people')}, ` +
      (liked.length === 0 ? 'no theme liked' : `likes ${[...new Set(liked)].join(', ')}`) +
      (finish === start ? '' : ', to another point');
    return { label, request };
  });
}
