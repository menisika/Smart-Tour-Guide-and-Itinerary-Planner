// @vitest-environment jsdom
import type { RouteEntry, RouteVersion } from '@promenade/contracts';
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import type { MapViewProps } from '../../map';
import { browserCollection, type KeptStorage } from '../collection/browser-collection';
import type { RouteCollection } from '../collection/collection-type';
import { neutralMember, RequestScreen } from './RequestScreen';
import {
  inTown,
  town,
  planningDouble,
  positionDouble,
  START_AT,
  threeOptions,
  ok,
  response,
  otherRoute,
} from './testing/answers';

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

const NOW = START_AT - 20 * 60;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A key by the start of its name: a key with a note under it says the note in its name too. */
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

/** The real collection of the browser over a storage in memory, with a server that takes everything. */
function collectionWithServer() {
  const sent: RouteEntry[] = [];
  const collection = browserCollection({
    storage: () => storage,
    send: (entry) => {
      sent.push(entry);
      return Promise.resolve('applied');
    },
  });
  const storage = memoryStorage();
  return { collection, sent };
}

let counter = 0;
const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

/** Opens the first option of a request with a point picked on the map. */
async function openedOption(
  locale: Locale,
  collection: RouteCollection | null,
  api = planningDouble(),
) {
  render(
    <LocaleProvider locale={locale}>
      <RequestScreen
        api={api}
        position={positionDouble({ kind: 'denied' })}
        member={neutralMember}
        now={() => NOW}
        collection={collection}
        newId={newId}
      />
    </LocaleProvider>,
  );
  const say = (key: MessageKey) => translate(locale, key);
  await waitFor(() => {
    expect(button(say('request.build')).getAttribute('aria-disabled')).not.toBe('true');
  });
  await press(say('request.build'));
  await screen.findByRole('heading', { name: say('request.pick.start') });
  const onPick = map.props?.onPick;
  if (onPick === undefined) throw new Error('the map takes no pick now');
  act(() => {
    onPick(inTown);
  });
  await screen.findByRole('radiogroup', { name: say('options.name') });
  return { say, api };
}

describe.each(supportedLocales)('saving the option that is open, in "%s"', (locale) => {
  it('keeps the option in the collection, so that it opens with no network, and tells the server', async () => {
    const { collection, sent } = collectionWithServer();
    const { say } = await openedOption(locale, collection);
    await press(say('options.open'));

    expect(screen.queryByRole('button', { name: say('options.saved') })).toBeNull();
    await press(say('options.save'));

    const saved = await screen.findByRole('button', { name: say('options.saved') });
    expect(saved.getAttribute('aria-disabled')).toBe('true');

    const { routes } = await collection.collection();
    expect(routes).toHaveLength(1);
    const version = await collection.open(routes[0]?.routeId ?? '');
    // The fixtures' answers all carry one stored request.
    const answer = threeOptions();
    if (answer.kind !== 'ok') throw new Error('the double answers options');
    expect(version).toMatchObject({
      parentVersionId: null,
      requestId: answer.data.requestId,
      request: { cityId: town.cityId, optionNumber: 0 },
      route: { optionNumber: 0 },
    });
    await waitFor(() => {
      expect(sent.map((entry) => entry.type)).toEqual(['route.version-created']);
    });
    expect(sent[0]?.payload).toMatchObject({ optionNumber: 0, requestId: answer.data.requestId });
  });

  it('saves the option once however often the key is pressed', async () => {
    const save = vi.fn<RouteCollection['save']>(() => Promise.resolve());
    const { say } = await openedOption(locale, stub(save));
    await press(say('options.open'));
    const key = button(say('options.save'));
    await settle();
    fireEvent.click(key);
    fireEvent.click(key);
    await screen.findByRole('button', { name: say('options.saved') });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('says so on the key when the option could not be kept, and lets the person try again', async () => {
    let fail = true;
    const save = vi.fn<RouteCollection['save']>(() =>
      fail ? Promise.reject(new Error('storage is full')) : Promise.resolve(),
    );
    const { say } = await openedOption(locale, stub(save));
    await press(say('options.open'));
    await press(say('options.save'));

    await waitFor(() => {
      expect(button(say('options.save')).textContent).toContain(say('options.save.failed'));
    });
    expect(button(say('options.save')).getAttribute('aria-disabled')).not.toBe('true');
    fail = false;
    await press(say('options.save'));
    await screen.findByRole('button', { name: say('options.saved') });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('offers no saving where nothing can be kept', async () => {
    const { say } = await openedOption(locale, null);
    await press(say('options.open'));
    expect(screen.queryByRole('button', { name: say('options.save') })).toBeNull();
  });

  it('saves "another option" in the answer it came in, and each option on its own', async () => {
    const saved: RouteVersion[] = [];
    const base = planningDouble();
    const api = {
      ...base,
      routes: vi.fn((request: Parameters<typeof base.routes>[0]) =>
        request.optionNumber === 0
          ? base.routes(request)
          : Promise.resolve(
              ok({
                ...response({ outcome: 'options', routes: [otherRoute(3, 'relaxed')] }),
                requestId: '9b2f6d6e-1111-4b7e-9a57-3f2f6f1f0a99',
              }),
            ),
      ),
    };
    const { say } = await openedOption(
      locale,
      stub((version) => {
        saved.push(version);
        return Promise.resolve();
      }),
      api,
    );
    await press(say('options.another'));
    await waitFor(() => {
      expect(api.routes).toHaveBeenCalledTimes(2);
    });
    await press(say('options.open'));
    await press(say('options.save'));
    await screen.findByRole('button', { name: say('options.saved') });

    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      requestId: '9b2f6d6e-1111-4b7e-9a57-3f2f6f1f0a99',
      route: { optionNumber: 3 },
    });
  });
});

function stub(save: RouteCollection['save']): RouteCollection {
  return {
    save,
    copy: () => Promise.resolve(),
    collection: () => Promise.resolve({ routes: [] }),
    open: () => Promise.resolve(null),
    versions: () => Promise.resolve([]),
    rename: () => Promise.resolve('unknown'),
    remove: () => Promise.resolve('unknown'),
    takeLines: () => Promise.resolve([]),
  };
}
