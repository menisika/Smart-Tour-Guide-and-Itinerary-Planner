import OpeningHours from 'opening_hours';
import { describe, expect, it } from 'vitest';

import type { HolidayCalendarDay } from '../../places.api.ts';
import { dayNumberOf, SECONDS_PER_DAY, writtenDayOf } from './civil-day.ts';
import { calendarOf, type CityCalendar, emptyCalendar, ruleSpans } from './rule-hours.ts';
import { mergeSpans, type Span } from './spans.ts';
import { inProcessZone, processZones } from './testing/process-zone.ts';

function day(written: string): number {
  const number = dayNumberOf(written);
  if (number === null) throw new Error(`${written} is not a day.`);
  return number;
}

/** Spans as `day hh:mm-hh:mm`, one text per span, so that a failure can be read. */
function readable(spans: readonly Span[] | null): string[] | null {
  const clock = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 16);

  return (
    spans?.map((span) => {
      const opens = writtenDayOf(Math.floor(span.from / SECONDS_PER_DAY));
      const closes = writtenDayOf(Math.floor(span.to / SECONDS_PER_DAY));
      const end = closes === opens ? clock(span.to) : `${closes} ${clock(span.to)}`;
      return `${opens} ${clock(span.from)}-${end}`;
    }) ?? null
  );
}

const utc = processZones[0] ?? { name: 'UTC', januaryOffset: 0, julyOffset: 0 };

/**
 * The parser's own reading, with the table of holidays compiled into it: the
 * one of the place it stands in for when a caller does not care (`null`).
 * The parser reads dates by the clock of the process, so it is asked in UTC.
 */
function parserItself(rule: string, firstDay: number, days: number): Span[] {
  return inProcessZone(utc, () =>
    mergeSpans(
      new OpeningHours(rule, null)
        .getOpenIntervals(
          new Date(firstDay * SECONDS_PER_DAY * 1000),
          new Date((firstDay + days) * SECONDS_PER_DAY * 1000),
        )
        .filter(([, , unknown]) => !unknown)
        .map(([opens, closes]) => ({ from: opens.getTime() / 1000, to: closes.getTime() / 1000 })),
    ),
  );
}

/** The holidays of the parser's own table over a run of days, as a calendar of ours. */
function parsersOwnCalendar(firstDay: number, days: number): CityCalendar {
  const holidays: HolidayCalendarDay[] = [];
  // Holidays next to each other come back as one span.
  for (const span of parserItself('PH', firstDay, days)) {
    for (let at = span.from; at < span.to; at += SECONDS_PER_DAY) {
      holidays.push({ day: writtenDayOf(at / SECONDS_PER_DAY), kind: 'holiday' });
    }
  }

  return calendarOf(holidays);
}

