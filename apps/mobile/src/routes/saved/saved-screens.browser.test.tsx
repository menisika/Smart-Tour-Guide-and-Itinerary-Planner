/// <reference types="vite/client" />
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import { screen } from '@testing-library/dom';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import type { MapViewProps } from '../../map';
import { fontNames } from '../../ui/theme/fonts';
import { ThemeProvider } from '../../ui/theme/theme';
import type { Scheme, System } from '../../ui/tokens.generated';
import { browserCollection, type KeptStorage } from '../collection/browser-collection';
import type { EditTransport } from '../editing/engine';
import { ok, planningDouble } from '../request/testing/answers';
import { CollectionScreen } from './CollectionScreen';
import { RouteScreen } from './RouteScreen';
import { editableVersion } from './testing/editable-version';

/**
 * The collection, a saved Route, its editing and its versions in a real
 * browser at the size of a phone (`NFR-24`, `NFR-27`; ADR-0007, point 6):
 * WCAG 2.2 level AA by axe-core, on the colours a browser draws and the boxes
 * it lays out. The map is the map's own suite; here it stands as a box.
 */
const map = vi.hoisted(() => ({ props: null as MapViewProps | null }));
vi.mock('../../map', () => ({
  creditReach: () => 0,
  MapView: (props: MapViewProps) => {
    map.props = props;
    return <div role="img" aria-label={props.accessibilityLabel} style={{ flex: 1 }} />;
  },
}));

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PHONE = { width: 390, height: 844 } as const;

