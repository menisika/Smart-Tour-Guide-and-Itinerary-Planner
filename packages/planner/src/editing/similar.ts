import {
  isCustomPlace,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningProblem,
  stopKey,
  stopRefOf,
} from '@promenade/contracts';

import { exclusionRule } from '../exclude.ts';
import { applyLocalEdit } from './edit.ts';
import { candidatesByKey, type Verify } from './retime.ts';

/** What a detour counts for where the matrix has no time: longer than any walk. */
const NO_PATH_SECONDS = Number.MAX_SAFE_INTEGER;

/** How far apart two Places are in their themes: the sum of the differences of their scores. */
function themeDistance(a: PlaceCandidate, b: PlaceCandidate): number {
  const scores = new Map<string, number>();
  for (const theme of a.themeScores) scores.set(theme.themeId, theme.value);
  let distance = 0;
  const seen = new Set<string>();
  for (const theme of b.themeScores) {
    seen.add(theme.themeId);
    distance += Math.abs(theme.value - (scores.get(theme.themeId) ?? 0));
  }
  for (const theme of a.themeScores) {
    if (!seen.has(theme.themeId)) distance += Math.abs(theme.value);
  }
  return distance;
}

interface Ranked {
  readonly placeId: string;
  readonly otherKind: number;
  readonly themes: number;
  readonly detour: number;
}

function compareRanked(a: Ranked, b: Ranked): number {
  if (a.otherKind !== b.otherKind) return a.otherKind - b.otherKind;
  if (a.themes !== b.themes) return a.themes - b.themes;
  if (a.detour !== b.detour) return a.detour < b.detour ? -1 : 1;
  if (a.placeId === b.placeId) return 0;
  return a.placeId < b.placeId ? -1 : 1;
}

/**
 * The Places that may take the place of the Place `placeId` on the Route
 * (`EDT-4`), most similar first, at most `limit` of them:
 *
 * - only Places of the city — never a Custom Place —, open, that no rule of
 *   the request leaves out (ADR-0006, point 3) and that are not on the Route;
 * - only Places that keep the Route feasible: with the replacement, the
 *   verifier finds nothing;
 * - ranked by kind — the same kind first —, then by how close their themes
 *   are, then by the walk to them from the stop before and on to the stop
 *   after, then by identifier.
 *
 * Empty when the Place is not a stop of the Route.
 */
export function similarPlaces(
  problem: PlanningProblem,
  route: PlannedRoute,
  placeId: string,
  verify: Verify,
  limit: number,
): string[] {
  const keys = route.stops.map((stop) => stopKey(stopRefOf(stop)));
  const at = keys.indexOf(`place:${placeId}`);
  const byKey = candidatesByKey(problem);
  const located = byKey.get(`place:${placeId}`);
  const original = located?.candidate;
  if (at < 0 || original?.type !== 'place') return [];

  const nodeAt = (index: number, otherwise: number): number => {
    const key = keys[index];
    return key === undefined ? otherwise : (byKey.get(key)?.node ?? otherwise);
  };
  const before = at === 0 ? 0 : nodeAt(at - 1, 0);
  const after = at === keys.length - 1 ? 1 : nodeAt(at + 1, 1);
  const excluded = exclusionRule(problem);
  const onRoute = new Set(keys);

  const ranked: Ranked[] = [];
  for (const [key, { candidate, node }] of byKey) {
    if (candidate.type !== 'place' || onRoute.has(key)) continue;
    if (isCustomPlace(candidate.placeId) || candidate.status !== 'open') continue;
    if (excluded(candidate).length > 0) continue;
    const there = problem.travel.seconds[before]?.[node] ?? null;
    const onward = problem.travel.seconds[node]?.[after] ?? null;
    ranked.push({
      placeId: candidate.placeId,
      otherKind: candidate.kind === original.kind ? 0 : 1,
      themes: themeDistance(original, candidate),
      detour: there === null || onward === null ? NO_PATH_SECONDS : there + onward,
    });
  }
  ranked.sort(compareRanked);

  const fitting: string[] = [];
  for (const entry of ranked) {
    if (fitting.length >= limit) break;
    const outcome = applyLocalEdit(
      problem,
      route,
      { op: 'replace', placeId, withPlaceId: entry.placeId },
      verify,
    );
    if (outcome.applied && outcome.violations.length === 0) fitting.push(entry.placeId);
  }
  return fitting;
}

/**
 * The spare Places a Route carries for its edits (ADR-0009, point 5, as
 * amended): for every Place of the Route, in its order, the first `perStop`
 * Places that may replace it, each once — those of an earlier stop are not
 * offered twice. In the order they were chosen.
 */
export function chooseSpares(
  problem: PlanningProblem,
  route: PlannedRoute,
  perStop: number,
  verify: Verify,
): string[] {
  const chosen: string[] = [];
  const taken = new Set<string>();
  for (const stop of route.stops) {
    if (stop.type !== 'place') continue;
    const similar = similarPlaces(problem, route, stop.placeId, verify, perStop + taken.size);
    let added = 0;
    for (const placeId of similar) {
      if (added >= perStop) break;
      if (taken.has(placeId)) continue;
      taken.add(placeId);
      chosen.push(placeId);
      added += 1;
    }
  }
  return chosen;
}
