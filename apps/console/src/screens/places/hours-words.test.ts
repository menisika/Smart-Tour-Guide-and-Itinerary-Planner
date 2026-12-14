import { createTranslator, interfaceCatalogue } from '@promenade/i18n';
import { describe, expect, it } from 'vitest';

import { hoursInWords } from './hours-words.ts';

const russian = createTranslator(interfaceCatalogue, 'ru');
const english = createTranslator(interfaceCatalogue, 'en');

describe('hoursInWords', () => {
  it.each([
    ['Mo-Fr 10:00-21:00; Sa,Su 10:00-18:00', 'пн–пт 10:00–21:00; сб, вс 10:00–18:00'],
    ['Mo-Su 09:00-18:00', 'ежедневно 09:00–18:00'],
    ['10:00-22:00', 'ежедневно 10:00–22:00'],
    ['24/7', 'круглосуточно'],
    ['Tu-Su 10:00-18:00; Mo off', 'вт–вс 10:00–18:00; пн: выходной'],
    ['Mo-Fr 09:00-13:00,14:00-18:00', 'пн–пт 09:00–13:00, 14:00–18:00'],
    ['Mo-Fr 08:00-20:00, Sa 10:00-14:00', 'пн–пт 08:00–20:00; сб 10:00–14:00'],
    ['Fr,Sa 18:00-24:00; PH off', 'пт, сб 18:00–00:00; праздники: выходной'],
    ['Sa, Su 10:00 - 18:00', 'сб, вс 10:00–18:00'],
  ])('says %s in Russian', (written, said) => {
    expect(hoursInWords(russian, written)).toBe(said);
  });

  it('says the same in English, by its own clock', () => {
    expect(hoursInWords(english, 'Mo-Fr 10:00-21:00; Sa,Su 10:00-18:00')).toBe(
      'Mon–Fri 10:00 AM–9:00 PM; Sat, Sun 10:00 AM–6:00 PM',
    );
    expect(hoursInWords(english, '24/7')).toBe('around the clock');
    expect(hoursInWords(english, 'Mo off; Tu-Su 10:00-18:00')).toBe(
      'Mon: closed; Tue–Sun 10:00 AM–6:00 PM',
    );
  });

  it.each([
    ['a month', 'Jan-Mar Mo-Fr 10:00-18:00'],
    ['sunrise', 'Mo-Su sunrise-sunset'],
    ['a comment', 'Mo-Fr 10:00-18:00 "by appointment"'],
    ['a time past the day', 'Mo 25:00-26:00'],
    ['a word for "closed" the map does not write', 'closed for repairs'],
    ['nothing', '  '],
  ])('reads nothing it does not know: %s', (_what, written) => {
    expect(hoursInWords(russian, written)).toBeNull();
  });
});