describe('a rule of opening hours over a run of days', () => {
  // 16 August 2027 is a Monday.
  const monday = day('2027-08-16');

  it('is the weekly pattern when it names no holiday', () => {
    expect(
      readable(ruleSpans('Mo-We 09:00-18:00; Sa 10:00-14:00', emptyCalendar, monday, 7)),
    ).toEqual([
      '2027-08-16 09:00-18:00',
      '2027-08-17 09:00-18:00',
      '2027-08-18 09:00-18:00',
      '2027-08-21 10:00-14:00',
    ]);
  });

  it('joins an opening that runs past midnight, and one that never closes', () => {
    expect(readable(ruleSpans('Mo,Tu 20:00-02:00', emptyCalendar, monday, 3))).toEqual([
      '2027-08-16 20:00-2027-08-17 02:00',
      '2027-08-17 20:00-2027-08-18 02:00',
    ]);
    expect(readable(ruleSpans('24/7', emptyCalendar, monday, 14))).toEqual([
      '2027-08-16 00:00-2027-08-30 00:00',
    ]);
    expect(readable(ruleSpans('Mo-Su,PH 00:00-24:00', emptyCalendar, monday, 14))).toEqual([
      '2027-08-16 00:00-2027-08-30 00:00',
    ]);
  });

  describe('that names public holidays', () => {
    const rule = 'Mo-Fr 09:00-18:00; Sa,Su,PH off';
    // A holiday on a Thursday and a Saturday that is worked: neither is known to the parser.
    const calendar = calendarOf([
      { day: '2027-08-19', kind: 'holiday' },
      { day: '2027-08-28', kind: 'working-day' },
    ]);

    it('resolves from the calendar of the city: a holiday and a moved working day', () => {
      expect(readable(ruleSpans(rule, calendar, monday, 14))).toEqual([
        '2027-08-16 09:00-18:00',
        '2027-08-17 09:00-18:00',
        '2027-08-18 09:00-18:00',
        // Thursday 19 is a holiday of the city.
        '2027-08-20 09:00-18:00',
        '2027-08-23 09:00-18:00',
        '2027-08-24 09:00-18:00',
        '2027-08-25 09:00-18:00',
        '2027-08-26 09:00-18:00',
        '2027-08-27 09:00-18:00',
        // Saturday 28 is worked.
        '2027-08-28 09:00-18:00',
      ]);
    });

    it('differs there from the table compiled into the parser, which knows neither day', () => {
      const own = readable(parserItself(rule, monday, 14));

      expect(own).toContain('2027-08-19 09:00-18:00');
      expect(own).not.toContain('2027-08-28 09:00-18:00');
    });

    it('is never answered from the table compiled into the parser', () => {
      const year = day('2027-01-01');
      const parsersHolidays = parsersOwnCalendar(year, 365).holidays;
      const open = ruleSpans('Mo-Su 10:00-18:00; PH off', emptyCalendar, year, 365);

      // The parser's own table has holidays in this year; a city whose calendar has none is open on all of them.
      expect(parsersHolidays.size).toBeGreaterThan(5);
      expect(open).toHaveLength(365);
      expect(readable(parserItself('Mo-Su 10:00-18:00; PH off', year, 365))).toHaveLength(
        365 - parsersHolidays.size,
      );
    });

    it('tells the day before a holiday, and carries an opening from a holiday past midnight', () => {
      expect(
        readable(
          ruleSpans(
            'Mo-Su 10:00-20:00; PH -1 day 10:00-16:00; PH 18:00-01:00',
            calendar,
            day('2027-08-17'),
            4,
          ),
        ),
      ).toEqual([
        '2027-08-17 10:00-20:00',
        '2027-08-18 10:00-16:00',
        '2027-08-19 18:00-2027-08-20 01:00',
        '2027-08-20 10:00-20:00',
      ]);
    });

    it('keeps the weekly pattern in a year the calendar holds no day of', () => {
      // 14 August 2034 is a Monday; the calendar knows 2027 only.
      expect(readable(ruleSpans(rule, calendar, day('2034-08-14'), 7))).toEqual([
        '2034-08-14 09:00-18:00',
        '2034-08-15 09:00-18:00',
        '2034-08-16 09:00-18:00',
        '2034-08-17 09:00-18:00',
        '2034-08-18 09:00-18:00',
      ]);
    });
  });

  describe('on a moved working day', () => {
    const saturday = day('2027-08-28');
    const worked = calendarOf([{ day: '2027-08-28', kind: 'working-day' }]);
    const onTheSaturday = (rule: string, calendar: CityCalendar = worked) =>
      readable(ruleSpans(rule, calendar, saturday, 1));

    it('follows the working week, when the rule names public holidays and closes the day', () => {
      expect(onTheSaturday('Mo-Fr 09:00-13:00,14:00-18:00; Sa,Su,PH off')).toEqual([
        '2027-08-28 09:00-13:00',
        '2027-08-28 14:00-18:00',
      ]);
      expect(onTheSaturday('Mo-Fr 09:00-18:00; PH off')).toEqual(['2027-08-28 09:00-18:00']);
    });

    it('is left alone by a rule that names no holiday: nothing ties it to the calendar', () => {
      expect(onTheSaturday('Mo-Fr 09:00-18:00')).toEqual([]);
      expect(onTheSaturday('Mo-Fr 09:00-18:00; Sa,Su off')).toEqual([]);
    });

    it('keeps the hours the rule gives the day itself', () => {
      expect(onTheSaturday('Mo-Fr 09:00-18:00; Sa 10:00-14:00; PH off')).toEqual([
        '2027-08-28 10:00-14:00',
      ]);
    });

    it('gets only the times common to all five working days', () => {
      expect(onTheSaturday('Mo-Th 09:00-18:00; Fr 09:00-17:00; Sa,Su,PH off')).toEqual([
        '2027-08-28 09:00-17:00',
      ]);
      expect(onTheSaturday('Tu-Fr 10:00-18:00; Mo,Sa,Su,PH off')).toEqual([]);
    });

    it('takes the working days as ordinary days, also in a week with a holiday', () => {
      const calendar = calendarOf([
        { day: '2027-08-26', kind: 'holiday' },
        { day: '2027-08-28', kind: 'working-day' },
      ]);

      expect(onTheSaturday('Mo-Fr 09:00-18:00; Sa,Su,PH off', calendar)).toEqual([
        '2027-08-28 09:00-18:00',
      ]);
    });

    it('is an ordinary day for a rule on a day that is not in the calendar', () => {
      expect(onTheSaturday('Mo-Fr 09:00-18:00; Sa,Su,PH off', emptyCalendar)).toEqual([]);
    });
  });

  describe('with times it calls unknown', () => {
    it('is open only when it says so, while it says so at some time', () => {
      expect(
        readable(
          ruleSpans(
            'Mo-Fr 10:00-18:00; Sa 10:00-14:00 unknown "call first"',
            emptyCalendar,
            monday,
            7,
          ),
        ),
      ).toHaveLength(5);
      expect(
        readable(ruleSpans('Mo 10:00-12:00; PH "by appointment"', emptyCalendar, monday, 7)),
      ).toEqual(['2027-08-16 10:00-12:00']);
    });

    it('is not read when that is all it says over the days asked for', () => {
      expect(ruleSpans('"by appointment"', emptyCalendar, monday, 14)).toBeNull();
      expect(ruleSpans('Mo-Su 10:00-18:00 unknown', emptyCalendar, monday, 14)).toBeNull();
      expect(
        ruleSpans(
          'Mo-Fr 10:00-18:00; Sa 10:00-14:00 unknown "call first"',
          emptyCalendar,
          monday + 5,
          1,
        ),
      ).toBeNull();
      expect(
        ruleSpans(
          'Mo off; PH "by appointment"',
          calendarOf([{ day: '2027-08-19', kind: 'holiday' }]),
          monday,
          7,
        ),
      ).toBeNull();
    });

    it('is closed, and known to be, on days it calls nothing unknown', () => {
      expect(
        ruleSpans(
          'Mo-Fr 10:00-18:00; Sa 10:00-14:00 unknown "call first"',
          emptyCalendar,
          monday + 6,
          1,
        ),
      ).toEqual([]);
    });

    it('keeps a moved working day as it is: a day that may be open is not a day off', () => {
      const worked = calendarOf([{ day: '2027-08-21', kind: 'working-day' }]);

      expect(
        readable(ruleSpans('Mo-Fr 10:00-18:00; Sa "on request"; PH off', worked, monday + 4, 2)),
      ).toEqual(['2027-08-20 10:00-18:00']);
    });
  });

  it.each([
    'open when the door is open',
    'Mo-Fr 09:00-17:00; SH off',
    'sunrise-sunset',
    'PH Mo-Fr 10:00-12:00',
    'Mo-Fr 10:00, 12:00',
  ])('is not read, and so stays unknown: "%s"', (rule) => {
    expect(ruleSpans(rule, emptyCalendar, monday, 14)).toBeNull();
  });

  describe('against the parser itself, given the holidays of its own table as the calendar', () => {
    // A whole year, with a month on both sides for the calendar: the table has
    // holidays next to each other, on weekends, and at the turn of the year.
    const firstDay = day('2027-01-01');
    const calendar = parsersOwnCalendar(firstDay - 31, 365 + 62);

    it.each([
      'Mo-Fr 09:00-18:00; Sa,Su,PH off',
      'PH off; Mo-Fr 10:00-18:00',
      'Mo-Sa 10:00-20:00; PH -1 day 10:00-16:00; PH off',
      'Mo-Fr 10:00-18:00; PH,Su 10:00-14:00',
      'Fr,Sa 22:00-02:00; PH off',
      'Mo-Su 20:00-03:00; PH off',
      'Mo-Su 20:00-03:00, PH off',
      'Mo-Fr 08:00-12:00, PH 09:00-11:00',
      'Jun-Aug: PH off; Mo-Su 10:00-18:00',
      'Mo-Su 10:00-18:00; Apr-Jun: PH off',
      'Mo-Su,PH 10:00-22:00',
      'Mo-Fr 09:00-18:00; PH +1 day off',
      'Th 20:00-26:00; PH +1 day off',
      'Mo-Fr 10:00-18:00; PH -1 day,PH off',
      'Sa,PH -1 day,Su 10:00-12:00',
      'PH,PH -1 day,Sa 10:00-12:00',
      'Su,PH +1 day,PH -1 day,Mo 10:00-12:00',
      'PH,PH -1 day,PH +1 day 10:00-12:00',
      'PH,Sa,PH -1 day 10:00-12:00',
      'PH 10:00-12:00 open "holiday"',
      'Mo-Fr 10:00-18:00; PH off || "call"',
      'PH',
      'Mo-Su 10:00-12:00; week 02-52/2 PH off',
      'Mo-Su 09:00-17:00; 2027 PH off',
      'Mo-Su 00:00-24:00; PH 10:00-16:00',
      '24/7; PH off',
      'Mo-Su 18:00-04:00; PH 12:00-02:00',
      'Mo-Su 18:00-04:00; PH -1 day 18:00-23:00; PH +1 day 20:00-28:00',
      'Dec 24-26: off; Mo-Fr 09:00-18:00; PH off',
      'Mo-Fr 09:00-18:00; Sa 10:00-14:00; PH,Su off; Dec 31 09:00-13:00',
      'Mo[1],PH 10:00-12:00',
      'Mo-Fr 09:00-18:00 open "as usual"; PH closed "holiday"',
      'mo-fr 9:00-18:00;ph off',
    ])('"%s" opens at the same times over a year', (rule) => {
      const expected = parserItself(rule, firstDay, 365);

      expect(readable(ruleSpans(rule, calendar, firstDay, 365))).toEqual(readable(expected));
    });
  });

  it('is the same whatever the zone of the process', () => {
    const calendar = calendarOf([
      { day: '2027-03-12', kind: 'holiday' },
      { day: '2027-03-14', kind: 'holiday' },
      { day: '2027-03-20', kind: 'working-day' },
    ]);
    const rules = [
      'Mo-Su 02:30-05:00; PH 01:30-02:30,23:00-26:30',
      'Mo-Fr 09:00-18:00; Sa,Su,PH off',
      'Fr,Sa 22:00-02:30',
    ];
    const read = () => rules.map((rule) => ruleSpans(rule, calendar, day('2027-03-08'), 14));

    const answers = processZones.map((zone) => inProcessZone(zone, read));

    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(readable(answers[0]?.[0] ?? null)?.slice(4, 9)).toEqual([
      '2027-03-12 01:30-02:30',
      '2027-03-12 23:00-2027-03-13 05:00',
      '2027-03-14 01:30-02:30',
      '2027-03-14 23:00-2027-03-15 05:00',
      '2027-03-16 02:30-05:00',
    ]);
  });
});
