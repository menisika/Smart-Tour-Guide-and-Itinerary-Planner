// @vitest-environment jsdom
import { supportedLocales, translate } from '@promenade/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LocaleProvider, Reworded, type Rewording, useTranslator } from './LocaleProvider';

/**
 * A part of the interface shown to someone other than the person it was made
 * for says some of its texts in other words of the catalogue, and the rest as
 * they are, in the language of the interface.
 */

const WORDS: Rewording = { 'planning.why.pinned': 'routes.page.why.pinned' };

function Said() {
  const { t } = useTranslator();
  return (
    <ul>
      <li>{t('planning.why.pinned')}</li>
      <li>{t('planning.why.on-the-way')}</li>
      <li>{t('routes.page.edited', { date: '13' })}</li>
    </ul>
  );
}

afterEach(cleanup);

describe.each(supportedLocales)('texts said in other words, in "%s"', (locale) => {
  it('says a reworded key in its other words, and every other key as it is', () => {
    render(
      <LocaleProvider locale={locale}>
        <Reworded words={WORDS}>
          <Said />
        </Reworded>
      </LocaleProvider>,
    );
    const said = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(said).toEqual([
      translate(locale, 'routes.page.why.pinned'),
      translate(locale, 'planning.why.on-the-way'),
      translate(locale, 'routes.page.edited', { date: '13' }),
    ]);
  });

  it('says nothing in other words outside it', () => {
    render(
      <LocaleProvider locale={locale}>
        <Reworded words={WORDS}>
          <span />
        </Reworded>
        <Said />
      </LocaleProvider>,
    );
    expect(screen.getAllByRole('listitem')[0]?.textContent).toBe(
      translate(locale, 'planning.why.pinned'),
    );
  });
});
