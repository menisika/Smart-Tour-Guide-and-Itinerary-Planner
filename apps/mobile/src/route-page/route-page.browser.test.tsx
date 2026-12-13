/// <reference types="vite/client" />
import { sharedRouteOf, type PlacePhoto, type SharedRoute } from '@promenade/contracts';
import { sampleCoherentRouteVersions } from '@promenade/contracts/testing';
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import { screen } from '@testing-library/dom';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

import type { RoutePagesApi } from '../api/route-pages';
import type { HandoverSystem } from '../handover/system-type';
import { LocaleProvider } from '../i18n/LocaleProvider';
import type { MapViewProps } from '../map';
import type { RouteCollection } from '../routes/collection';
import { planningDouble } from '../routes/request/testing/answers';
import { fontNames } from '../ui/theme/fonts';
import { ThemeProvider } from '../ui/theme/theme';
import type { Scheme } from '../ui/tokens.generated';
import { RoutePageScreen, type RoutePageScreenProps } from './RoutePageScreen';

/**
 * The Route Page and its actions in a real browser (`NFR-24`, `NFR-27`;
 * ADR-0007, point 6): WCAG 2.2 level AA by axe-core on every state and on the
 * sheet that hands the Route over, in both languages and three themes, and
 * no horizontal scroll on a phone 375 pixels wide. The map is the map's own
 * suite; here it stands as a box.
 */
vi.mock('../map', () => ({
  creditReach: () => 0,
  MapView: (props: MapViewProps) => (
    <div role="img" aria-label={props.accessibilityLabel} style={{ flex: 1 }} />
  ),
}));

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PHONE = { width: 375, height: 812 } as const;
const DESK = { width: 1280, height: 800 } as const;
/** A window at 200 % text, as WCAG 1.4.4 asks it be held. */
const LARGE_TEXT = { width: 640, height: 400, textScale: 2 } as const;
const PAGE = '0d3c2b1a-9f8e-4d7c-8b6a-5f4e3d2c1b0a';

