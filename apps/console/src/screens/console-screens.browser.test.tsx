import type { ErrorEnvelope } from '@promenade/contracts';
import { createTranslator, interfaceCatalogue, supportedLocales, translate } from '@promenade/i18n';
import axe from 'axe-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { App } from '../App.tsx';
import { hoursInWords } from './places/hours-words.ts';
import { LocaleProvider } from '../i18n/InterfaceLanguage.tsx';
import '../ui/styles/fonts.css';
import '../ui/tokens.generated.css';
import '../ui/styles/console.css';
import {
  answersFor,
  curatorPerson,
  identityWith,
  NEAR_ID,
  NEAR_NAMES,
  place,
  PLACE_ID,
  places,
  refused,
  rows,
} from './testing/console-answers.ts';

/**
 * Every state of the console's screens of S1.3-05 in a real browser, held to
 * WCAG 2.2 level AA by axe-core (`NFR-27`; ADR-0007, point 6), in both
 * languages and in the light and the dark theme: the sign-in, the refusals,
 * the list of Places full, filtered to nothing and failed, the page of a
 * Place in its three parts, the merge and the split.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** What the console sent: the method, the path with its query, and the body. */
const sent: { method: string; path: string; body: unknown }[] = [];

/** Answers like the API: each path by the answer given, anything else as not found. */
function serve(answers: Record<string, { status: number; body: unknown }>) {
  sent.length = 0;
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const address = new URL(input, window.location.origin);
    const path = address.pathname;
    sent.push({
      method: init?.method ?? 'GET',
      path: `${path}${address.search}`,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
    });
    const answer = answers[path] ?? {
      status: 404,
      body: { error: { code: 'request.not-found', message: '' } },
    };
    return Promise.resolve(Response.json(answer.body, { status: answer.status }));
  });
}

async function violationsIn(theme: 'light' | 'dark') {
  document.documentElement.dataset['theme'] = theme;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  // A control that just turned on fades its opacity in: measured halfway, its
  // ink would blend with its ground, so the contrast is read once it settles.
  await Promise.all(
    document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
  );
  const results = await axe.run(document.body, {
    runOnly: { type: 'tag', values: WCAG_22_AA },
    resultTypes: ['violations'],
  });
  return results.violations.map(
    (violation) =>
      `${theme}: ${violation.id} (${violation.help})\n${violation.nodes
        .slice(0, 6)
        .map((node) =>
          `    ${node.target.join(' ')} — ${node.failureSummary ?? ''}`.replace(/\n\s*/g, ' '),
        )
        .join('\n')}`,
  );
}

/** Opens the console at an address, waits for a text of the state, and checks it in both themes. */
async function check(
  locale: (typeof supportedLocales)[number],
  path: string,
  answers: Record<string, { status: number; body: unknown }>,
  person: Parameters<typeof identityWith>[0],
  shows: string,
) {
  window.history.replaceState(null, '', path);
  document.documentElement.lang = locale;
  serve(answers);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <LocaleProvider locale={locale}>
        <App identity={identityWith(person)} />
      </LocaleProvider>,
    );
  });
  await vi.waitFor(
    () => {
      expect(document.body.textContent).toContain(shows);
    },
    { timeout: 10_000, interval: 50 },
  );
  await document.fonts.ready;
  const report = [...(await violationsIn('light')), ...(await violationsIn('dark'))];
  expect(report, report.join('\n\n')).toEqual([]);
}

const failed: ErrorEnvelope = { error: { code: 'server.unexpected', message: 'down' } };

/**
 * A term of the glossary written with a capital inside running text — "в
 * Территории", "Ключевое Место" —, which ui-rules 7.2 writes in lower case.
 */
const CAPITALISED_TERM: Readonly<Record<string, RegExp>> = {
  ru: /[а-яё,] (Мест|Территори|Вход|Маршрут|Заведени|Ключев|Куратор|Досье)/u,
  en: /[a-z,] (Place|Territor|Entrance|Route|Venue|Key place|Curator|Dossier)/u,
};

const until = (condition: () => void) => vi.waitFor(condition, { timeout: 15_000, interval: 50 });

/** What a test found, or a failure that says what it did not find. */
function present<Value>(value: Value | null | undefined, what: string): Value {
  if (value === null || value === undefined) throw new Error(`Not on the page: ${what}.`);
  return value;
}

