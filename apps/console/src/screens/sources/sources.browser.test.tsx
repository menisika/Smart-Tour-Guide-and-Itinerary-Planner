import { supportedLocales, translate } from '@promenade/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import '../../ui/styles/fonts.css';
import '../../ui/tokens.generated.css';
import '../../ui/styles/console.css';
import {
  buttonNamed,
  check,
  open,
  posted,
  present,
  unmount,
  until,
} from '../proposed-changes/testing/harness.tsx';
import { answersFor, CITY_ID } from '../testing/console-answers.ts';
import { READING_ID, sourcesAnswers } from './testing/sources-answers.ts';

/**
 * The page of Sources (`console-sources`, D-04; S1.3-08) in a real browser,
 * in both languages and both themes, held to WCAG 2.2 level AA: the Sources
 * with their ledger, the coverage and the doubtful matches on a map; the
 * Freshness Checks with the runs of one; the fragments of websites and the
 * Places to check in person; a tab that cannot be read; and every action of
 * the Curator — a pair decided, a check switched, its interval changed and
 * started by hand, hours entered, a Place confirmed — sent to its endpoint.
 */
afterEach(unmount);

const failed = { status: 500, body: { error: { code: 'server.unexpected', message: 'down' } } };

describe.each(supportedLocales)('the page of Sources in "%s"', (locale) => {
  const say = (key: string, values?: Record<string, string | number>) =>
    translate(locale, key as never, values);
  const answers = () => ({ ...answersFor(['curator']), ...sourcesAnswers() });

  it('shows each Source with its ledger, the coverage and the doubtful matches on a map', async () => {
    await check(locale, '/sources', answers(), say('console.sources.doubtful'));
    const text = document.body.textContent;
    expect(text).toContain(say('console.source.map'));
    expect(text).toContain(say('console.sources.match.base'));
    expect(text).toContain(say('console.sources.unanswered', { count: '2' }));
    expect(text).toContain(
      say('console.sources.coverage.city', { name: locale === 'ru' ? 'Gorod A' : 'Town A' }),
    );
    expect(document.querySelector('.cs-sources-map .cs-map-live')).not.toBeNull();
    // The tabs count what waits in each.
    const tabs = [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs).toEqual([
      `${say('console.sources.tab.sources')}2`,
      `${say('console.sources.tab.freshness')}4`,
      `${say('console.sources.tab.websites')}5`,
    ]);
  });

  it('shows the Freshness Checks, with the runs of the chosen one', async () => {
    await check(
      locale,
      '/sources/freshness',
      answers(),
      say('console.sources.runs', { check: say('console.check.map') }),
    );
    const text = document.body.textContent;
    expect(text).toContain(say('console.sources.found.changes', { count: 324 }));
    expect(text).toContain(say('console.sources.runs.held'));
    expect(text).toContain(say('console.sources.free'));
  });

  it('shows the fragments of websites beside the hours of the base, and the Places to check in person', async () => {
    await check(locale, '/sources/websites', answers(), say('console.sources.in-person'));
    const text = document.body.textContent;
    expect(text).toContain(say('console.sources.fragment.unreadable-lead'));
    expect(text).toContain(say('console.sources.fragment.no-model'));
    expect(text).toContain(say('console.sources.in-person.no-date'));
  });

  it('says when a tab cannot be read, with a way to try again', async () => {
    await check(
      locale,
      '/sources/websites',
      { ...answers(), [`/api/console/cities/${CITY_ID}/websites`]: failed },
      say('console.sources.sites.failed'),
    );
  });

  it('decides a doubtful pair as one place', async () => {
    await open(locale, '/sources', answers(), say('console.sources.doubtful'));
    const same = present(
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
        button.getAttribute('aria-label')?.startsWith(say('console.sources.doubtful.same')),
      ),
      'one place',
    );
    await userEvent.click(same);
    await until(() => {
      expect(posted()).toEqual([
        {
          path: '/api/console/doubtful-matches/decide',
          body: { sourceId: 'wikidata', recordId: 'Q900000301', placeId: '71', decision: 'same' },
        },
      ]);
    });
  });

  it('switches a check on, changes how often the map runs, and starts the map by hand', async () => {
    await open(
      locale,
      '/sources/freshness',
      answers(),
      say('console.sources.runs', { check: say('console.check.map') }),
    );
    await userEvent.click(
      present(
        document.querySelector(
          `[role="switch"][aria-label="${say('console.sources.switch-name', { check: say('console.check.website') })}"]`,
        ),
        'the switch of the website check',
      ),
    );
    await until(() => {
      expect(posted()).toHaveLength(1);
    });
    const often = present(
      document.querySelector<HTMLSelectElement>(
        `select[aria-label="${say('console.sources.often-name', { check: say('console.check.map') })}"]`,
      ),
      'how often the map runs',
    );
    await userEvent.selectOptions(often, '30');
    await until(() => {
      expect(posted()).toHaveLength(2);
    });
    const starts = [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
      (button) => button.textContent.trim() === say('console.sources.start'),
    );
    await userEvent.click(present(starts[0], 'the start of the map'));
    await until(() => {
      expect(document.body.textContent).toContain(
        say('console.sources.started', { check: say('console.check.map') }),
      );
    });
    expect(posted()).toEqual([
      { path: '/api/console/freshness-checks/website', body: { enabled: true } },
      { path: '/api/console/freshness-checks/map', body: { everyDays: 30 } },
      { path: '/api/console/freshness-checks/map/start', body: {} },
    ]);
  });

  it('enters the hours a fragment shows, and confirms a place to check in person', async () => {
    await open(locale, '/sources/websites', answers(), say('console.sources.in-person'));
    const field = present(
      document.querySelector<HTMLInputElement>('.cs-pane input'),
      'the field of the hours',
    );
    await userEvent.fill(field, 'Mo-Fr 10:00-21:00; Sa,Su 10:00-18:00');
    await userEvent.click(present(buttonNamed(say('console.sources.fragment.enter')), 'enter'));
    await until(() => {
      expect(document.body.textContent).toContain(say('console.sources.fragment.entered-said'));
    });
    const confirm = present(
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
        button.getAttribute('aria-label')?.startsWith(say('console.sources.in-person.confirm')),
      ),
      'confirm',
    );
    await userEvent.click(confirm);
    await until(() => {
      expect(posted()).toHaveLength(2);
    });
    expect(posted()).toEqual([
      {
        path: `/api/console/website-readings/${READING_ID}/hours`,
        body: { openingHours: 'Mo-Fr 10:00-21:00; Sa,Su 10:00-18:00' },
      },
      { path: '/api/console/places/91/confirm', body: {} },
    ]);
  });
});