const fontFiles = import.meta.glob<string>(
  '../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

const sample = sampleCoherentRouteVersions(20261207, 300).find(
  (version) =>
    version.request.start.kind === 'point' &&
    version.route.stops.filter((stop) => stop.type === 'place').length >= 4,
);
if (sample === undefined) throw new Error('No sample.');
const firstPlace = sample.route.stops.find((stop) => stop.type === 'place');
const PHOTO: PlacePhoto | null =
  firstPlace?.type === 'place'
    ? {
        placeId: firstPlace.placeId,
        url: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
        author: 'A. Photographer',
        licence: 'CC BY-SA 4.0',
        licenceUrl: null,
        sourcePage: 'https://photos.promenade.test/first',
      }
    : null;
/** The sample with its first Place pinned by whoever made it: the page says so to its reader. */
const pinnedSample = {
  ...sample,
  route: {
    ...sample.route,
    stops: sample.route.stops.map((stop) =>
      stop === firstPlace ? { ...stop, why: [{ feature: 'pinned' as const }, ...stop.why] } : stop,
    ),
  },
};
const shared: SharedRoute = sharedRouteOf(
  pinnedSample,
  { pageId: PAGE, name: 'A long name of a walk along the old streets', timeZone: 'UTC' },
  PHOTO === null ? [] : [PHOTO],
);

const pages: RoutePagesApi = {
  address: () => Promise.resolve({ kind: 'unreachable' }),
  page: () => new Promise(() => undefined),
};
const system: HandoverSystem = {
  openLink: () => Promise.resolve(),
  saveFile: () => Promise.resolve(),
  copy: () => Promise.resolve(),
  shareLink: null,
};
const collection: RouteCollection = {
  save: () => Promise.resolve(),
  copy: () => Promise.resolve(),
  collection: () => Promise.resolve({ routes: [] }),
  open: () => Promise.resolve(null),
  versions: () => Promise.resolve([]),
  rename: () => Promise.resolve('renamed'),
  remove: () => Promise.resolve('unknown'),
  takeLines: () => Promise.resolve([]),
};

let root: Root | undefined;
let host: HTMLElement | undefined;

async function settled() {
  for (let turn = 0; turn < 4; turn += 1) {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }
  await document.fonts.ready;
}

async function show(
  lang: Locale,
  scheme: Scheme,
  size: { readonly width: number; readonly height: number },
  initial: RoutePageScreenProps['initial'],
  textScale = 1,
) {
  await page.viewport(size.width, size.height);
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${String(size.width)}px;height:${String(size.height)}px`;
  document.body.append(host);
  document.documentElement.lang = lang;
  root = createRoot(host);
  root.render(
    <ThemeProvider system="web" scheme={scheme} textScale={textScale}>
      <LocaleProvider locale={lang}>
        <View style={size}>
          <RoutePageScreen
            pageId={PAGE}
            initial={initial}
            onOpenRoute={() => undefined}
            onStart={() => undefined}
            onBack={() => undefined}
            pages={pages}
            api={planningDouble()}
            collection={collection}
            system={system}
          />
        </View>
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
  document.title = 'Route';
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
});

const schemes: readonly Scheme[] = ['light', 'dark', 'sun'];

describe.each(supportedLocales)('the Route Page in "%s"', (lang) => {
  const say = (key: MessageKey) => translate(lang, key);

  it.each(schemes)(
    'passes WCAG 2.2 level AA in every state and with its sheet: %s',
    async (scheme) => {
      const report: string[] = [];
      const seen = async (name: string) => {
        for (const found of await violations()) report.push(`${name}: ${found}`);
      };

      await show(lang, scheme, PHONE, { ok: true, route: shared });
      await seen('the Route, on a phone');
      screen
        .getAllByRole('button', { name: new RegExp(`^${say('routes.page.open')}`) })[0]
        ?.click();
      await settled();
      screen.getByRole('dialog', { name: say('routes.page.open') });
      await seen('handing it over, on a phone');
      root?.unmount();
      host?.remove();

      await show(lang, scheme, DESK, { ok: true, route: shared });
      await seen('the Route, on a desk');
      root?.unmount();
      host?.remove();

      await show(lang, scheme, PHONE, { ok: false, code: 'planning.route-page-deleted' });
      await seen('a deleted Route');
      root?.unmount();
      host?.remove();

      await show(lang, scheme, PHONE, null);
      await seen('loading');

      expect(report).toEqual([]);
    },
  );

  it.each([PHONE.width, 390])(
    'has no horizontal scroll and no squeezed sign on a phone %i pixels wide',
    async (width) => {
      const phone = { ...PHONE, width };
      await show(lang, 'light', phone, { ok: true, route: shared });
      // The pinned stop says who pinned it to the reader, in words that wrap within the row.
      screen.getByText(say('routes.page.why.pinned'));
      const wider = Array.from(host?.querySelectorAll('*') ?? []).filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.right > phone.width + 0.5;
      });
      expect(wider.map((element) => element.outerHTML.slice(0, 120))).toEqual([]);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(phone.width);
      // Every sign keeps its size where the words beside it are long: the words wrap instead.
      const squeezed = Array.from(host?.querySelectorAll('svg[width]') ?? []).filter(
        (sign) =>
          Math.abs(sign.getBoundingClientRect().width - Number(sign.getAttribute('width'))) > 0.5,
      );
      expect(squeezed.map((sign) => sign.parentElement?.textContent ?? '')).toEqual([]);
      // The bar of the web keeps to one line at the size of text a phone starts with.
      expect(screen.getByRole('navigation').getBoundingClientRect().height).toBeLessThanOrEqual(
        56.5,
      );
    },
  );

  it('covers nothing with its foot at 200 % text on a window 640 × 400', async () => {
    await show(lang, 'light', LARGE_TEXT, { ok: true, route: shared }, LARGE_TEXT.textScale);
    const main = screen.getByRole('main');
    const foot = screen.getAllByRole('button', {
      name: new RegExp(`^${say('routes.page.copy')}`),
    })[0];
    const footTop = foot?.getBoundingClientRect().top ?? 0;
    /** The part of an element on the screen: what a scrolling box around it does not hide. */
    const shownBottom = (element: Element) => {
      let bottom = element.getBoundingClientRect().bottom;
      for (
        let box = element.parentElement;
        box !== null && box !== main.parentElement;
        box = box.parentElement
      ) {
        if (/(auto|scroll|hidden)/.test(getComputedStyle(box).overflowY)) {
          bottom = Math.min(bottom, box.getBoundingClientRect().bottom);
        }
      }
      return bottom;
    };
    const covered = Array.from(main.querySelectorAll('*'))
      .filter((element) => element.childElementCount === 0 && element.textContent !== '')
      .filter((element) => {
        const top = element.getBoundingClientRect().top;
        return top < footTop && shownBottom(element) > footTop + 0.5;
      })
      .map((element) => element.textContent);
    expect(covered).toEqual([]);
  });

  it('says each action of its foot in one line on a phone 390 pixels wide, before a copy and after', async () => {
    await show(lang, 'light', { width: 390, height: 844 }, { ok: true, route: shared });
    /** How many lines the words of an action's label take. */
    const linesOf = (label: string) => {
      const action = screen.getAllByRole('button', { name: new RegExp(`^${label}`) })[0];
      const walker = document.createTreeWalker(action ?? document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.textContent !== label) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
      }
      throw new Error(`No label "${label}".`);
    };
    expect(linesOf(say('routes.page.copy'))).toBe(1);
    expect(linesOf(say('routes.page.open'))).toBeLessThanOrEqual(2);

    screen.getAllByRole('button', { name: new RegExp(`^${say('routes.page.copy')}`) })[0]?.click();
    await screen.findAllByRole('button', { name: new RegExp(`^${say('routes.page.copied')}`) });
    await settled();
    expect(linesOf(say('routes.page.copied'))).toBe(1);
  });

  it('breaks no word of its actions at 200 % text on a phone 390 pixels wide', async () => {
    await show(lang, 'light', { width: 390, height: 844 }, { ok: true, route: shared }, 2);
    const actions = [say('routes.page.copy'), say('routes.page.open')].map(
      (name) => screen.getAllByRole('button', { name: new RegExp(`^${name}`) })[0],
    );
    const broken: string[] = [];
    for (const action of actions) {
      const walker = document.createTreeWalker(action ?? document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        for (const word of text.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const lines = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)));
          if (lines.size > 1) broken.push(word[0]);
        }
      }
    }
    expect(broken).toEqual([]);
    // And neither the bar nor the actions leave the window on either side.
    const outside = [screen.getByRole('navigation'), ...actions]
      .flatMap((part) =>
        part === undefined ? [] : [part, ...Array.from(part.querySelectorAll('*'))],
      )
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.left < -0.5 || box.right > 390.5);
      });
    expect(outside.map((element) => element.textContent)).toEqual([]);
  });
});
