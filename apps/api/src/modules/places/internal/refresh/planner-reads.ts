import type { CityVersionManifest, CityVersionPlace } from '@promenade/contracts';

import { canonicalJson } from '../city-version/canonical-json.ts';
import { cityClock } from '../hours/city-clock.ts';
import { dayNumberOf, SECONDS_PER_DAY, writtenDayOf } from '../hours/civil-day.ts';

const SECONDS_PER_WEEK = 7 * SECONDS_PER_DAY;

/** A half-open span of instants, in whole seconds since the Unix epoch. */
interface Window {
  readonly startAt: number;
  readonly endAt: number;
}

/** The instants each day of a stretch begins at in the zone, and the day after its last. */
function dayStarts(timeZone: string, firstDay: string, days: number): number[] {
  const first = dayNumberOf(firstDay);
  if (first === null) throw new RangeError(`"${firstDay}" is no day of the calendar.`);
  const clock = cityClock(timeZone, first * SECONDS_PER_DAY, (first + days) * SECONDS_PER_DAY);
  return Array.from({ length: days + 1 }, (_, index) =>
    clock.instantOf((first + index) * SECONDS_PER_DAY),
  );
}

/**
 * By how many seconds planning moves the intervals of a version for a window
 * (ADR-0029, point 6; `weeklyShiftSeconds` of the planning module, the same
 * rule): none inside the horizon; beyond it, the fewest whole weeks that
 * bring the window into it.
 */
function weeklyShift(horizon: Window, window: Window): number {
  if (window.endAt > horizon.endAt) {
    return Math.ceil((window.endAt - horizon.endAt) / SECONDS_PER_WEEK) * SECONDS_PER_WEEK;
  }
  if (window.startAt < horizon.startAt) {
    return -Math.ceil((horizon.startAt - window.startAt) / SECONDS_PER_WEEK) * SECONDS_PER_WEEK;
  }
  return 0;
}

type Intervals = CityVersionPlace['intervals'];

/** The intervals moved by `shift` and cut to the window, as planning reads them. */
function answerFor(intervals: Intervals, shift: number, window: Window): string {
  if (intervals === null) return 'unknown';
  const cut: [number, number][] = [];
  for (const interval of intervals) {
    const opensAt = Math.max(window.startAt, Math.max(0, interval.opensAt + shift));
    const closesAt = Math.min(window.endAt, interval.closesAt + shift);
    if (opensAt < closesAt) cut.push([opensAt, closesAt]);
  }
  return JSON.stringify(cut);
}

/** A Place of a version without its intervals: everything else the planner and a client read. */
function withoutIntervals(place: CityVersionPlace): string {
  const { intervals: _intervals, ...rest } = place;
  return canonicalJson(JSON.parse(JSON.stringify(rest)) as never);
}

/**
 * What differs, for the planner, between the version in force and the Places
 * a city would have now over the new horizon (ADR-0029, points 2, 6, 7;
 * ADR-0031, point 9; S1.3-07) — each a reason to publish; none, and the
 * version in force stays.
 *
 * - **A Place** that is in one and not in the other — closed for good,
 *   hidden, merged, a new one.
 * - **Anything else the version holds of a Place**: its status, kind, visit,
 *   names, flags, scores, popularity, point and the rest.
 * - **Its intervals, day by day of the new horizon**, against what the version
 *   in force answers for that day: its intervals inside its horizon, and
 *   beyond it the weekly pattern, moved by whole weeks — as a request for a
 *   day beyond its horizon is answered today. So a horizon that only moved,
 *   over a base where nothing changed, differs in nothing; a public holiday
 *   or a dated rule entering it does, as does a change of the clocks that the
 *   pattern of whole weeks does not follow.
 */
export function differencesForThePlanner(
  inForce: { readonly manifest: CityVersionManifest; readonly places: readonly CityVersionPlace[] },
  next: {
    readonly horizon: { readonly firstDay: string; readonly days: number };
    readonly places: readonly CityVersionPlace[];
  },
): string[] {
  const { timeZone } = inForce.manifest;
  const reasons: string[] = [];
  const before = new Map(inForce.places.map((place) => [place.placeId, place]));
  const after = new Map(next.places.map((place) => [place.placeId, place]));
  for (const placeId of before.keys()) {
    if (!after.has(placeId)) reasons.push(`Place ${placeId} is no longer in the version`);
  }
  for (const placeId of after.keys()) {
    if (!before.has(placeId)) reasons.push(`Place ${placeId} enters the version`);
  }

  const oldStarts = dayStarts(
    timeZone,
    inForce.manifest.horizon.firstDay,
    inForce.manifest.horizon.days,
  );
  const oldHorizon = { startAt: oldStarts[0] ?? 0, endAt: oldStarts.at(-1) ?? 0 };
  const newStarts = dayStarts(timeZone, next.horizon.firstDay, next.horizon.days);
  const firstNewDay = dayNumberOf(next.horizon.firstDay) ?? 0;

  for (const [placeId, now] of after) {
    const was = before.get(placeId);
    if (was === undefined) continue;
    if (withoutIntervals(was) !== withoutIntervals(now)) {
      reasons.push(`Place ${placeId} changed`);
      continue;
    }
    for (let day = 0; day < next.horizon.days; day += 1) {
      const window = { startAt: newStarts[day] ?? 0, endAt: newStarts[day + 1] ?? 0 };
      const shift = weeklyShift(oldHorizon, window);
      if (answerFor(was.intervals, shift, window) !== answerFor(now.intervals, 0, window)) {
        reasons.push(`Place ${placeId} keeps other hours on ${writtenDayOf(firstNewDay + day)}`);
        break;
      }
    }
  }
  return reasons;
}