const fontFiles = import.meta.glob<string>(
  '../../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

let root: Root | undefined;
let host: HTMLElement | undefined;

async function settled() {
  for (let turn = 0; turn < 4; turn += 1) {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }
  await document.fonts.ready;
}

function memoryStorage(): KeptStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

const offline: EditTransport = () => Promise.resolve({ kind: 'unreachable' });

async function show(lang: Locale, system: System, scheme: Scheme, children: ReactNode) {
  await page.viewport(PHONE.width, PHONE.height);
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${PHONE.width}px;height:${PHONE.height}px;overflow:hidden`;
  document.body.append(host);
  document.documentElement.lang = lang;
  root = createRoot(host);
  root.render(
    <ThemeProvider system={system} scheme={scheme}>
      <LocaleProvider locale={lang}>
        <View style={PHONE}>{children}</View>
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
  document.title = 'Routes';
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

const cases: readonly {
  readonly name: string;
  readonly system: System;
  readonly scheme: Scheme;
}[] = [
  { name: 'iOS, light', system: 'ios', scheme: 'light' },
  { name: 'iOS, dark', system: 'ios', scheme: 'dark' },
  { name: 'Android, light', system: 'android', scheme: 'light' },
  { name: 'the web, light', system: 'web', scheme: 'light' },
];

describe.each(supportedLocales)('the saved Routes in "%s"', (lang) => {
  const say = (key: MessageKey) => translate(lang, key);
  const press = async (name: string | RegExp) => {
    screen.getAllByRole('button', { name })[0]?.click();
    await settled();
  };

  it.each(cases)(
    'pass WCAG 2.2 level AA on every screen and sheet: $name',
    async ({ system, scheme }) => {
      const report: string[] = [];
      const seen = async (name: string) => {
        for (const violation of await violations()) report.push(`${name}: ${violation}`);
      };
      const storage = memoryStorage();
      const collection = browserCollection({
        storage: () => storage,
        send: () => Promise.resolve('applied'),
      });

      await show(
        lang,
        system,
        scheme,
        <CollectionScreen
          collection={collection}
          onOpen={() => undefined}
          onPlan={() => undefined}
        />,
      );
      await screen.findByRole('heading', { name: say('routes.empty.title') });
      await seen('empty collection');
      root?.unmount();
      host?.remove();

      const { version } = editableVersion(5);
      await collection.save(version);
      await show(
        lang,
        system,
        scheme,
        <CollectionScreen
          collection={collection}
          onOpen={() => undefined}
          onPlan={() => undefined}
        />,
      );
      await screen.findByRole('list', { name: say('routes.segment.saved') });
      await seen('collection');
      root?.unmount();
      host?.remove();

      const city = version.versions.cityVersion;
      // A tap on the map finds a Place of the city the version does not carry.
      const api = planningDouble(undefined, undefined, () =>
        Promise.resolve(
          ok({
            cityId: city.cityId,
            versionId: city.versionId,
            places: [
              {
                placeId: 'place-z',
                kindId: 'museum',
                role: 'stop',
                experience: 'inside',
                status: 'open',
                location: { latitude: 1.5, longitude: 2.5 },
                names: [{ locale: lang, name: 'place-z' }],
                distanceMeters: 12,
              },
            ],
          }),
        ),
      );
      await show(
        lang,
        system,
        scheme,
        <RouteScreen
          routeId={version.routeId}
          onBack={() => undefined}
          collection={collection}
          api={api}
          transport={offline}
        />,
      );
      await screen.findByRole('list', { name: say('options.stops') });
      await seen('route');
      await press(say('routes.route.manage'));
      await seen('manage');
      await press(say('routes.delete'));
      await screen.findByRole('dialog', { name: say('routes.delete.ask') });
      await seen('the question before deleting');
      await press(say('routes.delete.keep'));
      await press(say('routes.close'));
      await press(say('routes.route.edit'));
      await seen('edit');
      await press(new RegExp(`^place-a.*${say('routes.edit.more')}$`));
      await seen('stop');
      await press(say('routes.close'));
      await press(`${say('routes.edit.moveDown')}: place-a`);
      await press(say('routes.route.history'));
      await seen('versions');
      await press(say('routes.close'));
      await press(say('routes.edit.fromMap'));
      await seen('add');
      map.props?.onPick?.([2.5, 1.5]);
      await screen.findByText(say('routes.add.found'));
      await settled();
      await seen('add, a Place found on the map');
      await press(say('routes.close'));
      await press(say('routes.edit.custom'));
      await seen('custom');
      map.props?.onPick?.([2.6, 1.6]);
      await screen.findByText(say('routes.custom.point.picked'));
      await settled();
      await seen('custom, a point picked');
      root?.unmount();
      host?.remove();

      // A version edited past the time: what it breaks is listed with its size.
      const broken = editableVersion(6).version;
      await collection.save({
        ...broken,
        route: { ...broken.route, origin: 'edited' },
        violations: [
          {
            code: 'over-time-budget',
            stopIndex: null,
            candidateId: null,
            seconds: 300,
            dealbreaker: null,
          },
        ],
      });
      await show(
        lang,
        system,
        scheme,
        <RouteScreen
          routeId={broken.routeId}
          onBack={() => undefined}
          collection={collection}
          api={planningDouble()}
          transport={offline}
        />,
      );
      await screen.findByRole('list', { name: say('routes.violations') });
      await seen('route that breaks a rule');
      await press(say('routes.route.edit'));
      await seen('edit that breaks a rule');
      root?.unmount();
      host?.remove();

      // A leg an edit made with no network, drawn straight and said by its time alone, and a
      // walk back of no time and no length, which has no row (S1.2-07).
      const straight = editableVersion(7).version;
      const last = straight.route.legs.length - 1;
      await collection.save({
        ...straight,
        route: {
          ...straight.route,
          legs: straight.route.legs.map((leg, index) =>
            index === last ? { travelSeconds: 0 } : leg,
          ),
        },
        legLines: straight.legLines.map((line, leg) => {
          if (leg === 1) return null;
          return leg === last
            ? [
                [2.51, 1.51],
                [2.51, 1.51],
              ]
            : line;
        }),
      });
      await show(
        lang,
        system,
        scheme,
        <RouteScreen
          routeId={straight.routeId}
          onBack={() => undefined}
          collection={collection}
          api={planningDouble()}
          transport={offline}
        />,
      );
      await screen.findByRole('list', { name: say('options.stops') });
      await seen('route with a leg drawn straight');

      expect(report, report.join('\n\n')).toEqual([]);
    },
  );
});
