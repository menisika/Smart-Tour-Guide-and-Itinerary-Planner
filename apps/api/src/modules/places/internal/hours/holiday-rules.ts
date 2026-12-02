/**
 * What a rule of opening hours says about public holidays, read from its
 * canonical spelling (`canonicalRule`), so that the dates come from the city's
 * calendar and never from the table compiled into the parser (ADR-0029,
 * point 1).
 *
 * The parser cannot be handed a calendar, and a list of dates cannot be
 * written where a rule says `PH`: in the syntax a date and a day of the week
 * are selectors of different kinds, and `Sa,Su,PH off` has no spelling with
 * dates in it. But within any seven days in a row a day of the week names
 * exactly one date. So a rule is evaluated one day at a time, and for each day
 * `PH` is written as the days of the week on which the calendar has a holiday
 * around that day (`rule-hours.ts`). The parser then reads a rule that names
 * no holiday at all.
 */
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

/** The name of a day of the week in a rule; `0` is Sunday. */
export function weekdayName(weekday: number): string {
  return WEEKDAYS[((weekday % 7) + 7) % 7] ?? 'Su';
}

/** `PH` is the holiday itself; `PH -1 day` and `PH +1 day` are the days around it. The syntax has no others. */
export type HolidayShift = -1 | 0 | 1;

export type HolidayReading =
  /** The rule names no holiday: the calendar has no say in it. */
  | { readonly kind: 'plain' }
  /** The rule names public holidays, and can be written for a day without naming them. */
  | {
      readonly kind: 'holidays';
      /**
       * The rule with each holiday selector replaced by days of the week:
       * `weekdays(shift)` gives the list for the selector with that shift, at
       * least one name, joined by commas.
       */
      readonly written: (weekdays: (shift: HolidayShift) => string) => string;
    }
  /** The rule depends on something no data of the city answers. */
  | { readonly kind: 'unreadable' };

const HOLIDAY = /\bPH\b(?: ([+-])1 day)?/g;
const WEEKDAY_NEXT = /^(?:Mo|Tu|We|Th|Fr|Sa|Su)\b/;
const WEEKDAY_LATER_IN_LIST = /^(?:,PH(?: [+-]1 day)?)*,(?:Mo|Tu|We|Th|Fr|Sa|Su)\b/;
/** School holidays: the base keeps no calendar of them. */
const SCHOOL_HOLIDAYS = /\bSH\b/;
/** Times that follow the sun: without a position the parser answers them with constants of its own. */
const SUN_TIMES = /\b(?:sunrise|sunset|dawn|dusk)\b/;

export function readHolidays(canonical: string): HolidayReading {
  // A comment is written between double quotes and cannot hold one: every
  // second piece is a comment, and says nothing about days.
  const pieces = canonical.split('"');
  const template: (string | HolidayShift)[] = [];

  for (const [index, piece] of pieces.entries()) {
    if (index % 2 === 1) {
      template.push(`"${piece}"`);
      continue;
    }
    if (SCHOOL_HOLIDAYS.test(piece) || SUN_TIMES.test(piece)) return { kind: 'unreadable' };

    let read = 0;
    for (const found of piece.matchAll(HOLIDAY)) {
      const after = piece.slice(found.index + found[0].length);
      const shift: HolidayShift = found[1] === undefined ? 0 : found[1] === '-' ? -1 : 1;

      // `PH Mo-Fr`: a holiday that falls on such a day. Days of the week
      // written in place of `PH` would read as "or", not "and".
      if (WEEKDAY_NEXT.test(after.trimStart())) return { kind: 'unreadable' };
      // `PH -1 day,Sa`: a list that starts with a day next to a holiday and
      // goes on to a day of the week. The parser itself opens such a rule on
      // no day at all, while `Sa,PH -1 day` it reads as written. Not ours to
      // choose between the two.
      const startsItsList = !piece.slice(0, found.index).endsWith(',');
      if (shift !== 0 && startsItsList && WEEKDAY_LATER_IN_LIST.test(after)) {
        return { kind: 'unreadable' };
      }

      template.push(piece.slice(read, found.index), shift);
      read = found.index + found[0].length;
    }
    template.push(piece.slice(read));
  }

  if (!template.some((part) => typeof part === 'number')) return { kind: 'plain' };

  return {
    kind: 'holidays',
    written: (weekdays) =>
      template.map((part) => (typeof part === 'number' ? weekdays(part) : part)).join(''),
  };
}
