import { describe, expect, it } from 'vitest';

import { markupRule } from './markup-hours.ts';
import { fragmentOf, markupOf, readWebsitePage, textOf } from './page-reading.ts';

describe('the markup of a page, read by a program (ADR-0031, point 17)', () => {
  it('finds openingHours and openingHoursSpecification in JSON-LD, in a graph too, and in microdata', () => {
    const html = [
      '<script type="application/ld+json">{"@graph":[{"@type":"Cafe",',
      '"openingHours":["Mo-Fr 10:00-19:00"]}]}</script>',
      '<script type="application/ld+json">{"openingHoursSpecification":',
      '{"dayOfWeek":"https://schema.org/Saturday","opens":"11:00:00","closes":"00:00:00"}}</script>',
      '<script type="application/ld+json">not json</script>',
      '<p>Часы: <span itemprop="openingHours" content="Su 12:00-16:00">вс</span>',
      '<time itemprop="openingHours">Mo 08:00-09:00</time></p>',
    ].join('');

    expect(markupOf(html)).toEqual([
      { kind: 'text', value: 'Mo-Fr 10:00-19:00' },
      {
        kind: 'spec',
        days: ['https://schema.org/Saturday'],
        opens: '11:00:00',
        closes: '00:00:00',
      },
      { kind: 'text', value: 'Su 12:00-16:00' },
      { kind: 'text', value: 'Mo 08:00-09:00' },
    ]);
  });

  it('writes markup in the syntax of the map: days grouped by their times, a closing at midnight as 24:00', () => {
    expect(
      markupRule([
        {
          kind: 'spec',
          days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
          opens: '10:00:00',
          closes: '19:00',
        },
        { kind: 'spec', days: ['Saturday', 'Sunday'], opens: '11:00', closes: '00:00' },
      ]),
    ).toBe('Mo-Fr 10:00-19:00; Sa,Su 11:00-24:00');
    expect(markupRule([{ kind: 'text', value: 'Mo–Fr 07:30 - 19:00' }])).toBe('Mo-Fr 07:30-19:00');
    expect(markupRule([{ kind: 'text', value: 'whenever we like' }])).toBeNull();
    expect(markupRule([])).toBeNull();
  });
});

describe('the fragment of a page (ADR-0031, point 17)', () => {
  it('takes a time range beside a word about working time, in Russian, `be` and English', () => {
    expect(fragmentOf(textOf('<p>Режим работы: ежедневно 10:00–22:00, кухня до 21:30.</p>'))).toBe(
      'Режим работы: ежедневно 10:00–22:00, кухня до 21:30.',
    );
    expect(fragmentOf(textOf('<p>Гадзіны працы: аўт–нд 10:00–19:00, пн — выхадны.</p>'))).toBe(
      'Гадзіны працы: аўт–нд 10:00–19:00, пн — выхадны.',
    );
    expect(fragmentOf(textOf('<p>Reception is open daily 08:00–23:00. Call ahead.</p>'))).toBe(
      'Reception is open daily 08:00–23:00. Call ahead.',
    );
    expect(fragmentOf(textOf('<p>Часы работы: Mo-Fr:10:00-21:00,St-Su:10:00-18:00</p>'))).toBe(
      'Часы работы: Mo-Fr:10:00-21:00,St-Su:10:00-18:00',
    );
  });

  it('takes no time range without a word about working time, and keeps no telephone number', () => {
    expect(fragmentOf(textOf('<p>Доставка 10:00–22:00</p>'))).toBeNull();
    expect(fragmentOf(textOf('<p>Звоните: +000 12 345-67-89</p>'))).toBeNull();
    expect(
      fragmentOf(textOf('<p>Работаем ежедневно 10:00–22:00, тел. +000 12 345-67-89</p>')),
    ).toBe('Работаем ежедневно 10:00–22:00, тел. …');
  });

  it('cuts a fragment at its line and at three hundred characters', () => {
    const long = `Часы работы: пн–пт 10:00–19:00 ${'и ещё слова '.repeat(60)}`;
    const fragment = fragmentOf(textOf(`<p>${long}</p><p>Другой абзац</p>`));
    expect(fragment?.startsWith('Часы работы: пн–пт 10:00–19:00')).toBe(true);
    expect(fragment?.length).toBeLessThanOrEqual(300);
    expect(fragment).not.toContain('Другой абзац');
  });
});

describe('what is kept of a page', () => {
  it('keeps the hash, the markup, the fragment and whether the page names the Place or its street — nothing else', () => {
    const html =
      '<h1>Пекарня Корица</h1><p>ул. Садовая, 3</p><p>Часы работы: 08:00–20:00</p>' +
      '<footer>Тайна Секретовна Скрытая, +000 12 345-67-89</footer>';

    const facts = readWebsitePage(html, {
      names: ['Пекарня «Корица»'],
      streets: ['Садовая'],
    });

    expect(facts).toEqual({
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
      markup: [],
      fragment: 'Часы работы: 08:00–20:00',
      namesPlace: true,
      namesStreet: true,
    });
    expect(JSON.stringify(facts)).not.toMatch(/Секретовна|345-67-89|Садовая/);
  });

  it('knows a Place by the part of its name it quotes, and a page that names neither it nor its street', () => {
    const named = readWebsitePage('<p>Добро пожаловать в «Корицу»! Корица — это мы.</p>', {
      names: ['Пекарня «Корица»'],
      streets: [],
    });
    const other = readWebsitePage('<p>Шиномонтаж и мойка</p>', {
      names: ['Пекарня «Корица»', 'Bakery Koritsa'],
      streets: ['Садовая'],
    });

    expect(named.namesPlace).toBe(true);
    expect(other).toMatchObject({ namesPlace: false, namesStreet: false });
  });
});
