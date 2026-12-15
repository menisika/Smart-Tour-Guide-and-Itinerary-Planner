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
import { PlaceOpenerProvider } from '../place/open-place';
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

/** A photograph of the first Place, as the read of a page returns it (S1.11-01). */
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
    takeLines: () => Promise.resolve([]),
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
  options: {
    pages?: RoutePagesApi;
    collection?: RouteCollection;
    openPlace?: (placeId: string) => void;
  } = {},
) {
  const onOpenRoute = vi.fn();
  const onStart = vi.fn();
  render(
    <PlaceOpenerProvider value={options.openPlace ?? null}>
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
      </LocaleProvider>
    </PlaceOpenerProvider>,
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

  it('opens the screen of a stop’s Place from its name, and names no link without an opener', () => {
    const shared = sharedOf(fromPosition);
    const openPlace = vi.fn();
    page(locale, { ok: true, route: shared }, { openPlace });
    const first = fromPosition.route.stops.find((stop) => stop.type === 'place');
    const place = fromPosition.places.find(
      (one) => first?.type === 'place' && one.placeId === first.placeId,
    );
    if (place === undefined) throw new Error('No Place.');
    fireEvent.click(
      screen.getAllByRole('link', { name: nameOf(place, locale).name })[0] as Element,
    );
    expect(openPlace).toHaveBeenCalledWith(place.placeId);
    cleanup();

    page(locale, { ok: true, route: shared });
    expect(screen.queryAllByRole('link', { name: nameOf(place, locale).name })).toEqual([]);
  });

  it('says the date of the last edit and the day the Places were checked, not a bare time', () => {
    // Checked a day before the last edit: the two dates are told apart.
    const shared = { ...sharedOf(fromPosition), checkedAt: fromPosition.createdAt - 86_400 };
    const { say } = page(locale, { ok: true, route: shared });
    const date = formatDate(locale, shared.editedAt * 1000, 'UTC', 'long');
    screen.getByText(say('routes.page.edited', { date }));
    const checked = formatDate(locale, shared.checkedAt * 1000, 'UTC', 'long');
    const kicker = screen.getByText(say('routes.page.kicker', { date: checked }));
    // A reader on another day learns nothing from the time of day alone.
    expect(kicker.textContent).not.toContain(formatTime(locale, shared.checkedAt * 1000, 'UTC'));
  });

  it('says of a pinned stop that the person who made the Route chose it, never that the reader did', () => {
    const pinned: RouteVersion = {
      ...fromPosition,
      request: { ...fromPosition.request, pinnedPlaceIds: [firstPlace.placeId] },
      route: {
        ...fromPosition.route,
        stops: fromPosition.route.stops.map((stop) =>
          stop.type === 'place' && stop.placeId === firstPlace.placeId
            ? { ...stop, why: [{ feature: 'pinned' as const }, ...stop.why] }
            : stop,
        ),
      },
    };
    const { say } = page(locale, { ok: true, route: sharedOf(pinned) });
    const list = screen.getByRole('list', { name: say('options.stops') });
    within(list).getByText(say('routes.page.why.pinned'));
    expect(within(list).queryByText(say('planning.why.pinned'))).toBeNull();
  });

  it('shows a Place with its photograph, and its author and licence one tap away behind the camera', () => {
    const { say } = page(locale, { ok: true, route: sharedOf(fromPosition) });
    const images = Array.from(document.querySelectorAll('img')).map((image) =>
      image.getAttribute('src'),
    );
    expect(images).toContain(PHOTO.url);
    expect(screen.queryByText(`${PHOTO.author} · ${PHOTO.licence}`)).toBeNull();

    const credits = screen.getByRole('button', { name: say('routes.photos.credits') });
    expect(credits.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(credits);

    expect(credits.getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('list', { name: say('routes.photos.credits') });
    const credit = within(list).getByRole('link');
    within(credit).getByText(`${PHOTO.author} · ${PHOTO.licence}`);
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

  it('takes one copy however quickly the key is pressed again', async () => {
    const collection = collectionDouble();
    const { say } = page(locale, { ok: true, route: sharedOf(fromPosition) }, { collection });
    const key = button(say('routes.page.copy'));

    // Three presses before the page renders again, as a slow device may deliver a double tap.
    act(() => {
      key.click();
      key.click();
      key.click();
    });
    await screen.findByRole('button', {
      name: new RegExp(`^${escaped(say('routes.page.copied'))}`),
    });
    expect(collection.copies).toHaveLength(1);
    expect(collection.names).toHaveLength(1);
  });

  it('takes a copy again after one that was not saved', async () => {
    const collection = collectionDouble();
    let refusals = 1;
    const refusing: RouteCollection = {
      ...collection,
      copy: (version, from) =>
        refusals-- > 0 ? Promise.reject(new Error('Full.')) : collection.copy(version, from),
    };
    const { say } = page(
      locale,
      { ok: true, route: sharedOf(fromPosition) },
      { collection: refusing },
    );

    fireEvent.click(button(say('routes.page.copy')));
    await screen.findByText(say('routes.page.copyFailed'));
    fireEvent.click(button(say('routes.page.copy')));
    await screen.findByRole('button', {
      name: new RegExp(`^${escaped(say('routes.page.copied'))}`),
    });
    expect(collection.copies).toHaveLength(1);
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
