import type {
  MeasuredRouteRunEntry,
  RouteOptionMeasures,
  RouteRequest,
  RouteResponse,
  RouteRun,
  RouteRunEntry,
  RouteRunSummary,
} from '@promenade/contracts';

/**
 * How each option of a request of a run reads by numbers (S1.1-11): how much
 * of the time asked for it uses, how many Places it stops at and how densely,
 * how many of them it goes inside, and how many it shares with the other
 * options of the same answer — so that two runs are compared by numbers as
 * well as on the map.
 *
 * The measures are counted when a run is read, from the request and the
 * answer as they were stored, and never stored themselves: a run kept before
 * they existed has them too, and a better count changes every run at once.
 * A Break is no stop here, and a Place counts as visited inside when the
 * answer names it as one (`RoutePlace.experience`).
 */

const HOUR_SECONDS = 3600;

/** `part` of `whole` in whole per cent, a half rounded up; 0 of nothing is 0. */
function percentOf(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.round((part * 100) / whole);
}

/** The measures of each option of an answer, in the order of the options; none when none was offered. */
export function optionMeasures(
  request: Pick<RouteRequest, 'durationSeconds'>,
  response: RouteResponse | null,
): RouteOptionMeasures[] {
  if (response?.answer.outcome !== 'options') return [];
  const inside = new Set(
    response.places.filter((place) => place.experience === 'inside').map((place) => place.placeId),
  );
  const placesOf = response.answer.routes.map(({ route }) =>
    route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
  );

  return response.answer.routes.map(({ route }, index) => {
    const stops = placesOf[index] ?? [];
    const elsewhere = new Set(placesOf.filter((_, other) => other !== index).flat());
    const seconds = route.finishAt - route.startAt;
    return {
      optionNumber: route.optionNumber,
      timeUsedPercent: percentOf(seconds, request.durationSeconds),
      stopCount: stops.length,
      stopsPerHourTenths:
        seconds <= 0 ? 0 : Math.round((stops.length * HOUR_SECONDS * 10) / seconds),
      insidePercent: percentOf(stops.filter((placeId) => inside.has(placeId)).length, stops.length),
      repeatedPercent: percentOf(
        stops.filter((placeId) => elsewhere.has(placeId)).length,
        stops.length,
      ),
    };
  });
}

/** A request of a run as stored, with the measures of its options. */
export function measuredEntry(entry: RouteRunEntry): MeasuredRouteRunEntry {
  return { ...entry, measures: optionMeasures(entry.request, entry.response) };
}

/** A run as the base keeps it: its summary and its requests, without measures. */
export interface StoredRouteRun extends RouteRunSummary {
  readonly entries: readonly RouteRunEntry[];
}

/** A run as the page reads it: each request with the measures of its options. */
export function measuredRun({ entries, ...summary }: StoredRouteRun): RouteRun {
  return { ...summary, entries: entries.map(measuredEntry) };
}
