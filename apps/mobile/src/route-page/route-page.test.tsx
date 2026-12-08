// @vitest-environment jsdom
import {
  copiedVersionOf,
  sharedRouteOf,
  type PlacePhoto,
  type RouteVersion,
  type SharedRoute,
} from '@promenade/contracts';
import { sampleCoherentRouteVersions } from '@promenade/contracts/testing';
import {
  formatDate,
  formatTime,
  supportedLocales,
  translate,
  type Locale,
  type MessageKey,
} from '@promenade/i18n';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiAnswer } from '../api/endpoint';
import type { RoutePagesApi } from '../api/route-pages';
import { LocaleProvider } from '../i18n/LocaleProvider';
import type { MapViewProps } from '../map';
import type { RouteCollection } from '../routes/collection';
import { nameOf } from '../routes/request/offered';
import { planningDouble } from '../routes/request/testing/answers';
import { RoutePageScreen } from './RoutePageScreen';
import { routePageMetadata } from './route-page-metadata';

/**
 * The Route Page (`EDT-7`, `CAT-1`, `RTE-19`, `NFR-19`): a shared Route read
 * without an account, its photographs credited, a copy taken from it, and a
 * page that shows no Route saying why.
 */

const map = vi.hoisted(() => ({ props: null as MapViewProps | null }));
vi.mock('../map', () => ({
  creditReach: () => 0,
  MapView: (props: MapViewProps) => {
    map.props = props;
    return <div data-testid="map" aria-label={props.accessibilityLabel} />;
  },
}));

configure({ asyncUtilTimeout: 10_000 });
afterEach(() => {
  cleanup();
  map.props = null;
});

const PAGE = '0d3c2b1a-9f8e-4d7c-8b6a-5f4e3d2c1b0a';
const NAME = 'By the river';

const versions = sampleCoherentRouteVersions(20261207, 300);
/** A Route that begins and ends at the position of the person who shared it, with three stops at Places. */
const fromPosition = versions.find(
  (version) =>
    version.request.start.kind === 'cell' &&
    version.request.finish.kind === 'cell' &&
    version.route.stops.filter((stop) => stop.type === 'place').length >= 3,
);
if (fromPosition === undefined) throw new Error('No sample.');
const firstPlace = fromPosition.route.stops.find((stop) => stop.type === 'place');
if (firstPlace?.type !== 'place') throw new Error('No Place.');

/** A photograph of the first Place, as the read returns it once the sources of photos exist (S1.4-02). */
const PHOTO: PlacePhoto = {
  placeId: firstPlace.placeId,
  url: 'https://photos.promenade.test/first.jpg',
  author: 'A. Photographer',
  licence: 'CC BY-SA 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  sourcePage: 'https://photos.promenade.test/first',
};

const sharedOf = (version: RouteVersion, name: string | null = NAME): SharedRoute =>
  sharedRouteOf(version, { pageId: PAGE, name, timeZone: 'UTC' }, [PHOTO]);

const noPages: RoutePagesApi = {
  address: () => Promise.resolve({ kind: 'unreachable' }),
  page: () => Promise.resolve({ kind: 'unreachable' }),
};

function collectionDouble(): RouteCollection & {
  readonly copies: { version: RouteVersion; from: unknown }[];
  readonly names: [string, string | null][];
} {
  const copies: { version: RouteVersion; from: unknown }[] = [];
  const names: [string, string | null][] = [];
  return {
    copies,
    names,
    save: () => Promise.resolve(),
    copy: (version, from) => {
      copies.push({ version, from });
      return Promise.resolve();
    },
    collection: () => Promise.resolve({ routes: [] }),
    open: () => Promise.resolve(null),
    versions: () => Promise.resolve([]),
    rename: (routeId, name) => {
      names.push([routeId, name]);
      return Promise.resolve('renamed');
    },
    remove: () => Promise.resolve('unknown'),
  };
}

let counter = 0;
const making = {
  newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
  now: () => 1_900_000_000,
};

