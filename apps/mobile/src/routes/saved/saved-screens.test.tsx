// @vitest-environment jsdom
import {
  copiedVersionOf,
  type NearbyPlaces,
  type RouteEditRequest,
  type RouteEndpoint,
  type RouteEntry,
  type RoutePlace,
  type RouteVersion,
  sharedRouteOf,
  type WalkingLine,
} from '@promenade/contracts';
import {
  createTranslator,
  interfaceCatalogue,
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

import { LocaleProvider } from '../../i18n/LocaleProvider';
import type { MapViewProps } from '../../map';
import { RoutePageScreen } from '../../route-page/RoutePageScreen';
import { browserCollection, type KeptStorage } from '../collection/browser-collection';
import type { ServerVersionRead } from '../collection/server-lines';
import type { EditTransport } from '../editing/engine';
import type { ApiAnswer } from '../../api/endpoint';
import type { RoutePagesApi } from '../../api/route-pages';
import { lineLengthMeters } from '../request/geometry';
import { distanceText, durationText } from '../request/say';
import { ok, planningDouble } from '../request/testing/answers';
import { CollectionScreen } from './CollectionScreen';
import { RouteScreen } from './RouteScreen';
import { editableVersion } from './testing/editable-version';

const map = vi.hoisted(() => ({ props: null as MapViewProps | null }));
vi.mock('../../map', () => ({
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

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const button = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${escaped(name)}`) });
const settle = () => act(() => Promise.resolve());
async function press(name: string) {
  await settle();
  fireEvent.click(button(name));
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

/** The collection of a browser over a storage in memory, with a server that takes every action. */
function collectionWithServer(read?: ServerVersionRead) {
  const sent: RouteEntry[] = [];
  const storage = memoryStorage();
  const collection = browserCollection({
    storage: () => storage,
    send: (entry) => {
      sent.push(entry);
      return Promise.resolve('applied');
    },
    ...(read === undefined ? {} : { read }),
  });
  return { collection, sent };
}

const offline: EditTransport = () => Promise.resolve({ kind: 'unreachable' });
let counter = 0;
const making = {
  newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
  now: () => 1_900_000_000 + counter,
};

/** A server that holds no Route of this device yet: no page has an address. */
const noPages: RoutePagesApi = {
  address: () =>
    Promise.resolve({ kind: 'refused', code: 'planning.route-unknown', retryAfterSeconds: null }),
  page: () => Promise.resolve({ kind: 'unreachable' }),
};

async function savedRouteScreen(locale: Locale, pages: RoutePagesApi = noPages) {
  const { collection, sent } = collectionWithServer();
  const { version } = editableVersion(3);
  await collection.save(version);
  const onBack = vi.fn();
  render(
    <LocaleProvider locale={locale}>
      <RouteScreen
        routeId={version.routeId}
        onBack={onBack}
        collection={collection}
        api={planningDouble()}
        pages={pages}
        transport={offline}
        making={making}
      />
    </LocaleProvider>,
  );
  const say = (key: MessageKey) => translate(locale, key);
  await screen.findByRole('list', { name: say('options.stops') });
  return { collection, sent, version, onBack, say };
}

describe.each(supportedLocales)('a saved Route, in "%s"', (locale) => {
  it('offers no link to share while the server does not hold the Route, and offers it once it does', async () => {
    const held = { value: false };
    const pageId = '6a0c3e2b-8f1d-4a57-9c3e-2b1d0f8e7a65';
    const pages: RoutePagesApi = {
      address: (...asked) =>
        held.value ? Promise.resolve(ok({ pageId })) : noPages.address(...asked),
      page: (asked, signal) => noPages.page(asked, signal),
    };
    const { say } = await savedRouteScreen(locale, pages);
    const copy = () =>
      screen.queryByRole('button', { name: new RegExp(`^${escaped(say('routes.share.copy'))}`) });

    await press(say('routes.share.title'));
    await screen.findByRole('dialog', { name: say('routes.share.title') });
    screen.getByText(say('routes.share.waiting'));
    expect(copy()).toBeNull();

    // The journal delivers the Route; the sheet, opened again, asks once more.
    held.value = true;
    await press(say('routes.share.title'));
    await waitFor(() => {
      expect(copy()).not.toBeNull();
    });
    expect(screen.queryByText(say('routes.share.waiting'))).toBeNull();
  });

  it('is reordered by the keys alone, with no network, and lists both versions', async () => {
    const { collection, version, say } = await savedRouteScreen(locale);
    await press(say('routes.route.edit'));
    await screen.findByRole('heading', { name: say('routes.edit.title') });

    await press(`${say('routes.edit.moveDown')}: place-a`);
    await waitFor(async () => {
      expect(await collection.versions(version.routeId)).toHaveLength(2);
    });
    const current = await collection.open(version.routeId);
    expect(current?.parentVersionId).toBe(version.versionId);
    expect(current?.route.stops.map((stop) => (stop.type === 'place' ? stop.placeId : ''))).toEqual(
      ['place-b', 'place-a', 'place-c', 'place-d'],
    );
    await waitFor(() => {
      const rows = within(screen.getByRole('list', { name: say('options.stops') })).getAllByRole(
        'listitem',
      );
      expect(rows[0]?.textContent).toContain('place-b');
    });

    await press(say('routes.route.history'));
    const history = await screen.findByRole('list', { name: say('routes.versions.title') });
    const lines = within(history).getAllByRole('listitem');
    expect(lines).toHaveLength(2);
    expect(lines[0]?.textContent).toContain(
      translate(locale, 'routes.change.moved', { name: 'place-a', position: 2 }),
    );
  });

  it('removes a Place with no network and stays within the time', async () => {
    const { collection, version, say } = await savedRouteScreen(locale);
    await press(say('routes.route.edit'));
    await press(`${say('routes.edit.remove')}: place-c`);
    await waitFor(async () => {
      expect((await collection.open(version.routeId))?.route.stops).toHaveLength(3);
    });
    expect(screen.queryByText(say('routes.edit.breaks.lead'))).toBeNull();
  });

  it('says that adding a Place from the map needs the network, and keeps nothing', async () => {
    const { collection, version, say } = await savedRouteScreen(locale);
    await press(say('routes.route.edit'));
    await press(say('routes.edit.fromMap'));
    await press('place-e');
    await press(say('routes.add.add'));
    await screen.findByText(say('routes.edit.needsNetwork'));
    expect(await collection.versions(version.routeId)).toHaveLength(1);
  });

  it('finds a Place of the city where the map is tapped, and asks the server to add it', async () => {
    const { collection, version } = await savedRouteScreen(locale);
    cleanup();
    const asked: RouteEditRequest[] = [];
    const city = version.versions.cityVersion;
    const near = (answer: ApiAnswer<NearbyPlaces>) => {
      const api = planningDouble(undefined, undefined, () => Promise.resolve(answer));
      render(
        <LocaleProvider locale={locale}>
          <RouteScreen
            routeId={version.routeId}
            onBack={vi.fn()}
            collection={collection}
            api={api}
            transport={(request) => {
              asked.push(request);
              return Promise.resolve({ kind: 'unreachable' });
            }}
            making={making}
          />
        </LocaleProvider>,
      );
    };
    const say = (key: MessageKey) => translate(locale, key);
    const tap = async () => {
      await press(say('routes.route.edit'));
      await press(say('routes.edit.fromMap'));
      await act(async () => {
        map.props?.onPick?.([2.5, 1.5]);
        await Promise.resolve();
      });
    };
    // A Place of the city the version does not carry, a Place on the Route, and a start.
    const town = (placeId: string, role: 'stop' | 'start-or-finish', meters: number) => ({
      placeId,
      kindId: 'kind-a',
      role,
      experience: 'outside' as const,
      status: 'open' as const,
      location: { latitude: 1.5, longitude: 2.5 },
      names: [{ locale: 'en', name: placeId }],
      distanceMeters: meters,
    });
    near(
      ok({
        cityId: city.cityId,
        versionId: city.versionId,
        places: [
          town('place-a', 'stop', 3),
          town('lodging', 'start-or-finish', 4),
          town('place-z', 'stop', 9),
        ],
      }),
    );
    await screen.findByRole('list', { name: say('options.stops') });
    await tap();
    await screen.findByText(say('routes.add.found'));
    // Only a Place a Route may stop at, and not one it stops at already; the nearest is chosen.
    expect(screen.queryByRole('button', { name: /^place-a/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^lodging/ })).toBeNull();
    expect(button('place-z').textContent).toContain(say('routes.add.chosen'));
    // The map marks it as the Place chosen, beside the spares.
    const marked = map.props?.routes?.find((route) => route.id === 'spares');
    expect(marked?.stops.find((stop) => stop.id === 'place-z')?.state).toBe('current');
    await press(say('routes.add.add'));
    await screen.findByText(say('routes.edit.needsNetwork'));
    expect(asked.map((request) => request.edit)).toEqual([
      { op: 'add', placeId: 'place-z', atIndex: expect.any(Number) as number },
    ]);
    expect(await collection.versions(version.routeId)).toHaveLength(1);
    cleanup();

    // With no network the tap finds nothing, and says so.
    near({ kind: 'unreachable' });
    await screen.findByRole('list', { name: say('options.stops') });
    await tap();
    await screen.findByText(say('routes.edit.needsNetwork'));
    expect(screen.queryByText(say('routes.add.found'))).toBeNull();
    cleanup();

    // A city published anew since the Route was planned: its Places cannot join it.
    near(ok({ cityId: city.cityId, versionId: 'version-2', places: [town('place-z', 'stop', 9)] }));
    await screen.findByRole('list', { name: say('options.stops') });
    await tap();
    await screen.findByText(say('routes.add.otherVersion'));
  });

  it('is renamed at once, and the server is told', async () => {
    const { collection, sent, version, say } = await savedRouteScreen(locale);
    await press(say('routes.route.manage'));
    const field = screen.getByLabelText(say('routes.name'));
    fireEvent.change(field, { target: { value: 'Evening walk' } });
    await press(say('routes.name.save'));
    await screen.findByRole('heading', { name: 'Evening walk' });
    await waitFor(() => {
      expect(sent.some((entry) => entry.type === 'route.renamed')).toBe(true);
    });
    const { routes } = await collection.collection();
    expect(routes[0]).toMatchObject({ routeId: version.routeId, name: 'Evening walk' });
  });

  it('is deleted: it leaves the collection, and its versions stay', async () => {
    const { collection, version, onBack, say } = await savedRouteScreen(locale);
    await press(say('routes.route.manage'));
    await press(say('routes.delete'));
    await waitFor(() => {
      expect(onBack).toHaveBeenCalled();
    });
    expect((await collection.collection()).routes).toHaveLength(0);
    expect(await collection.versions(version.routeId)).toHaveLength(1);
  });
});

/**
 * A copy taken from the Route Page of `original`, kept in a collection and
 * opened on its Route screen.
 */
async function copyScreen(locale: Locale, original: RouteVersion) {
  const { collection } = collectionWithServer();
  const shared = sharedRouteOf(original, {
    pageId: '0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10',
    name: null,
    timeZone: 'UTC',
  });
  const copy = copiedVersionOf(shared, {
    routeId: making.newId(),
    versionId: making.newId(),
    requestId: making.newId(),
    createdAt: making.now(),
  });
  if (copy === null) throw new Error('No copy.');
  await collection.copy(copy, { pageId: shared.pageId, sourceVersionId: shared.versionId });
  render(
    <LocaleProvider locale={locale}>
      <RouteScreen
        routeId={copy.routeId}
        onBack={() => undefined}
        collection={collection}
        api={planningDouble()}
        pages={noPages}
        transport={offline}
        making={making}
      />
    </LocaleProvider>,
  );
  const say = (key: MessageKey) => translate(locale, key);
  const stops = await screen.findByRole('list', { name: say('options.stops') });
  return { copy, say, stops };
}

describe.each(supportedLocales)('a copy of a shared Route, in "%s"', (locale) => {
  it('begins at its first Place and ends at its last where the page left the ends out, and claims no time of the person', async () => {
    const { version } = editableVersion(3);
    const cell = {
      kind: 'cell',
      centerLatitude: 1.5,
      centerLongitude: 2.5,
      sizeMeters: 125,
    } as const;
    const fromPosition: RouteVersion = {
      ...version,
      request: { ...version.request, start: cell, finish: cell },
    };
    const { copy, say, stops } = await copyScreen(locale, fromPosition);

    // No mark of a start or a finish on the map: the first and the last stops are the ends.
    expect(map.props?.start).toBeNull();
    expect(map.props?.finish).toBeNull();
    // No row of a start or a finish, and no leg of no length before the first stop.
    const rows = within(stops).getAllByRole('listitem');
    const names = copy.route.stops.map((stop) => (stop.type === 'place' ? stop.placeId : ''));
    expect(rows[0]?.textContent).toContain(names[0]);
    expect(rows.at(-1)?.textContent).toContain(names.at(-1));
    expect(stops.textContent).not.toContain(say('map.terminus.start'));
    expect(stops.textContent).not.toContain(say('options.finish'));
    expect(
      map.props?.routes?.find((route) => route.id === 'version')?.legLabels?.[0] ?? null,
    ).toBeNull();
    // Nothing said of a time the person never gave.
    const fits = translate(locale, 'options.fits', { duration: '' }).trim();
    expect(screen.queryByText(new RegExp(escaped(fits)))).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the ends the original picked on the map, as the original shows them', async () => {
    const { version } = editableVersion(3);
    const { say, stops } = await copyScreen(locale, version);

    expect(map.props?.start).toEqual([2.5, 1.5]);
    expect(map.props?.finish).toEqual([2.51, 1.51]);
    expect(stops.textContent).toContain(say('map.terminus.start'));
  });
});

describe.each(supportedLocales)('the collection, in "%s"', (locale) => {
  const say = (key: MessageKey) => translate(locale, key);

  it('lists a saved Route with its mark once it is edited, and opens it', async () => {
    const { collection } = collectionWithServer();
    const { version } = editableVersion(4);
    await collection.save(version);
    const onOpen = vi.fn();
    render(
      <LocaleProvider locale={locale}>
        <CollectionScreen collection={collection} onOpen={onOpen} onPlan={vi.fn()} />
      </LocaleProvider>,
    );
    const list = await screen.findByRole('list', { name: say('routes.segment.saved') });
    const [card, ...others] = within(list).getAllByRole('button');
    expect(others).toHaveLength(0);
    expect(screen.queryByText(say('routes.edited'))).toBeNull();
    if (card === undefined) throw new Error('No card of the saved Route.');
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith(version.routeId);
  });

  it('says there is nothing saved yet, and leads to planning', async () => {
    const { collection } = collectionWithServer();
    const onPlan = vi.fn();
    render(
      <LocaleProvider locale={locale}>
        <CollectionScreen collection={collection} onOpen={vi.fn()} onPlan={onPlan} />
      </LocaleProvider>,
    );
    await screen.findByRole('heading', { name: say('routes.empty.title') });
    await press(say('routes.new'));
    expect(onPlan).toHaveBeenCalled();
  });
});

// ── Walking lines, distances and the finish (S1.2-07) ──────────────────────

/** Where the Places of the spread version stand: a square, about 1.1 km a side. */
const CORNERS: Record<string, [number, number]> = {
  'place-a': [1, 1],
  'place-b': [1, 1.01],
  'place-c': [1.01, 1.01],
  'place-d': [1.01, 1],
};

/**
 * The editable version with its Places apart and a line along every leg; the
 * leg from the first stop to the second goes round three sides of the square,
 * three times as long as the straight segment between them.
 */
function spreadVersion(): { version: RouteVersion; around: WalkingLine } {
  const { version } = editableVersion(5);
  const at = (place: RoutePlace): RoutePlace => {
    const corner = CORNERS[place.placeId];
    return corner === undefined
      ? place
      : { ...place, location: { longitude: corner[0], latitude: corner[1] } };
  };
  const places = version.places.map(at);
  const point = (placeId: string) => CORNERS[placeId] ?? [0, 0];
  const start: [number, number] = [
    version.request.start.kind === 'point' ? version.request.start.longitude : 0,
    version.request.start.kind === 'point' ? version.request.start.latitude : 0,
  ];
  const finish: [number, number] = [
    version.request.finish.kind === 'point' ? version.request.finish.longitude : 0,
    version.request.finish.kind === 'point' ? version.request.finish.latitude : 0,
  ];
  const around: WalkingLine = [point('place-a'), [1.01, 1], [1.01, 1.01], point('place-b')];
  return {
    around,
    version: {
      ...version,
      places,
      legLines: [
        [start, point('place-a')],
        around,
        [point('place-b'), point('place-c')],
        [point('place-c'), point('place-d')],
        [point('place-d'), finish],
      ],
    },
  };
}

const translatorOf = (locale: Locale) => createTranslator(interfaceCatalogue, locale);

/** The rows of the list of stops that are legs, by what they say to a screen reader. */
const legRows = (stops: HTMLElement, locale: Locale) => {
  const prefix = translate(locale, 'options.leg', { leg: '' });
  return within(stops)
    .getAllByRole('listitem')
    .flatMap((row) => {
      const label = row.getAttribute('aria-label');
      return label?.startsWith(prefix) === true ? [label.slice(prefix.length)] : [];
    });
};

describe.each(supportedLocales)('a leg an edit made without the network, in "%s"', (locale) => {
  it('says its time and no length until the line is in, and the Route its walk, not a straight distance', async () => {
    const { version: spread, around } = spreadVersion();
    // The second leg was made on this device: it has no line yet, and is drawn straight.
    const straight: RouteVersion = {
      ...spread,
      legLines: spread.legLines.map((line, leg) => (leg === 1 ? null : line)),
    };
    const network = { up: false };
    const read: ServerVersionRead = () => Promise.resolve(network.up ? spread : null);
    const { collection } = collectionWithServer(read);
    await collection.save(straight);
    render(
      <LocaleProvider locale={locale}>
        <RouteScreen
          routeId={straight.routeId}
          onBack={() => undefined}
          collection={collection}
          api={planningDouble()}
          pages={noPages}
          transport={offline}
          making={making}
        />
      </LocaleProvider>,
    );
    const say = (key: MessageKey) => translate(locale, key);
    const translator = translatorOf(locale);
    const stops = await screen.findByRole('list', { name: say('options.stops') });
    const drawnLegs = () =>
      map.props?.routes?.find((route) => route.id === 'version')?.legLines ?? [];

    // Drawn straight between its two Places…
    expect(drawnLegs()[1]).toEqual([CORNERS['place-a'], CORNERS['place-b']]);
    const straightMeters = lineLengthMeters([
      CORNERS['place-a'] ?? [0, 0],
      CORNERS['place-b'] ?? [0, 0],
    ]);
    expect(straightMeters).toBeGreaterThan(1000);
    // …it says how long its walk takes, and no length: the segment is no walk.
    const minute = durationText(translator.t, 60);
    expect(legRows(stops, locale)[1]).toBe(minute);
    expect(legRows(stops, locale)[1]).not.toContain(distanceText(translator, straightMeters));
    // The Route's walk is its time, not a distance made of the straight segment.
    // A figure draws its unit apart from its number: it is found by the whole of its text.
    const shownAlone = (text: string) =>
      screen.queryAllByText((_, element) => element?.textContent === text).length > 0;
    const seconds = straight.route.legs.reduce((sum, leg) => sum + leg.travelSeconds, 0);
    const withStraight = spread.legLines.reduce(
      (sum, line, leg) =>
        sum +
        lineLengthMeters(
          leg === 1 ? [CORNERS['place-a'] ?? [0, 0], CORNERS['place-b'] ?? [0, 0]] : (line ?? []),
        ),
      0,
    );
    expect(shownAlone(durationText(translator.t, seconds))).toBe(true);
    expect(shownAlone(distanceText(translator, withStraight))).toBe(false);

    // The network is back, and the version is opened again: the server's line is taken in.
    network.up = true;
    await act(async () => {
      await collection.takeLines(straight.routeId);
    });
    await waitFor(() => {
      expect(drawnLegs()[1]).toEqual(around);
    });
    const aroundMeters = lineLengthMeters(around);
    expect(legRows(stops, locale)[1]).toBe(`${minute} · ${distanceText(translator, aroundMeters)}`);
    const total = spread.legLines.reduce((sum, line) => sum + lineLengthMeters(line ?? []), 0);
    expect(shownAlone(distanceText(translator, total))).toBe(true);
    expect(shownAlone(durationText(translator.t, seconds))).toBe(false);
    // Taken into the version kept, which is the same version.
    expect(await collection.open(straight.routeId)).toEqual(spread);
    expect(await collection.versions(straight.routeId)).toHaveLength(1);
  });

  it('shows no row for a leg of no time and no length', async () => {
    const { version } = spreadVersion();
    const last = version.route.legs.length - 1;
    const atTheFinish: RouteVersion = {
      ...version,
      // The finish stands a step from the last Place, at its node of the streets: the walk
      // back goes nowhere.
      request: {
        ...version.request,
        finish: { kind: 'point', latitude: 1.00001, longitude: 1.01 },
      },
      route: {
        ...version.route,
        legs: version.route.legs.map((leg, index) => (index === last ? { travelSeconds: 0 } : leg)),
      },
      legLines: version.legLines.map((line, index) =>
        index === last ? [CORNERS['place-d'] ?? [0, 0], CORNERS['place-d'] ?? [0, 0]] : line,
      ),
    };
    const { collection } = collectionWithServer();
    await collection.save(atTheFinish);
    render(
      <LocaleProvider locale={locale}>
        <RouteScreen
          routeId={atTheFinish.routeId}
          onBack={() => undefined}
          collection={collection}
          api={planningDouble()}
          pages={noPages}
          transport={offline}
          making={making}
        />
      </LocaleProvider>,
    );
    const stops = await screen.findByRole('list', { name: translate(locale, 'options.stops') });
    // A leg before each of the four stops, and none after the last.
    const legs = legRows(stops, locale);
    expect(legs).toHaveLength(4);
    const translator = translatorOf(locale);
    expect(legs.some((leg) => leg.startsWith(durationText(translator.t, 0)))).toBe(false);
    // The finish is still there, after the last stop.
    expect(within(stops).getAllByRole('listitem').at(-1)?.textContent).toContain(
      translate(locale, 'options.finish'),
    );
  });
});

describe.each(supportedLocales)('the word of the finish, in "%s"', (locale) => {
  const say = (key: MessageKey) => translate(locale, key);
  const lodging: RouteEndpoint = { kind: 'point', latitude: 1.5, longitude: 2.5 };

  /** The finish words the Route screen and the Route Page show for one version. */
  async function wordsOf(version: RouteVersion): Promise<{ route: string[]; page: string[] }> {
    const words = () =>
      [say('options.return'), say('options.finish')].filter(
        (word) => screen.queryAllByText(word).length > 0,
      );
    const { collection } = collectionWithServer();
    await collection.save(version);
    render(
      <LocaleProvider locale={locale}>
        <RouteScreen
          routeId={version.routeId}
          onBack={() => undefined}
          collection={collection}
          api={planningDouble()}
          pages={noPages}
          transport={offline}
          making={making}
        />
      </LocaleProvider>,
    );
    await screen.findByRole('list', { name: say('options.stops') });
    const route = words();
    cleanup();
    const shared = sharedRouteOf(version, {
      pageId: '7c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
      name: null,
      timeZone: 'UTC',
    });
    render(
      <LocaleProvider locale={locale}>
        <RoutePageScreen
          pageId={shared.pageId}
          initial={{ ok: true, route: shared }}
          onOpenRoute={() => undefined}
          onStart={() => undefined}
          onBack={() => undefined}
          pages={noPages}
          api={planningDouble()}
          collection={collection}
          making={making}
        />
      </LocaleProvider>,
    );
    await screen.findByRole('list', { name: say('options.stops') });
    const page = words();
    cleanup();
    return { route, page };
  }

  it('is the return when the request starts and finishes at one point, with its first leg straight and its last on the streets', async () => {
    const { version } = spreadVersion();
    const last = version.legLines.length - 1;
    const roundTrip: RouteVersion = {
      ...version,
      request: { ...version.request, start: lodging, finish: lodging },
      // Straight from the point asked for; back along the streets to their nearest node.
      legLines: version.legLines.map((line, leg) => {
        if (leg === 0) return null;
        if (leg === last) return [CORNERS['place-d'] ?? [0, 0], [2.5002, 1.5001]];
        return line;
      }),
    };
    expect(await wordsOf(roundTrip)).toEqual({
      route: [say('options.return')],
      page: [say('options.return')],
    });
  });

  it('is the finish when the request ends elsewhere, even where the drawn line comes back to its start', async () => {
    const { version } = spreadVersion();
    const elsewhere: RouteEndpoint = { kind: 'point', latitude: 1.5003, longitude: 2.5003 };
    const last = version.legLines.length - 1;
    const oneWay: RouteVersion = {
      ...version,
      request: { ...version.request, start: lodging, finish: elsewhere },
      // Both ends of the line on the one street node nearest to the two points.
      legLines: version.legLines.map((line, leg) => {
        if (leg === 0) return [[2.5001, 1.5001], CORNERS['place-a'] ?? [0, 0]];
        if (leg === last) return [CORNERS['place-d'] ?? [0, 0], [2.5001, 1.5001]];
        return line;
      }),
    };
    expect(await wordsOf(oneWay)).toEqual({
      route: [say('options.finish')],
      page: [say('options.finish')],
    });
  });
});
