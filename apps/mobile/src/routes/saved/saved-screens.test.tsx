// @vitest-environment jsdom
import type { NearbyPlaces, RouteEditRequest, RouteEntry } from '@promenade/contracts';
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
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
import { browserCollection, type KeptStorage } from '../collection/browser-collection';
import type { EditTransport } from '../editing/engine';
import type { ApiAnswer } from '../../api/endpoint';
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
function collectionWithServer() {
  const sent: RouteEntry[] = [];
  const storage = memoryStorage();
  const collection = browserCollection({
    storage: () => storage,
    send: (entry) => {
      sent.push(entry);
      return Promise.resolve('applied');
    },
  });
  return { collection, sent };
}

const offline: EditTransport = () => Promise.resolve({ kind: 'unreachable' });
let counter = 0;
const making = {
  newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
  now: () => 1_900_000_000 + counter,
};

async function savedRouteScreen(locale: Locale) {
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