describe.each(supportedLocales)(
  'the console in "%s" passes WCAG 2.2 level AA, light and dark',
  (locale) => {
    const say = (key: string) => translate(locale, key as never);
    const nameIn = (placeId: string) =>
      rows.find((row) => row.placeId === placeId)?.names.find((name) => name.locale === locale)
        ?.name ?? '';

    it('asks a person who is not signed in to sign in', async () => {
      await check(locale, '/places', answersFor([]), null, say('console.sign-in.google'));
    });

    it('refuses a person with no internal role, with nothing of the base', async () => {
      await check(
        locale,
        '/places',
        answersFor([]),
        { ...curatorPerson, claimedRoles: [] },
        say('console.refused.title'),
      );
      expect(document.body.textContent).not.toContain(nameIn(PLACE_ID));
    });

    it('refuses another role at the section', async () => {
      await check(
        locale,
        '/places',
        answersFor(['moderator'], refused),
        curatorPerson,
        say('console.wrong-role.title'),
      );
    });

    it('lists the Places of the town, with the Key Places and the flags', async () => {
      await check(locale, '/places', answersFor(['curator']), curatorPerson, nameIn(NEAR_ID));
    });

    it('says when nothing is found, with the way back', async () => {
      await check(
        locale,
        '/places?q=nothing',
        answersFor(['curator'], places([])),
        curatorPerson,
        say('console.places.empty.title'),
      );
    });

    it('says when the list cannot be read', async () => {
      await check(
        locale,
        '/places',
        answersFor(['curator'], failed),
        curatorPerson,
        say('console.places.failed'),
      );
    });

    it('opens a Place, with where each value came from', async () => {
      await check(
        locale,
        `/places/${PLACE_ID}`,
        answersFor(['curator']),
        curatorPerson,
        say('console.place.parking'),
      );
    });

    it('shows a hidden Place, with the way to return it', async () => {
      const answers = answersFor(['curator']);
      const hiddenPlace = {
        ...place,
        attributes: {
          ...place.attributes,
          hidden: { value: true, setBy: null, confirmedBy: null },
        },
      };
      await check(
        locale,
        `/places/${PLACE_ID}`,
        { ...answers, [`/api/console/places/${PLACE_ID}`]: { status: 200, body: hiddenPlace } },
        curatorPerson,
        say('console.place.hidden-note'),
      );
    });

    it('opens the Access Rules of a Place, with the intervals of two weeks', async () => {
      await check(
        locale,
        `/places/${PLACE_ID}/access`,
        answersFor(['curator']),
        curatorPerson,
        say('console.access.fortnight'),
      );
    });

    it('opens the history of a Place, with what can be undone', async () => {
      await check(
        locale,
        `/places/${PLACE_ID}/history`,
        answersFor(['curator']),
        curatorPerson,
        say('console.history.undo-action'),
      );
    });

    it('offers the duplicates near a Place to merge', async () => {
      await check(
        locale,
        `/places/${PLACE_ID}/merge`,
        answersFor(['curator']),
        curatorPerson,
        say('console.merge.choose-note'),
      );
      expect(document.body.textContent).toContain(nameIn(NEAR_ID));
    });

    it('splits a Place, offering back the one merged into it', async () => {
      await check(
        locale,
        `/places/${PLACE_ID}/split`,
        answersFor(['curator']),
        curatorPerson,
        say('console.split.after'),
      );
    });

    it('nests the quotes of a name inside the quotes of a text', async () => {
      await check(
        locale,
        `/places/${PLACE_ID}/history`,
        answersFor(['curator']),
        curatorPerson,
        say('console.history.undo-action'),
      );
      const nested =
        locale === 'ru' ? '«Pekarnya „Koritsa“» присоединено' : '“The ‘Cinnamon’ bakery” merged in';
      expect(document.body.textContent).toContain(nested);
      expect(document.body.textContent).not.toContain(`«${NEAR_NAMES.ru}»`);
    });

    it('writes the terms of the glossary in lower case on the page of a Place', async () => {
      for (const [path, shows] of [
        [`/places/${PLACE_ID}`, say('console.place.parking')],
        [`/places/${PLACE_ID}/access`, say('console.access.fortnight')],
      ] as const) {
        await check(locale, path, answersFor(['curator']), curatorPerson, shows);
        expect(document.body.textContent).not.toMatch(CAPITALISED_TERM[locale] ?? /$^/);
        act(() => {
          root?.unmount();
        });
        host?.remove();
      }
    });

    it('says the hours of the list in the language of the reader, and which it cannot read', async () => {
      await check(locale, '/places', answersFor(['curator']), curatorPerson, nameIn(NEAR_ID));
      const translator = createTranslator(interfaceCatalogue, locale);
      const text = document.body.textContent;
      expect(text).toContain(hoursInWords(translator, 'Mo-Su 10:00-18:00'));
      expect(text).toContain(say('console.hours.always'));
      expect(text).toContain(say('console.places.hours-unreadable'));
      expect(text).not.toContain('Mo-Su 10:00-18:00');
      expect(text).not.toContain('24/7');
    });

    it('adds a Key Place found by its name from the panel of Key Places', async () => {
      await check(
        locale,
        '/places?show=key',
        answersFor(['curator']),
        curatorPerson,
        say('console.key.add.prompt'),
      );
      const field = document.querySelector<HTMLInputElement>(
        `input[aria-label="${say('console.key.add.search')}"]`,
      );
      await userEvent.fill(present(field, 'the search of the panel'), 'Koritsa');
      await until(() => {
        expect(sent.some((one) => one.path.includes('q=Koritsa'))).toBe(true);
        expect(
          document.querySelector(`[aria-label="${say('console.key.add.found')}"]`),
        ).not.toBeNull();
      });
      const found = [
        ...document.querySelectorAll<HTMLButtonElement>(
          `[aria-label="${say('console.key.add.found')}"] .cs-item`,
        ),
      ];
      // A Place on the list already says so; the one near is not on it.
      expect(
        found.find((item) => item.textContent.includes(nameIn(PLACE_ID)))?.textContent,
      ).toContain(say('console.key.add.on-list'));
      const near = found.find((item) => item.textContent.includes(nameIn(NEAR_ID)));
      await userEvent.click(present(near, 'the Place found'));
      const report = [...(await violationsIn('light')), ...(await violationsIn('dark'))];
      expect(report, report.join('\n\n')).toEqual([]);
      const add = [...document.querySelectorAll<HTMLButtonElement>('.cs-pane-foot .cs-btn')].find(
        (button) => button.textContent === say('console.key.add.action'),
      );
      expect(add?.disabled).toBe(false);
      await userEvent.click(present(add, 'the key that adds'));
      const done = translate(locale, 'console.key.add.done', { name: nameIn(NEAR_ID) });
      await until(() => {
        expect(document.body.textContent).toContain(done);
      });
      // The edit of the Place's own page: one record, with its entry of the audit log on the server.
      expect(sent.filter((one) => one.method === 'POST')).toEqual([
        {
          method: 'POST',
          path: `/api/console/places/${NEAR_ID}/edits`,
          body: { edits: [{ attribute: 'keyPlace', value: true }] },
        },
      ]);
      // Its name in quotes, nested: «Pekarnya „Koritsa“».
      expect(done).toContain(locale === 'ru' ? '„Koritsa“' : '‘Cinnamon’');
    });

    it('shows the name of a dot of the map of Places on hover and on the focus of the keyboard', async () => {
      const centre = { latitude: 1.01, longitude: 2.01 };
      const near = present(
        rows.find((row) => row.placeId === NEAR_ID),
        'the Place near',
      );
      const onTheMap = places([{ ...near, location: centre }]);
      await check(
        locale,
        '/places?view=map',
        answersFor(['curator'], onTheMap),
        curatorPerson,
        say('console.places.map-note'),
      );
      const region = document.querySelector<HTMLElement>('.cs-map-live');
      await until(() => {
        expect(region?.dataset['mapDrawn']).toBe('true');
      });
      // The pointer over the middle of the map, where the dot stands.
      const map = present(region, 'the map');
      await userEvent.hover(map);
      await until(() => {
        expect(document.querySelector('.cs-map-tip')?.textContent).toBe(nameIn(NEAR_ID));
      });
      const report = [...(await violationsIn('light')), ...(await violationsIn('dark'))];
      expect(report, report.join('\n\n')).toEqual([]);
      await userEvent.unhover(map);

      // The keyboard reaches the map, finds the dot in its middle, says its name, and Enter opens it.
      for (let step = 0; step < 80 && document.activeElement !== region; step += 1) {
        await userEvent.tab();
      }
      expect(document.activeElement).toBe(region);
      const said = translate(locale, 'console.places.map-focus', { name: nameIn(NEAR_ID) });
      await until(() => {
        expect(document.querySelector('.cs-map-live ~ .tt-sr')?.textContent).toBe(said);
        expect(document.querySelector('.cs-map-tip')?.textContent).toBe(nameIn(NEAR_ID));
      });
      await userEvent.keyboard('{Enter}');
      await until(() => {
        expect(window.location.pathname).toBe(`/places/${NEAR_ID}`);
      });
    });

    it('says when a page of the console does not exist', async () => {
      await check(
        locale,
        '/nowhere',
        answersFor(['curator']),
        curatorPerson,
        say('console.not-found.text'),
      );
    });
  },
);
