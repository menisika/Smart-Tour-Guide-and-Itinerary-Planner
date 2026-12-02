import { describe, expect, it } from 'vitest';

import { type HolidayShift, readHolidays, weekdayName } from './holiday-rules.ts';

const names: Record<HolidayShift, string> = { '-1': 'Tu', '0': 'We', '1': 'Th' };

function written(canonical: string): string | null {
  const reading = readHolidays(canonical);
  return reading.kind === 'holidays' ? reading.written((shift) => names[shift]) : reading.kind;
}

describe('what a rule says about public holidays', () => {
  it.each(['Mo-Fr 09:00-18:00; Sa,Su off', '24/7', 'easter -2 days-easter +1 day: off'])(
    'is nothing in "%s"',
    (canonical) => {
      expect(readHolidays(canonical)).toEqual({ kind: 'plain' });
    },
  );

  it('is written as days of the week, wherever the rule names holidays', () => {
    expect(written('Mo-Fr 09:00-18:00; Sa,Su,PH off')).toBe('Mo-Fr 09:00-18:00; Sa,Su,We off');
    expect(written('PH off; Mo-Fr 10:00-18:00')).toBe('We off; Mo-Fr 10:00-18:00');
    expect(written('Mo-Su,PH 10:00-22:00')).toBe('Mo-Su,We 10:00-22:00');
    expect(written('week 02-52/2 PH off')).toBe('week 02-52/2 We off');
    expect(written('Mo-Fr 08:00-12:00, PH 09:00-11:00')).toBe('Mo-Fr 08:00-12:00, We 09:00-11:00');
  });

  it('tells the day before a holiday and the day after from the holiday', () => {
    expect(written('Mo-Sa 10:00-20:00; PH -1 day 10:00-16:00; PH off')).toBe(
      'Mo-Sa 10:00-20:00; Tu 10:00-16:00; We off',
    );
    expect(written('Su,PH +1 day 10:00-12:00')).toBe('Su,Th 10:00-12:00');
    expect(written('Mo-Fr 10:00-18:00; PH -1 day,PH off')).toBe('Mo-Fr 10:00-18:00; Tu,We off');
    expect(written('Sa,PH -1 day,Su 10:00-12:00')).toBe('Sa,Tu,Su 10:00-12:00');
    expect(written('PH,PH +1 day,Sa off')).toBe('We,Th,Sa off');
  });

  it('leaves a comment as it is, even one that spells a holiday', () => {
    expect(readHolidays('Mo-Fr 09:00-18:00 "not on PH"')).toEqual({ kind: 'plain' });
    expect(written('PH 10:00-14:00 "PH and SH, until sunset"')).toBe(
      'We 10:00-14:00 "PH and SH, until sunset"',
    );
  });

  it.each([
    // A holiday that falls on a day of the week.
    'PH Mo-Fr 10:00-12:00',
    'Mo-Fr 10:00-18:00; PH Sa off',
    'PH -1 day Mo-Fr off',
    // The parser opens these on no day.
    'PH -1 day,Sa 10:00-12:00',
    'PH +1 day,Su,Mo 10:00-12:00',
    'Mo-Fr 10:00-18:00; PH -1 day,PH,Sa off',
    // School holidays, and times that follow the sun.
    'Mo-Fr 09:00-17:00; SH off',
    'SH,PH off',
    'sunrise-sunset',
    'Mo-Su (sunrise+01:00)-18:00; PH off',
    'Mo-Su 10:00-dusk',
  ])('is not answered by any data of the city in "%s"', (canonical) => {
    expect(readHolidays(canonical)).toEqual({ kind: 'unreadable' });
  });

  it('names the days of the week as rules do', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, -1].map(weekdayName)).toEqual([
      'Su',
      'Mo',
      'Tu',
      'We',
      'Th',
      'Fr',
      'Sa',
      'Su',
      'Sa',
    ]);
  });
});
