import type { ErrorEnvelope } from '@promenade/contracts';
import { supportedLocales, translate } from '@promenade/i18n';
import axe from 'axe-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App.tsx';
import { LocaleProvider } from '../i18n/InterfaceLanguage.tsx';
import '../ui/styles/fonts.css';
import '../ui/tokens.generated.css';
import '../ui/styles/console.css';
import {
  answersFor,
  curatorPerson,
  identityWith,
  NEAR_ID,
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

/** Answers like the API: each path by the answer given, anything else as not found. */
function serve(answers: Record<string, { status: number; body: unknown }>) {
  vi.stubGlobal('fetch', (input: string) => {
    const path = new URL(input, window.location.origin).pathname;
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
