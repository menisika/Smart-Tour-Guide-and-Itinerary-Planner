import type { HolidayCalendarDay } from '../../places.api.ts';
import { dayNumberOf, mondayOf, SECONDS_PER_DAY, weekdayOf } from './civil-day.ts';
import { type HolidayShift, readHolidays, weekdayName } from './holiday-rules.ts';
import { canonicalRule, type OpenTimes, openTimes } from './rule-parser.ts';
import { intersectSpans, mergeSpans, type Span } from './spans.ts';

/** The days of a holiday calendar, by their numbers (`civil-day.ts`). */
export interface CityCalendar {
  /** Public holidays. */
  readonly holidays: ReadonlySet<number>;
  /** Days that would be off and are worked instead. */
  readonly workingDays: ReadonlySet<number>;
}

export const emptyCalendar: CityCalendar = { holidays: new Set(), workingDays: new Set() };

export function calendarOf(days: readonly HolidayCalendarDay[]): CityCalendar {
  const holidays = new Set<number>();
  const workingDays = new Set<number>();

  for (const { day, kind } of days) {
    const number = dayNumberOf(day);
    if (number !== null) (kind === 'holiday' ? holidays : workingDays).add(number);
  }

  return { holidays, workingDays };
}

/**
 * When a rule of opening hours says "open" over a run of days, on the wall
 * clock of the city and by its calendar — or `null` when the rule cannot be
 * read, so that the hours stay unknown and are never guessed (ADR-0029,
 * consequences).
 *
 * **A rule that names no holiday** is read by the parser as it stands. The
 * calendar has no say in it: a source that does not tie its hours to the
 * official calendar is not assumed to follow it.
 *
 * **A rule that names public holidays** is read one day at a time, each time
 * with `PH` written as the days of the week on which the city's calendar has
 * a holiday next to that day (`holiday-rules.ts`). The parser never sees the
 * word, so the table compiled into it cannot answer. A year the calendar
 * holds no day of leaves the weekly pattern: that is what a request beyond
 * the horizon is planned on (ADR-0029, point 6).
 *
 * **A moved working day** — a day that would be off and is worked instead —
 * changes a rule only if the rule names public holidays and gives the day no
 * opening of its own. It then gets the hours that the rule gives on every day
 * from Monday to Friday of the same week, each taken as an ordinary day: the
 * times common to all five, so that a week whose days differ gives the
 * shortest of them and nothing is promised that the rule does not say for a
 * working day.
 *
 * **A time the rule itself calls unknown** — "by appointment" — is not a time
 * the Place is open; a rule that has only such times is not read at all.
 */
export function ruleSpans(
  text: string,
  calendar: CityCalendar,
  firstDay: number,
  days: number,
): Span[] | null {
  const canonical = canonicalRule(text);
  if (canonical === null) return null;

  const reading = readHolidays(canonical);
  if (reading.kind === 'unreadable') return null;
  if (reading.kind === 'plain') {
    // As the source wrote it: nothing was put in place of anything.
    return known(openTimes(text, firstDay * SECONDS_PER_DAY, (firstDay + days) * SECONDS_PER_DAY));
  }

  /** The rule on one day, given which days around it are holidays. */
  const onDay = (day: number, holidays: ReadonlySet<number>): OpenTimes | null => {
    // The parser looks at the day and at the one before it, whose opening may
    // run past midnight. Among the days of the week of these three, each names
    // one date; the day of the week three days on names none of them, and
    // stands where no holiday is near.
    const near = [day - 1, day, day + 1];
    const weekdays = (shift: HolidayShift): string => {
      const matching = near.filter((one) => holidays.has(one - shift));
      return (matching.length > 0 ? matching : [day + 3])
        .map((one) => weekdayName(weekdayOf(one)))
        .join(',');
    };

    return openTimes(reading.written(weekdays), day * SECONDS_PER_DAY, (day + 1) * SECONDS_PER_DAY);
  };

  /** The times of day the rule gives on every day from Monday to Friday of the week. */
  const onEveryWorkingDay = (day: number): OpenTimes | null => {
    const monday = mondayOf(day);
    let common: Span[] = [{ from: 0, to: SECONDS_PER_DAY }];

    for (let workingDay = monday; workingDay < monday + 5; workingDay += 1) {
      const times = onDay(workingDay, emptyCalendar.holidays);
      if (times === null) return null;

      const start = workingDay * SECONDS_PER_DAY;
      common = intersectSpans(
        common,
        mergeSpans(times.open.map((span) => ({ from: span.from - start, to: span.to - start }))),
      );
    }

    const start = day * SECONDS_PER_DAY;
    return {
      open: common.map((span) => ({ from: span.from + start, to: span.to + start })),
      unsure: false,
    };
  };

  const open: Span[] = [];
  let unsure = false;
  for (let day = firstDay; day < firstDay + days; day += 1) {
    let times = onDay(day, calendar.holidays);
    const off = times !== null && times.open.length === 0 && !times.unsure;
    if (off && calendar.workingDays.has(day)) times = onEveryWorkingDay(day);
    if (times === null) return null;

    open.push(...times.open);
    unsure ||= times.unsure;
  }

  return known({ open, unsure });
}

/**
 * The spans a rule is known to be open in. A rule that over all the days
 * gives no time it is open and some time it calls unknown — "by appointment"
 * and nothing else — says nothing that is known: its hours are unknown, which
 * is not the same as never open.
 */
function known(times: OpenTimes | null): Span[] | null {
  if (times === null || (times.open.length === 0 && times.unsure)) return null;

  return mergeSpans(times.open);
}
