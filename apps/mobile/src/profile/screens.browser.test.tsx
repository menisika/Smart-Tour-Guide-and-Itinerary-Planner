/// <reference types="vite/client" />
import { supportedLocales, translate, type Locale } from '@promenade/i18n';
import { screen } from '@testing-library/dom';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { fontNames } from '../ui/theme/fonts';
import { PANEL_COLUMN } from '../routes/request/layout';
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
 * arrange them. On a wide window the pages stand in a column of the width of
 * the request screen's panel, and nothing a person presses is wider than it.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PHONE = { width: 390, height: 844 } as const;
/** A window at a desk, wide enough for the column of the web. */
const DESK = { width: 1440, height: 860 } as const;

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

async function show(
  lang: Locale,
  system: System,
  scheme: Scheme,
  children: ReactNode,
  size: { readonly width: number; readonly height: number } = PHONE,
) {
  // The window itself is the size of the screen: a page reads its width from it.
  await page.viewport(size.width, size.height);
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${size.width}px;height:${size.height}px;overflow:hidden`;
  document.body.append(host);
  document.documentElement.lang = lang;
  root = createRoot(host);
  root.render(
    <ThemeProvider system={system} scheme={scheme}>
      <LocaleProvider locale={lang}>
        <ProfileProvider>
          <View style={size}>{children}</View>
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

/** Everything on the page a person presses, with the box the browser gave it. */
function controls(): DOMRect[] {
  return [
    ...document.querySelectorAll('[role=button], [role=switch], [role=radio], [role=link], a'),
  ].map((control) => control.getBoundingClientRect());
}

describe.each(supportedLocales)('the set-up and the Profile in "%s"', (lang) => {
  const say = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const press = async (name: string | RegExp, role = 'button') => {
    // A sheet with a title has a close cross beside the grabber: both are labelled alike.
    screen.getAllByRole(role, { name })[0]?.click();
    await settled();
  };

  /**
   * Walks the pages of the set-up and the Profile with its lists, and calls
   * `seen` on each with its name.
   */
  async function walk(
    system: System,
    scheme: Scheme,
    size: { readonly width: number; readonly height: number },
    seen: (page: string) => Promise<void>,
  ) {
    await show(lang, system, scheme, <SetUpScreen onLeave={() => undefined} />, size);
    await seen('welcome');
    await press(say('setup.language'));
    await seen('language');
    await press(say('setup.language.close'));

    await press(say('setup.welcome.start'));
    // One theme liked and one not interesting: every state of a chip is on the page.
    await press(`${say('theme.history')}: ${say('setup.taste.neutral')}`);
    await press(`${say('theme.nightlife')}: ${say('setup.taste.neutral')}`);
    await press(`${say('theme.nightlife')}: ${say('setup.taste.like')}`);
    await seen('interests');

    await press(say('setup.next'));
    await press(say('dealbreaker.no-stairs'), 'switch');
    await seen('limits');
    root?.unmount();
    host?.remove();

    await show(lang, system, scheme, <ProfileView onEdit={() => undefined} />, size);
    await seen('profile');
    await press(new RegExp(`^${say('profile.storyLanguage')}`));
    await seen('stories');
    await press(say('profile.close'));
    await press(say('profile.photoCredits'));
    await seen('credits');
  }

  it.each(cases)('pass WCAG 2.2 level AA on every page: $name', async ({ system, scheme }) => {
    const report: string[] = [];
    await walk(system, scheme, PHONE, async (name) => {
      for (const violation of await violations()) report.push(`${name}: ${violation}`);
    });
    expect(report, report.join('\n\n')).toEqual([]);
  });

  it('stand in a column of the width of the panel on a wide window, and pass WCAG 2.2 level AA there', async () => {
    const report: string[] = [];
    const column = PANEL_COLUMN - 2 * 16;

    await walk('web', 'light', DESK, async (name) => {
      for (const violation of await violations()) report.push(`${name}: ${violation}`);

      const boxes = controls();
      expect(boxes.length, name).toBeGreaterThan(0);
      for (const box of boxes) {
        // Nothing a person presses is wider than the column, or stands outside it.
        expect(box.width, name).toBeLessThanOrEqual(column);
        expect(box.left, name).toBeGreaterThanOrEqual(16);
        expect(box.right, name).toBeLessThanOrEqual(16 + column);
      }
    });
    expect(report, report.join('\n\n')).toEqual([]);
  });

  it.each([
    { name: 'a phone held on its side', size: { width: 844, height: 390 }, system: 'ios' as const },
    {
      name: 'a window at twice the size of text',
      size: { width: 640, height: 400 },
      system: 'web' as const,
    },
  ])('keeps the way on from the welcome in sight on $name', async ({ size, system }) => {
    await show(lang, system, 'light', <SetUpScreen onLeave={() => undefined} />, size);
    for (const name of [say('setup.welcome.start'), say('setup.skip')]) {
      const box = screen.getByRole('button', { name }).getBoundingClientRect();
      expect(box.bottom, name).toBeLessThanOrEqual(size.height);
      expect(box.top, name).toBeGreaterThanOrEqual(0);
    }
  });

  it('lays the photograph of the welcome out by the page, never by the window: so it is right in a page drawn on the server', async () => {
    // A page shorter than its window: a photograph sized from the window would take most of it.
    const short = { width: PHONE.width, height: 500 };
    await show(lang, 'web', 'light', <SetUpScreen onLeave={() => undefined} />, short);
    await expect.poll(() => document.querySelector('img')).not.toBeNull();
    await page.viewport(PHONE.width, PHONE.height);
    await settled();

    const hostTop = host?.getBoundingClientRect().top ?? 0;
    const photo = document.querySelector('img')?.getBoundingClientRect();
    const title = screen.getByText(say('setup.welcome.title')).getBoundingClientRect();
    const skip = screen.getByRole('button', { name: say('setup.skip') }).getBoundingClientRect();
    // The words begin under the photograph, and the way on ends on the page.
    expect(photo).toBeDefined();
    expect(title.top).toBeGreaterThanOrEqual(photo?.bottom ?? Infinity);
    expect(skip.bottom - hostTop).toBeLessThanOrEqual(short.height);
    expect(scrolledBoxes()).toEqual([]);
  });

  /** Every box on the page that holds more than it shows, by what it holds. */
  function scrolledBoxes(): string[] {
    return [...(host?.querySelectorAll<HTMLElement>('*') ?? [])]
      .filter((box) => /auto|scroll/.test(getComputedStyle(box).overflowY))
      .filter((box) => box.scrollHeight > box.clientHeight + 1)
      .map((box) => box.textContent.slice(0, 40));
  }

  it.each([
    { name: 'a window at a desk', size: { width: 1280, height: 800 }, system: 'web' as const },
    {
      name: 'a window at twice the size of text',
      size: { width: 640, height: 400 },
      system: 'web' as const,
    },
    { name: 'a phone held upright', size: PHONE, system: 'ios' as const },
    { name: 'an Android phone held upright', size: PHONE, system: 'android' as const },
  ])(
    'gives the words and the way on of the welcome their height first on $name: the photograph gives way, and nothing scrolls',
    async ({ size, system }) => {
      await show(lang, system, 'light', <SetUpScreen onLeave={() => undefined} />, size);
      const inset = size.width >= DESK.width - 160 ? 16 : 0;
      // The photograph is on the page once the profile has loaded, a frame or two after the first draw.
      await expect.poll(() => document.querySelector('img')).not.toBeNull();
      await settled();

      // No box of words that holds more than it shows: the whole page is in sight.
      expect(scrolledBoxes()).toEqual([]);
      const photo = document.querySelector('img')?.getBoundingClientRect();
      const words = [
        say('setup.welcome.title'),
        say('setup.welcome.note'),
        say('setup.welcome.guest'),
      ].map((text) => screen.getByText(text).getBoundingClientRect());
      const start = screen
        .getByRole('button', { name: say('setup.welcome.start') })
        .getBoundingClientRect();
      const skip = screen.getByRole('button', { name: say('setup.skip') }).getBoundingClientRect();
      expect(photo).toBeDefined();
      for (const box of words) {
        // Each line of words stands whole between the photograph and the actions.
        expect(box.top).toBeGreaterThanOrEqual(photo?.bottom ?? Infinity);
        expect(box.bottom).toBeLessThanOrEqual(start.top);
        expect(box.height).toBeGreaterThan(0);
      }
      expect(skip.bottom).toBeLessThanOrEqual(size.height - inset);
    },
  );

  it.each([
    { name: 'a phone held on its side', size: { width: 844, height: 300 }, system: 'ios' as const },
    { name: 'a short window', size: { width: 640, height: 280 }, system: 'web' as const },
  ])(
    'scrolls the welcome as a whole where even its least photograph leaves too little room: $name',
    async ({ size, system }) => {
      await show(lang, system, 'light', <SetUpScreen onLeave={() => undefined} />, size);
      await expect.poll(() => document.querySelector('img')).not.toBeNull();
      await settled();
      const photo = document.querySelector('img');
      const title = screen.getByText(say('setup.welcome.title'));
      const scrolling = [...(host?.querySelectorAll<HTMLElement>('*') ?? [])].filter((box) =>
        /auto|scroll/.test(getComputedStyle(box).overflowY),
      );
      // Whatever scrolls the words scrolls the photograph with them: no box of its own.
      const holders = scrolling.filter((box) => box.contains(title));
      expect(holders.length).toBeGreaterThan(0);
      for (const box of holders) expect(photo !== null && box.contains(photo)).toBe(true);
      // The photograph keeps a band of itself rather than vanish.
      const band =
        (photo?.getBoundingClientRect().bottom ?? 0) - (host?.getBoundingClientRect().top ?? 0);
      expect(band).toBeGreaterThanOrEqual(64);
    },
  );

  it('keeps the way back over the photograph of the Interests, clear of the count of the steps and of the heading, on a phone held on its side', async () => {
    const side = { width: 844, height: 390 };
    await show(lang, 'ios', 'light', <SetUpScreen onLeave={() => undefined} />, side);
    await expect.poll(() => document.querySelector('button')).not.toBeNull();
    await press(say('setup.welcome.start'));
    const back = screen.getByRole('button', { name: say('setup.back') }).getBoundingClientRect();
    const photo = document.querySelector('img')?.getBoundingClientRect();
    const count = screen
      .getByText(translate(lang, 'setup.step', { step: 1, steps: 2 }))
      .getBoundingClientRect();
    const heading = screen
      .getByRole('heading', { level: 1, name: say('setup.interests.title') })
      .getBoundingClientRect();
    expect(back.bottom).toBeLessThanOrEqual(photo?.bottom ?? -Infinity);
    expect(count.top).toBeGreaterThanOrEqual(back.bottom);
    expect(heading.top).toBeGreaterThanOrEqual(back.bottom);
  });
});