function page(
  locale: Locale,
  initial: Parameters<typeof RoutePageScreen>[0]['initial'],
  options: { pages?: RoutePagesApi; collection?: RouteCollection } = {},
) {
  const onOpenRoute = vi.fn();
  const onStart = vi.fn();
  render(
    <LocaleProvider locale={locale}>
      <RoutePageScreen
        pageId={PAGE}
        initial={initial}
        onOpenRoute={onOpenRoute}
        onStart={onStart}
        onBack={() => undefined}
        pages={options.pages ?? noPages}
        api={planningDouble()}
        collection={options.collection ?? collectionDouble()}
        making={making}
      />
    </LocaleProvider>,
  );
  const say = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  return { onOpenRoute, onStart, say };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const button = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${escaped(name)}`) });

describe.each(supportedLocales)('the Route Page, in "%s"', (locale) => {
  it('shows the stops in order with their names, and no end or leg taken from the position', () => {
    const shared = sharedOf(fromPosition);
    const { say } = page(locale, { ok: true, route: shared });

    const list = screen.getByRole('list', { name: say('options.stops') });
    const items = within(list).getAllByRole('listitem');
    const stops = fromPosition.route.stops.length;
    // Each stop, and a leg between two stops: no row of a start or a finish, nor their legs.
    expect(items).toHaveLength(stops + (stops - 1));
    const names = fromPosition.route.stops.flatMap((stop) => {
      if (stop.type !== 'place') return [];
      const place = fromPosition.places.find((one) => one.placeId === stop.placeId);
      return place === undefined ? [] : [nameOf(place, locale).name];
    });
    const text = list.textContent;
    let from = 0;
    for (const name of names) {
      const at = text.indexOf(name, from);
      expect(at).toBeGreaterThanOrEqual(from);
      from = at + name.length;
    }
    expect(map.props?.start ?? null).toBeNull();
    expect(map.props?.finish ?? null).toBeNull();
    screen.getByRole('heading', { name: NAME });
  });

  it('says the date of the last edit and when the Places were checked', () => {
    const shared = sharedOf(fromPosition);
    const { say } = page(locale, { ok: true, route: shared });
    const date = formatDate(locale, shared.editedAt * 1000, 'UTC', 'long');
    screen.getByText(say('routes.page.edited', { date }));
    screen.getByText(
      say('routes.page.kicker', { time: formatTime(locale, shared.checkedAt * 1000, 'UTC') }),
    );
  });

  it('shows a Place with its photograph, its author and its licence', () => {
    const { say } = page(locale, { ok: true, route: sharedOf(fromPosition) });
    screen.getByText(say('routes.page.photo', { author: PHOTO.author, licence: PHOTO.licence }));
    const images = Array.from(document.querySelectorAll('img')).map((image) =>
      image.getAttribute('src'),
    );
    expect(images).toContain(PHOTO.url);
  });

  it('takes a copy into the collection of this device, under the name it was shared with, and opens it', async () => {
    const collection = collectionDouble();
    const shared = sharedOf(fromPosition);
    const { onOpenRoute, say } = page(locale, { ok: true, route: shared }, { collection });

    fireEvent.click(button(say('routes.page.copy')));
    await waitFor(() => {
      expect(collection.copies).toHaveLength(1);
    });
    const [taken] = collection.copies;
    if (taken === undefined) throw new Error('No copy.');
    expect(taken.from).toEqual({ pageId: PAGE, sourceVersionId: shared.versionId });
    expect(taken.version).toEqual(
      copiedVersionOf(shared, {
        routeId: taken.version.routeId,
        versionId: taken.version.versionId,
        requestId: taken.version.requestId,
        createdAt: taken.version.createdAt,
      }),
    );
    expect(collection.names).toEqual([[taken.version.routeId, NAME]]);

    fireEvent.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${escaped(say('routes.page.copied'))}`),
      }),
    );
    expect(onOpenRoute).toHaveBeenCalledWith(taken.version.routeId);
  });

  it("says why a deleted Route is not shown, and leads to a Route of the reader's own", () => {
    const { onStart, say } = page(locale, { ok: false, code: 'planning.route-page-deleted' });
    screen.getByRole('heading', { name: say('routes.page.deleted') });
    screen.getByText(say('routes.page.deleted.note'));
    fireEvent.click(button(say('routes.page.build')));
    expect(onStart).toHaveBeenCalled();
  });

  it('reads the page from the browser where the server read nothing, and says when no Route has it', async () => {
    const pages: RoutePagesApi = {
      ...noPages,
      page: () =>
        Promise.resolve({
          kind: 'refused',
          code: 'planning.route-page-unknown',
          retryAfterSeconds: null,
        }),
    };
    const { say } = page(locale, null, { pages });
    await screen.findByRole('heading', { name: say('routes.page.unknown') });
  });

  it('says there is no connection, and tries again', async () => {
    const answers: ApiAnswer<SharedRoute>[] = [
      { kind: 'unreachable' },
      { kind: 'ok', data: sharedOf(fromPosition) },
    ];
    const pages: RoutePagesApi = {
      ...noPages,
      page: () => Promise.resolve(answers.shift() ?? { kind: 'unreachable' }),
    };
    const { say } = page(locale, null, { pages });
    await screen.findByRole('heading', { name: say('routes.page.offline') });
    await act(async () => {
      fireEvent.click(button(say('routes.retry')));
      await Promise.resolve();
    });
    await screen.findByRole('heading', { name: NAME });
  });
});

describe('the link preview of a Route Page', () => {
  it('names the Route, its stops in order and the picture at its full address', () => {
    const shared = sharedOf(fromPosition);
    const metadata = routePageMetadata(
      { ok: true, route: shared },
      PAGE,
      'en',
      'http://promenade.test:8080',
    );
    expect(metadata.title).toBe(`${NAME} — Promenade`);
    expect(metadata.openGraph?.title).toBe(NAME);
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: `http://promenade.test:8080/r/${PAGE}/preview.png`,
        width: 1200,
        height: 630,
      }),
    ]);
    const names = fromPosition.route.stops.flatMap((stop) => {
      if (stop.type !== 'place') return [];
      const place = fromPosition.places.find((one) => one.placeId === stop.placeId);
      return place === undefined ? [] : [nameOf(place, 'en').name];
    });
    expect(metadata.description).toContain(names.join(', '));
  });

  it('says in the title why a page shows no Route', () => {
    const metadata = routePageMetadata(
      { ok: false, code: 'planning.route-page-deleted' },
      PAGE,
      'ru',
      null,
    );
    expect(metadata.title).toBe(`${translate('ru', 'routes.page.deleted')} — Promenade`);
  });
});
