import { describe, expect, it } from 'vitest';

import { formatDate, formatDateTime, formatTime } from './format.ts';

/** Half past ten in the evening of 1 March 2026, at the meridian of Greenwich. */
const instant = Date.UTC(2026, 2, 1, 22, 30);
/** Three hours east of it the next day has begun. `Etc/GMT-3` is that zone. */
const east = 'Etc/GMT-3';

/** An engine may put a narrow or a non-breaking space where a plain one reads the same. */
const plain = (text: string) => text.replace(/\s/gu, ' ');

describe('a date and a time, as the language writes them', () => {
  it('writes the date in the time zone given, not in the one of the machine', () => {
    expect(plain(formatDate('en', instant, 'UTC'))).toBe('March 1, 2026');
    expect(plain(formatDate('en', instant, east))).toBe('March 2, 2026');
  });

  it('names the month in the language', () => {
    expect(plain(formatDate('ru', instant, east))).toBe('2 марта 2026 г.');
    expect(plain(formatDate('en', instant, east))).toBe('March 2, 2026');
  });

  it('writes a short date in digits, in the order of the language', () => {
    expect(formatDate('ru', instant, east, 'short')).toBe('02.03.2026');
    expect(formatDate('en', instant, east, 'short')).toBe('3/2/26');
  });

  it('writes the time of day by the clock of the language', () => {
    expect(plain(formatTime('ru', instant, east))).toBe('01:30');
    expect(plain(formatTime('en', instant, east))).toBe('1:30 AM');
    expect(plain(formatTime('ru', instant, 'UTC'))).toBe('22:30');
  });

  it('writes both together', () => {
    expect(plain(formatDateTime('ru', instant, east))).toBe('2 марта 2026 г. в 01:30');
    expect(plain(formatDateTime('en', instant, east))).toBe('March 2, 2026 at 1:30 AM');
  });

  it('takes a Date as well as a number of milliseconds', () => {
    expect(formatDate('ru', new Date(instant), east)).toBe(formatDate('ru', instant, east));
  });

  it('needs nothing but the code of a language it has never been told about', () => {
    // A language with a region — here the whole world — and one the engine has no words for: each is
    // written without a change of code.
    expect(plain(formatDate('en-001', instant, east))).toBe('2 March 2026');
    expect(formatDate('qaa', instant, east)).not.toBe('');
  });

  it('writes a date even for a code that is no language tag', () => {
    expect(formatDate('not a tag', instant, east)).not.toBe('');
  });

  it('refuses a time zone that does not exist', () => {
    expect(() => formatTime('en', instant, 'Nowhere/Nothing')).toThrow(RangeError);
  });
});
