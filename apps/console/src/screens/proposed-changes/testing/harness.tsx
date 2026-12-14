import { supportedLocales } from '@promenade/i18n';
import axe from 'axe-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect, vi } from 'vitest';

import { App } from '../../../App.tsx';
import { LocaleProvider } from '../../../i18n/InterfaceLanguage.tsx';
import { curatorPerson, identityWith } from '../../testing/console-answers.ts';

/**
 * The console in a real browser for the tests of the queues (S1.3-08): it
 * is opened at an address against canned answers, waits for a text of the
 * state, and is held to WCAG 2.2 level AA by axe-core in the light and the
 * dark theme (`NFR-27`; ADR-0007, point 6), as the tests of S1.3-05 hold
 * theirs.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export type Answers = Record<string, { readonly status: number; readonly body: unknown }>;

/** What the console sent: the method, the path with its query, and the body. */
export const sent: { method: string; path: string; body: unknown }[] = [];

let root: Root | undefined;
let host: HTMLElement | undefined;

/** Takes the console off the page after a test. */
export function unmount() {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  vi.unstubAllGlobals();
  window.localStorage.clear();
}

/** Answers like the API: each path by the answer given, anything else as not found. */
function serve(answers: Answers) {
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

/** Waits until the page holds a text. */
export const until = (condition: () => void) =>
  vi.waitFor(condition, { timeout: 15_000, interval: 50 });

/** Opens the console at an address as a Curator, and waits for a text of the state. */
export async function open(
  locale: (typeof supportedLocales)[number],
  path: string,
  answers: Answers,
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
        <App identity={identityWith(curatorPerson)} />
      </LocaleProvider>,
    );
  });
  await until(() => {
    expect(document.body.textContent).toContain(shows);
  });
  await document.fonts.ready;
}

/** Opens the console at an address, and checks the state in both themes. */
export async function check(
  locale: (typeof supportedLocales)[number],
  path: string,
  answers: Answers,
  shows: string,
) {
  await open(locale, path, answers, shows);
  const report = [...(await violationsIn('light')), ...(await violationsIn('dark'))];
  expect(report, report.join('\n\n')).toEqual([]);
}

/** What a test found, or a failure that says what it did not find. */
export function present<Value>(value: Value | null | undefined, what: string): Value {
  if (value === null || value === undefined) throw new Error(`Not on the page: ${what}.`);
  return value;
}

/** The button whose name is given, among those on the page. */
export function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) =>
      (button.getAttribute('aria-label') ?? button.textContent.trim()) === name ||
      button.textContent.trim() === name,
  );
}

/** What the console posted, in order. */
export const posted = () =>
  sent.filter((one) => one.method === 'POST').map(({ path, body }) => ({ path, body }));
