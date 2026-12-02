import type {
  AccessLevel,
  HolidayCalendarDay,
  HoursConfidence,
  HoursHorizon,
  PlaceExperience,
  ResolvedHours,
} from '../../places.api.ts';
import { cityClock } from './city-clock.ts';
import { dayNumberOf, SECONDS_PER_DAY } from './civil-day.ts';
import { calendarOf, ruleSpans } from './rule-hours.ts';
import { intersectSpans, mergeSpans, type Span } from './spans.ts';

/** A horizon is a day that exists and a whole number of days from it, a year of them at most. */
export class InvalidHorizonError extends RangeError {
  constructor(readonly horizon: HoursHorizon) {
    super(
      `Hours are resolved from a day written YYYY-MM-DD for 1 to ${LONGEST_HORIZON_DAYS} days, not from "${horizon.firstDay}" for ${horizon.days}.`,
    );
    this.name = 'InvalidHorizonError';
  }
}

/** Two weeks is what a city version carries (ADR-0029, point 2); a year is as far as anyone asks. */
export const LONGEST_HORIZON_DAYS = 366;

/** The first day of the horizon as a number, and how many days it has. */
export function readHorizon(horizon: HoursHorizon): { firstDay: number; days: number } {
  const firstDay = dayNumberOf(horizon.firstDay);
  if (
    firstDay === null ||
    !Number.isInteger(horizon.days) ||
    horizon.days < 1 ||
    horizon.days > LONGEST_HORIZON_DAYS
  ) {
    throw new InvalidHorizonError(horizon);
  }

  return { firstDay, days: horizon.days };
}

/** What of a city decides the hours of its Places: both are data of the city (ADR-0029, point 1). */
export interface CityTime {
  readonly timeZone: string;
  readonly calendarDays: readonly HolidayCalendarDay[];
}

/** A Place whose hours are asked for, with the levels of the tree that bind it. */
export interface PlaceToResolve {
  readonly placeId: string;
  /** Seen from outside or visited inside: the Place's own, which its kind gave it unless a Curator said otherwise. */
  readonly experience: PlaceExperience;
  /** The Place first, then each Territory above it (`CombinedAccessRules`). */
  readonly levels: readonly AccessLevel[];
}

/**
 * Resolves the hours of Places of one city over one horizon into absolute
 * intervals (ADR-0029, point 2). `city` is `null` for a Place outside every
 * city: with no zone and no calendar to read its hours in, they stay unknown.
 *
 * A rule is read once however many Places and Territories write it.
 */
export function placeResolver(
  city: CityTime | null,
  horizon: HoursHorizon,
): (place: PlaceToResolve) => ResolvedHours {
  const { firstDay, days } = readHorizon(horizon);
  const read = new Map<string, readonly Span[] | null>();

  let instantsOf: (rule: string) => readonly Span[] | null = () => null;
  if (city !== null) {
    const calendar = calendarOf(city.calendarDays);
    const clock = cityClock(
      city.timeZone,
      firstDay * SECONDS_PER_DAY,
      (firstDay + days) * SECONDS_PER_DAY,
    );

    instantsOf = (rule) => {
      let instants = read.get(rule);
      if (instants === undefined) {
        const onTheWall = ruleSpans(rule, calendar, firstDay, days);
        instants =
          onTheWall === null
            ? null
            : mergeSpans(
                onTheWall.map((span) => ({
                  from: clock.instantOf(span.from),
                  to: clock.instantOf(span.to),
                })),
              );
        read.set(rule, instants);
      }
      return instants;
    };
  }

  return (place) => {
    let confidence: HoursConfidence = 'unknown';
    let open: readonly Span[] | null = null;

    for (const level of place.levels) {
      const rules = level.rules;
      // Hours a level does not state, or states without vouching for them, bind nobody.
      if (rules?.openingHours == null || rules.hoursConfidence !== 'known') continue;

      const instants = instantsOf(rules.openingHours);
      // Written, and not read: unknown, never guessed.
      if (instants === null) continue;

      if (level.placeId === place.placeId) confidence = 'known';
      open = open === null ? instants : intersectSpans(open, instants);
    }

    return {
      placeId: place.placeId,
      confidence,
      intervals: open?.map((span) => ({ opensAt: span.from, closesAt: span.to })) ?? null,
      warnsOfUnknownHours: confidence === 'unknown' && place.experience === 'inside',
    };
  };
}
