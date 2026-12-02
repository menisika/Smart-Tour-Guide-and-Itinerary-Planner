/// <reference types="vite/client" />
import { supportedLocales, translate, type Locale } from '@promenade/i18n';
import { screen } from '@testing-library/dom';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { fontNames } from '../ui/theme/fonts';
import { ThemeProvider } from '../ui/theme/theme';
import type { Scheme, System } from '../ui/tokens.generated';
import { ProfileProvider } from './ProfileProvider';
import { ProfileView } from './ProfileView';
import { SetUpScreen } from './SetUpScreen';

/**
 * The set-up of the first launch and the Profile in a real browser, at the
 * size of a phone (`NFR-24`, `NFR-27`; ADR-0007, point 6): WCAG 2.2 level AA
 * by axe-core, which measures contrast on the colours a browser draws and
 * the size of every target on the box it lays out. The components page
 * proves each component by itself; this proves them as these screens
 * arrange them.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PHONE = { width: 390, height: 844 } as const;

const fontFiles = import.meta.glob<string>(
  '../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

let root: Root | undefined;
let host: HTMLElement | undefined;

/** Rendered, laid out, and the faces in place. */
async function settled() {
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await document.fonts.ready;
}

async function show(lang: Locale, system: System, scheme: Scheme, children: ReactNode) {
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${PHONE.width}px;height:${PHONE.height}px;overflow:hidden`;
  document.body.append(host);
  document.documentElement.lang = lang;
  root = createRoot(host);
  root.render(
    <ThemeProvider system={system} scheme={scheme}>
      <LocaleProvider locale={lang}>
        <ProfileProvider>
          <View style={PHONE}>{children}</View>
        </ProfileProvider>
      </LocaleProvider>
    </ThemeProvider>,
  );
  await settled();
}

async function violations(): Promise<string[]> {
  const results = await axe.run(document.body, {
    runOnly: { type: 'tag', values: WCAG_22_AA },
    resultTypes: ['violations'],
  });
  return results.violations.map(
    (violation) =>
      `${violation.id} (${violation.help})\n${violation.nodes
        .slice(0, 6)
        .map((node) =>
          `    ${node.target.join(' ')} — ${node.failureSummary ?? ''}`.replace(/\n\s*/g, ' '),
        )
        .join('\n')}`,
  );
}

beforeAll(async () => {
  document.title = 'Profile';
  // The faces of the product, under the names the components ask for.
  await Promise.all(
    fontNames.map(async (name) => {
      const url = Object.entries(fontFiles).find(([path]) => path.endsWith(`/${name}.ttf`))?.[1];
      if (url === undefined) throw new Error(`No font file for ${name}`);
      const face = new FontFace(name, `url(${url})`);
      document.fonts.add(await face.load());
    }),
  );
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  window.localStorage.clear();
});

const cases: readonly {
  readonly name: string;
  readonly system: System;
  readonly scheme: Scheme;
}[] = [
  { name: 'iOS, light', system: 'ios', scheme: 'light' },
  { name: 'iOS, dark', system: 'ios', scheme: 'dark' },
  { name: 'iOS, bright sunlight', system: 'ios', scheme: 'sun' },
  { name: 'Android, light', system: 'android', scheme: 'light' },
  { name: 'Android, dark', system: 'android', scheme: 'dark' },
  { name: 'the web, light', system: 'web', scheme: 'light' },
];

describe.each(supportedLocales)('the set-up and the Profile in "%s"', (lang) => {
  const say = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const press = async (name: string | RegExp, role = 'button') => {
    screen.getByRole(role, { name }).click();
    await settled();
  };

  it.each(cases)('pass WCAG 2.2 level AA on every page: $name', async ({ system, scheme }) => {
    const found: Record<string, string[]> = {};

    await show(lang, system, scheme, <SetUpScreen onLeave={() => undefined} />);
    found.welcome = await violations();
    await press(say('setup.language'));
    found.language = await violations();
    await press(say('setup.language.close'));

    await press(say('setup.welcome.start'));
    // One theme liked and one not interesting: every state of a chip is on the page.
    await press(`${say('theme.history')}: ${say('setup.taste.neutral')}`);
    await press(`${say('theme.nightlife')}: ${say('setup.taste.neutral')}`);
    await press(`${say('theme.nightlife')}: ${say('setup.taste.like')}`);
    found.interests = await violations();

    await press(say('setup.next'));
    await press(say('dealbreaker.no-stairs'), 'switch');
    found.limits = await violations();
    root?.unmount();
    host?.remove();

    await show(lang, system, scheme, <ProfileView onEdit={() => undefined} />);
    found.profile = await violations();
    await press(new RegExp(`^${say('profile.storyLanguage')}`));
    found.stories = await violations();

    const report = Object.entries(found).flatMap(([page, list]) =>
      list.map((violation) => `${page}: ${violation}`),
    );
    expect(report, report.join('\n\n')).toEqual([]);
  });
});
