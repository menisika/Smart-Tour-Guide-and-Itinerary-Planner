import { describe, expect, it } from 'vitest';

import { dayNumberOf, mondayOf, weekdayOf, writtenDayOf } from './civil-day.ts';

describe('a day of a calendar', () => {
  it('is counted from 1 January 1970', () => {
    expect(dayNumberOf('1970-01-01')).toBe(0);
    expect(dayNumberOf('1970-01-02')).toBe(1);
    expect(dayNumberOf('2027-03-01')).toBe(20_878);
  });

  it('reads back as it was written', () => {
    for (const day of ['1999-12-31', '2028-02-29', '2031-07-04']) {
      expect(writtenDayOf(dayNumberOf(day) ?? Number.NaN)).toBe(day);
    }
  });

  it.each(['2027-02-29', '2027-13-01', '2027-00-10', '2027-1-1', '27-01-01', '', '2027-01-01T00'])(
    'is not "%s"',
    (day) => {
      expect(dayNumberOf(day)).toBeNull();
    },
  );

  it('knows its day of the week', () => {
    // 1 March 2027 is a Monday.
    const monday = dayNumberOf('2027-03-01') ?? Number.NaN;

    expect([0, 1, 2, 3, 4, 5, 6].map((offset) => weekdayOf(monday + offset))).toEqual([
      1, 2, 3, 4, 5, 6, 0,
    ]);
    expect(weekdayOf(-1)).toBe(3);
  });

  it('knows the Monday of its week', () => {
    const monday = dayNumberOf('2027-03-01') ?? Number.NaN;

    for (let offset = 0; offset < 7; offset += 1) expect(mondayOf(monday + offset)).toBe(monday);
    expect(mondayOf(monday - 1)).toBe(monday - 7);
  });
});
