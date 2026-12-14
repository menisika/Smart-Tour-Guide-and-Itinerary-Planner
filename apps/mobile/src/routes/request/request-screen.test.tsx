// @vitest-environment jsdom
import {
  dealbreakers,
  infeasibleReasons,
  stopWarnings,
  type CityListing,
  type LocalizedName,
  type Relaxation,
  type RequestMember,
  type RouteRequest,
  type RouteResponse,
} from '@promenade/contracts';
import {
  formatTime,
  messageKeys,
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
import { BackHandler, Platform } from 'react-native';

import type { ApiAnswer } from '../../api/endpoint';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import type { MapPosition, MapViewProps } from '../../map';
import { RoutesScreen } from '../../screens/RoutesScreen';
import { coarsenToCell } from './cell';
import type { PositionAnswer } from './position';
import { neutralMember, RequestScreen } from './RequestScreen';
import { durationText, timeSpanText } from './say';
import {
  cityList,
  classicRoute,
  GARDEN_PHOTO,
  inTown,
  ok,
  otherRoute,
  outOfTown,
  planningDouble,
  positionDouble,
  refused,
  response,
  START_AT,
  threeOptions,
  town,
  TOWN_TIME_ZONE,
  townMap,
  unreachable,
  unreadyTown,
  type PlanningDouble,
} from './testing/answers';

/** The name the data gives in a language; the fixtures name everything in each of the interface's. */
function nameIn(names: readonly LocalizedName[], locale: Locale): string {
  const found = names.find((one) => one.locale === locale);
  if (found === undefined) throw new Error(`the fixture names nothing in ${locale}`);
  return found.name;
}

// The map component is another lane's: here it is a double that remembers
// what the screen gave it and lets a test tap it.
const map = vi.hoisted(() => ({ props: null as MapViewProps | null }));
vi.mock('../../map', () => ({
  creditReach: () => 0,
  MapView: (props: MapViewProps) => {
    map.props = props;
    return <div data-testid="map" aria-label={props.accessibilityLabel} />;
  },
}));

// Beside the suites that gate the planner a second is not always enough for a screen to answer.
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
  map.props = null;
  vi.unstubAllGlobals();
});

const DENIED: PositionAnswer = { kind: 'denied' };
/** The clock of the device: 08:40 in the town, twenty minutes before the answers start. */
const NOW = START_AT - 20 * 60;

function open(
  locale: Locale,
  {
    api = planningDouble(),
    position = positionDouble(DENIED),
    member = neutralMember,
  }: {
    api?: PlanningDouble;
    position?: ReturnType<typeof positionDouble>;
    member?: RequestMember;
  } = {},
) {
  render(
    <LocaleProvider locale={locale}>
      <RequestScreen api={api} position={position} member={member} now={() => NOW} />
    </LocaleProvider>,
  );
  const say = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  return { api, position, say, clock: clockOf(locale) };
}

/** A number of minutes after the start of the answers, as the clock of the town shows it in a language. */
const clockOf = (locale: Locale) => (minutesAfterStart: number) =>
  formatTime(locale, (START_AT + minutesAfterStart * 60) * 1000, TOWN_TIME_ZONE);

/**
 * Text as a query finds it: a query reads every space of the page as a plain
 * one, the no-break space that keeps a number with its unit too.
 */
const spaced = (text: string) => text.replace(/\s+/g, ' ');
const button = (name: string) => screen.getByRole('button', { name });
/**
 * What a query of text finds is what is shown: a stepper keeps its widest
 * values beside its value, hidden, to take their width.
 */
const shown = { ignore: 'script, style, [aria-hidden="true"] *' } as const;
/** The row of the form that opens the choice of a field, by the name of the field. */
const row = (field: string) =>
  screen.getByRole('button', { name: new RegExp(`^${escaped(field)}`) });
/**
 * Lets the effects of the last render run. A control of `react-native-web`
 * learns what a press does in an effect, so a press that comes between a
 * render and its effects — which only a test is quick enough for — is not heard.
 */
const settle = () => act(() => Promise.resolve());
async function click(element: HTMLElement) {
  await settle();
  fireEvent.click(element);
}
const press = (name: string) => click(button(name));
/** Waits until the list of cities has arrived: the request can be built. */
async function ready(say: (key: MessageKey) => string) {
  await waitFor(() => {
    expect(button(say('request.build')).getAttribute('aria-disabled')).not.toBe('true');
  });
}
/** Taps the map at a point, as a person picking a start does. */
function tapMap(point: MapPosition) {
  const onPick = map.props?.onPick;
  if (onPick === undefined) throw new Error('the map takes no pick now');
  act(() => {
    onPick(point);
  });
}
/** Asks for a Route with no position: the start is picked on the map, and the request goes off. */
async function askFromPickedStart(say: (key: MessageKey) => string, point: MapPosition = inTown) {
  await ready(say);
  await press(say('request.build'));
  await screen.findByRole('heading', { name: say('request.pick.start') });
  tapMap(point);
}
const infeasible = (
  reason: (typeof infeasibleReasons)[number],
  relaxations: Relaxation[] = [],
): ApiAnswer<RouteResponse> => ok(response({ outcome: 'infeasible', reason, relaxations }));

describe.each(supportedLocales)('requesting a Route and choosing an option, in "%s"', (locale) => {
  it('goes from the form, with a point picked on the map, to the options drawn on the map', async () => {
    const { api, say, clock } = open(locale);
    await ready(say);

    // "Near me" without the permission: the person is asked to pick a point.
    await press(say('request.build'));
    await screen.findByRole('heading', { name: say('request.pick.start') });
    expect(screen.getByRole('status').textContent).toContain(say('request.noPermission'));
    expect(screen.getByRole('status').textContent).toContain(say('request.noPermission.note'));
    expect(api.sent).toHaveLength(0);

    // The point Build waited for: once it is picked, the request goes off, with no second press.
    tapMap(inTown);
    expect(map.props?.start).toEqual(inTown);
    const choice = await screen.findByRole('radiogroup', { name: say('options.name') });

    // The request: the picked point as picked, in the city it is in, for the first options.
    expect(api.sent).toHaveLength(1);
    expect(api.sent[0]).toMatchObject({
      cityId: town.cityId,
      travelMode: 'foot',
      start: { kind: 'point', longitude: inTown[0], latitude: inTown[1] },
      finish: { kind: 'point', longitude: inTown[0], latitude: inTown[1] },
      when: { kind: 'now' },
      durationSeconds: 3 * 3600,
      optionNumber: 0,
    });

    // The options: each with its character, its two times by the clock of the city, and its measures.
    const variants = within(choice).getAllByRole('radio');
    expect(variants).toHaveLength(3);
    expect(variants[0]?.textContent).toContain(say('planning.character.classic'));
    // The town is three hours east of Greenwich: its clock shows nine, whatever the device's does.
    expect(clock(0)).toMatch(/^0?9:00/);
    expect(variants[0]?.textContent).toContain(
      timeSpanText(locale, START_AT, START_AT + 150 * 60, TOWN_TIME_ZONE),
    );
    expect(timeSpanText('ru', START_AT, START_AT + 150 * 60, TOWN_TIME_ZONE)).toMatch(
      /^09:00\s*[–-]\s*11:30$/,
    );
    expect(variants[0]?.textContent).toContain(say('options.places', { count: 4 }));
    expect(variants[0]?.textContent).toContain(
      say('options.reserve', { duration: say('request.duration.minutes', { minutes: 30 }) }),
    );
    expect(variants[1]?.textContent).toContain(say('planning.character.unusual'));
    expect(variants[2]?.textContent).toContain(say('planning.character.relaxed'));
    expect(variants.map((variant) => variant.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(screen.getByText(say('options.kicker', { count: 3, time: clock(-8) }))).toBeTruthy();

    // The map: every option as its stops in order with the walking line of every leg (RTE-19).
    const drawn = map.props?.routes ?? [];
    expect(drawn.map((route) => [route.id, route.emphasis])).toEqual([
      ['option-1', 'other'],
      ['option-2', 'other'],
      ['option-0', 'chosen'],
    ]);
    const chosen = drawn.find((route) => route.emphasis === 'chosen');
    expect(chosen?.legLines).toEqual(classicRoute(0).legLines);
    expect(chosen?.stops.map((stop) => stop.order)).toEqual([1, 2, 3, 4]);
    expect(map.props?.source).toEqual({
      archiveUrl: townMap.archiveUrl,
      attribution: townMap.attribution,
    });
    expect(map.props?.language).toBe(locale);

    // Looking at another option draws that one in full.
    const [, , third] = variants;
    if (third === undefined) throw new Error('no third option');
    await click(third);
    expect(map.props?.routes?.find((route) => route.emphasis === 'chosen')?.id).toBe('option-2');
  });

  it('opens an option: the reason of every stop, and its warnings (RTE-9, RTE-13)', async () => {
    const { say, clock } = open(locale);
    await askFromPickedStart(say);
    await screen.findByRole('radiogroup', { name: say('options.name') });

    await press(say('options.open'));

    const rows = within(screen.getByRole('list', { name: say('options.stops') })).getAllByRole(
      'listitem',
    );
    // The start, the four stops and the finish, and between each two the walk
    // of a leg, said by a screen reader as it is drawn (RTE-9).
    expect(rows).toHaveLength(11);
    const stops = rows.filter((_, index) => index % 2 === 0);
    const onFoot = say('options.leg', { leg: '·' }).split('·')[0] ?? '';
    for (const leg of rows.filter((_, index) => index % 2 === 1)) {
      expect(leg.getAttribute('aria-label')?.startsWith(onFoot)).toBe(true);
    }
    const [start, garden, museum, pause, theatre] = stops.map((stop) => stop.textContent);
    expect(start).toContain(say('map.terminus.start'));
    expect(garden).toContain(locale === 'ru' ? 'Botanichesky sad' : 'Botanical Garden');
    expect(garden).toContain(say('planning.why.theme', { theme: say('theme.nature') }));
    expect(garden).toContain(clock(10));
    expect(museum).toContain(say('planning.why.off-the-beaten-path'));
    expect(museum).toContain(say('options.warning.unknown-hours'));
    expect(pause).toContain(say('options.break.title', { duration: '·' }).split('·')[0] ?? '');
    expect(theatre).toContain(say('planning.why.pinned'));
    expect(theatre).toContain(say('options.warning.temporarily-closed'));
    // A stop with no warning says none.
    expect(garden).not.toContain(say('options.warning.unknown-hours'));
    expect(screen.getByRole('heading', { name: say('planning.character.classic') })).toBeTruthy();

    // Back leads to the options, and from them to the form.
    await press(say('options.back'));
    expect(screen.getByRole('radiogroup', { name: say('options.name') })).toBeTruthy();
    await press(say('options.back'));
    expect(button(say('request.build'))).toBeTruthy();
    expect(map.props?.routes).toEqual([]);
  });

  it('shows the photograph of a stop on the options and in the option opened, the sign of its kind where it has none, and its credit one tap away (KNW-17)', async () => {
    // The test's browser fetches no image: a photograph stays "loading", and is drawn as such.
    vi.stubGlobal(
      'Image',
      class {
        onload: unknown = null;
        onerror: unknown = null;
        src = '';
      },
    );
    const { say } = open(locale);
    await askFromPickedStart(say);
    const options = await screen.findByRole('radiogroup', { name: say('options.name') });
    // The photographs are drawn once their loading has begun.
    await settle();

    const sources = () =>
      Array.from(document.querySelectorAll('img')).map((image) => image.getAttribute('src'));
    // Each option shows its Places as photographs: the garden's, the others' signs.
    expect(sources().filter((source) => source === GARDEN_PHOTO.url).length).toBeGreaterThan(0);
    expect(
      within(options).queryByText(`${GARDEN_PHOTO.author} · ${GARDEN_PHOTO.licence}`),
    ).toBeNull();

    await press(say('options.open'));
    const stops = screen.getByRole('list', { name: say('options.stops') });
    const garden = within(stops)
      .getAllByRole('listitem')
      .find((row) =>
        row.textContent.includes(locale === 'ru' ? 'Botanichesky sad' : 'Botanical Garden'),
      );
    expect(garden?.querySelector('img')?.getAttribute('src')).toBe(GARDEN_PHOTO.url);
    const museum = within(stops)
      .getAllByRole('listitem')
      .find((row) =>
        row.textContent.includes(locale === 'ru' ? 'Muzey chasov' : 'Museum of Clocks'),
      );
    expect(museum?.querySelector('img')).toBeNull();

    await press(say('routes.photos.credits'));
    const credits = screen.getByRole('list', { name: say('routes.photos.credits') });
    const [credit, ...others] = within(credits).getAllByRole('link');
    expect(others).toEqual([]);
    expect(credit?.textContent).toContain(`${GARDEN_PHOTO.author} · ${GARDEN_PHOTO.licence}`);
  });

  it("steps back on Android's own back as the control at the top does, and leaves the form to the system", async () => {
    type Listener = Parameters<typeof BackHandler.addEventListener>[1];
    // The press itself says nothing the screen reads.
    const pressed = {} as Parameters<Listener>[0];
    const heard: Listener[] = [];
    const listen = vi.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
      heard.push(handler);
      return { remove: () => heard.splice(heard.indexOf(handler), 1) };
    });
    // The screen starts listening in an effect, which may run a moment after
    // the state it listens in is drawn: a press waits for the listener.
    const back = async () => {
      await waitFor(() => {
        expect(heard.length).toBeGreaterThan(0);
      });
      let taken: boolean | null | undefined;
      act(() => {
        taken = heard[heard.length - 1]?.(pressed);
      });
      return taken;
    };
    const web = Platform.OS;
    Platform.OS = 'android';
    try {
      const { say } = open(locale);
      await ready(say);
      // On the form nothing listens: the system answers.
      expect(heard).toHaveLength(0);

      await press(say('request.build'));
      await screen.findByRole('heading', { name: say('request.pick.start') });
      expect(await back()).toBe(true);
      expect(button(say('request.build'))).toBeTruthy();
      expect(heard).toHaveLength(0);

      await askFromPickedStart(say);
      await screen.findByRole('radiogroup', { name: say('options.name') });
      await press(say('options.open'));
      expect(screen.getByRole('list', { name: say('options.stops') })).toBeTruthy();

      expect(await back()).toBe(true);
      expect(screen.getByRole('radiogroup', { name: say('options.name') })).toBeTruthy();
      expect(await back()).toBe(true);
      expect(button(say('request.build'))).toBeTruthy();
      expect(map.props?.routes).toEqual([]);
      expect(heard).toHaveLength(0);
    } finally {
      Platform.OS = web;
      listen.mockRestore();
    }
  });

  it('"another option" asks for the next number and adds it; when there is none, says so quietly', async () => {
    const api = planningDouble((request) =>
      request.optionNumber === 0
        ? threeOptions()
        : request.optionNumber === 3
          ? ok(response({ outcome: 'options', routes: [otherRoute(3, 'classic')] }))
          : ok(response({ outcome: 'no-further-option' })),
    );
    const { say } = open(locale, { api });
    await askFromPickedStart(say);
    await screen.findByRole('radiogroup', { name: say('options.name') });
    const another = () => screen.getByRole('button', { name: new RegExp(say('options.another')) });

    await click(another());
    await waitFor(() => {
      expect(screen.getAllByRole('radio')).toHaveLength(4);
    });
    // The same request, with the number after the last option shown (RTE-8).
    expect(api.sent[1]).toEqual({ ...api.sent[0], optionNumber: 3 });
    expect(screen.getAllByRole('radio')[3]?.getAttribute('aria-checked')).toBe('true');
    expect(map.props?.routes?.find((route) => route.emphasis === 'chosen')?.id).toBe('option-3');

    await click(another());
    const quiet = await screen.findByText(say('planning.no-further-option'));
    expect(quiet.getAttribute('role')).toBe('status');
    expect(api.sent[2]?.optionNumber).toBe(4);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    // It is not asked for again, and its key promises no more calculation.
    expect(another().getAttribute('aria-disabled')).toBe('true');
    expect(another().textContent).not.toContain(say('options.another.note'));
  });

  it('takes a start from the position only as the centre of its cell', async () => {
    const here: MapPosition = [2.006_321, 1.005_432];
    const position = positionDouble({ kind: 'position', position: here }, true);
    const { api, say } = open(locale, { position });
    await ready(say);
    await waitFor(() => {
      expect(map.props?.me).toEqual(here);
    });

    await press(say('request.build'));
    await screen.findByRole('radiogroup', { name: say('options.name') });

    const cell = coarsenToCell(here);
    expect(api.sent[0]?.start).toEqual(cell);
    expect(api.sent[0]?.finish).toEqual(cell);
    expect(api.sent[0]?.cityId).toBe(town.cityId);
    const sent = JSON.stringify(api.sent);
    expect(sent).not.toContain(String(here[0]));
    expect(sent).not.toContain(String(here[1]));
  });

  it('asks nobody for the permission before they do something that needs it', async () => {
    const position = positionDouble(DENIED, false);
    const { say } = open(locale, { position });
    await ready(say);

    expect(position.asked.locate).toBe(0);
    expect(screen.queryByText(say('request.noPermission'))).toBeNull();
  });

  // ── Nothing fits: each reason its own message, each relaxation one tap ────

  it.each(infeasibleReasons)('says why nothing fits: "%s"', async (reason) => {
    const { say } = open(locale, { api: planningDouble(() => infeasible(reason)) });
    await askFromPickedStart(say);

    const title = await screen.findByRole('heading', { name: say(`options.infeasible.${reason}`) });
    expect(title).toBeTruthy();
    expect(screen.getByText(say(`planning.infeasible.${reason}`))).toBeTruthy();
    // The message of no other reason is shown.
    for (const other of infeasibleReasons) {
      if (other === reason) continue;
      expect(screen.queryByText(say(`planning.infeasible.${other}`))).toBeNull();
    }
    await press(say('options.changeRequest'));
    expect(button(say('request.build'))).toBeTruthy();
  });

  it('where nothing fits and more time would, says that one cause, with more time first', async () => {
    const { say } = open(locale, {
      api: planningDouble(() =>
        infeasible('nothing-fits', [
          { relax: 'time-budget', addSeconds: 900 },
          { relax: 'allow-inside' },
        ]),
      ),
    });
    await askFromPickedStart(say);

    await screen.findByRole('heading', { name: say('options.infeasible.budget-below-travel') });
    const threeHours = 3 * 3600;
    expect(
      screen.getByText(
        spaced(
          say('options.infeasible.least', {
            budget: durationText(say, threeHours),
            least: durationText(say, threeHours + 900),
          }),
        ),
      ),
    ).toBeTruthy();
    // The advice of "nothing fits" asks to loosen a condition no action below names: not said.
    expect(screen.queryByText(say('planning.infeasible.nothing-fits'))).toBeNull();
    expect(screen.queryByText(say('options.infeasible.oneChange'))).toBeNull();
    // The ways out: more time first, then the next change.
    const ways = screen.getAllByRole('button').map((way) => way.textContent);
    const more = ways.findIndex((text) =>
      text.startsWith(say('planning.relax.time-budget', { minutes: 15 })),
    );
    const inside = ways.findIndex((text) => text.startsWith(say('planning.relax.allow-inside')));
    expect(more).toBeGreaterThanOrEqual(0);
    expect(inside).toBeGreaterThan(more);
  });

  it('where nothing fits and a condition is the cause, says one change below makes a route', async () => {
    const { say } = open(locale, {
      api: planningDouble(() => infeasible('nothing-fits', [{ relax: 'allow-inside' }])),
    });
    await askFromPickedStart(say);

    await screen.findByRole('heading', { name: say('options.infeasible.nothing-fits') });
    expect(screen.getByText(say('options.infeasible.oneChange'))).toBeTruthy();
    expect(screen.queryByText(say('planning.infeasible.nothing-fits'))).toBeNull();
  });

  const taps: readonly {
    readonly relaxation: Relaxation;
    readonly label: (
      say: ReturnType<typeof open>['say'],
      clock: ReturnType<typeof clockOf>,
    ) => string;
    readonly changes: Partial<RouteRequest>;
  }[] = [
    {
      // Twenty minutes asked for, offered and sent as the half hour of the form's step.
      relaxation: { relax: 'time-budget', addSeconds: 1200 },
      label: (say) => say('planning.relax.time-budget', { minutes: 30 }),
      changes: { durationSeconds: 3 * 3600 + 1800 },
    },
    {
      relaxation: { relax: 'start-time', shiftSeconds: 3600 },
      label: (say, clock) => say('planning.relax.start-later', { time: clock(60) }),
      changes: { when: { kind: 'at', startAt: START_AT + 3600 } },
    },
    {
      relaxation: { relax: 'start-time', shiftSeconds: -1800 },
      label: (say, clock) => say('planning.relax.start-earlier', { time: clock(-30) }),
      changes: { when: { kind: 'at', startAt: START_AT - 1800 } },
    },
    {
      relaxation: { relax: 'allow-inside' },
      label: (say) => say('planning.relax.allow-inside'),
      changes: { goInside: true },
    },
    {
      relaxation: { relax: 'include-unknown-hours' },
      label: (say) => say('planning.relax.include-unknown-hours'),
      changes: { excludeUnknownHours: false },
    },
    {
      relaxation: { relax: 'break' },
      label: (say) => say('planning.relax.break'),
      changes: { break: 'auto' },
    },
  ];

  it.each(taps)(
    'relaxes by one tap and sends the request again: $relaxation',
    async ({ relaxation, label, changes }) => {
      const api = planningDouble((_request, sent) =>
        sent.length === 1 ? infeasible('nothing-fits', [relaxation]) : threeOptions(),
      );
      const { say, clock } = open(locale, { api });
      await ready(say);
      // A request strict enough for every relaxation to change something.
      await click(
        screen.getByRole('switch', { name: new RegExp(say('request.excludeUnknownHours')) }),
      );
      await askFromPickedStart(say);
      // More time is the cause where it is the change offered; else the change below is.
      await screen.findByRole('heading', {
        name: say(
          relaxation.relax === 'time-budget'
            ? 'options.infeasible.budget-below-travel'
            : 'options.infeasible.nothing-fits',
        ),
      });
      expect(screen.queryByText(say('planning.infeasible.nothing-fits'))).toBeNull();

      await click(
        screen.getByRole('button', { name: new RegExp(`^${escaped(label(say, clock))}`) }),
      );

      await screen.findByRole('radiogroup', { name: say('options.name') });
      expect(api.sent).toHaveLength(2);
      expect(api.sent[1]).toEqual({ ...api.sent[0], ...changes });
    },
  );

  it.each(dealbreakers)(
    'lifts the Dealbreaker "%s" for this request only, by one tap',
    async (dealbreaker) => {
      const api = planningDouble((_request, sent) =>
        sent.length === 1
          ? infeasible('nothing-fits', [{ relax: 'dealbreaker', dealbreaker }])
          : threeOptions(),
      );
      const member: RequestMember = {
        memberId: 'me',
        interests: [],
        dealbreakers: [...dealbreakers],
        pace: 'normal',
      };
      render(
        <LocaleProvider locale={locale}>
          <RequestScreen api={api} position={positionDouble(DENIED)} member={member} />
        </LocaleProvider>,
      );
      const say = (key: MessageKey) => translate(locale, key);
      await askFromPickedStart(say);
      await screen.findByRole('heading', { name: say('options.infeasible.nothing-fits') });

      await press(say(`planning.relax.dealbreaker.${dealbreaker}`));

      await screen.findByRole('radiogroup', { name: say('options.name') });
      expect(api.sent[0]?.members[0]?.dealbreakers).toEqual([...dealbreakers]);
      expect(api.sent[1]?.members[0]?.dealbreakers).toEqual(
        dealbreakers.filter((item) => item !== dealbreaker),
      );
      // The Profile is not changed: the member the screen was given is as it was.
      expect(member.dealbreakers).toEqual([...dealbreakers]);
    },
  );

  it('names a pinned Place to release by its name', async () => {
    const answer = response({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [{ relax: 'pinned-place', placeId: 'somewhere' }],
    });
    const { say } = open(locale, { api: planningDouble(() => ok(answer)) });
    await askFromPickedStart(say);

    expect(
      await screen.findByRole('button', {
        name: translate(locale, 'planning.relax.pinned-place', { place: 'somewhere' }),
      }),
    ).toBeTruthy();
  });

  it('where the way itself is the trouble, offers another start on the map', async () => {
    const { api, say } = open(locale, { api: planningDouble(() => infeasible('no-path')) });
    await askFromPickedStart(say);
    await screen.findByRole('heading', { name: say('options.infeasible.no-path') });

    await click(
      screen.getByRole('button', { name: new RegExp(say('options.relax.startElsewhere')) }),
    );

    await screen.findByRole('heading', { name: say('request.pick.start') });
    const elsewhere: MapPosition = [2.003, 1.003];
    tapMap(elsewhere);
    await waitFor(() => {
      expect(api.sent).toHaveLength(2);
    });
    expect(api.sent[1]?.start).toEqual({ kind: 'point', longitude: 2.003, latitude: 1.003 });
  });

  // ── The other edge cases of specification §4.5 ────────────────────────────

  it('outside any city with data: says so, and leads to the list of cities', async () => {
    const { api, say } = open(locale, {
      api: planningDouble(() => refused('planning.outside-any-city')),
    });
    await askFromPickedStart(say, outOfTown);

    expect(await screen.findByRole('heading', { name: say('options.nowhere') })).toBeTruthy();
    expect(screen.getByText(say('options.nowhere.note'))).toBeTruthy();
    // "Near me" goes to the nearest city with data, and the server judges: it found the start in none.
    expect(api.sent).toHaveLength(1);

    await press(say('options.chooseCity'));
    const cities = within(screen.getByRole('dialog', { name: say('request.where') }));
    const townName = nameIn(town.names, locale);
    expect(cities.getAllByRole('radio').map((item) => item.textContent)).toEqual([
      say('request.where.nearMe'),
      townName,
      `${nameIn(town.areas[0]?.names ?? [], locale)}${townName}`,
      `${nameIn(town.areas[1]?.names ?? [], locale)}${townName}`,
    ]);
  });

  it('an end the server cannot place: names the finish outside the town, shows it, and picks it again', async () => {
    const { api, say } = open(locale, {
      api: planningDouble((_request, sent) =>
        sent.length === 1 ? refused('planning.outside-any-city') : threeOptions(),
      ),
    });
    await ready(say);
    const pickEnd = async (end: 'request.start' | 'request.finish', point: MapPosition) => {
      await click(row(say(end)));
      const choice = within(screen.getByRole('dialog', { name: say(end) }));
      await click(choice.getByRole('radio', { name: say('request.end.picked') }));
      tapMap(point);
    };
    const beyond: MapPosition = [2.02, 1.005];
    await pickEnd('request.start', inTown);
    await pickEnd('request.finish', beyond);
    await press(say('request.build'));

    // The server refuses either end with one code; the boundary of the town tells which it is.
    const city = nameIn(town.names, locale);
    await screen.findByRole('heading', { name: say('options.outside.finish', { city }) });
    // The map holds the town and the finish beyond it.
    const [west, south, east, north] = map.props?.bounds ?? [];
    expect(west).toBeLessThanOrEqual(2);
    expect(south).toBeLessThanOrEqual(1);
    expect(east).toBeGreaterThan(beyond[0]);
    expect(north).toBeGreaterThanOrEqual(1.011);
    expect(map.props?.finish).toEqual(beyond);

    // Picking the finish again sends the request with it.
    await press(say('options.pickFinishAgain'));
    await screen.findByRole('heading', { name: say('request.pick.finish') });
    tapMap([2.009, 1.008]);
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent[1]?.finish).toEqual({ kind: 'point', longitude: 2.009, latitude: 1.008 });
    expect(api.sent[1]?.start).toEqual(api.sent[0]?.start);
  });

  it('an end the server cannot place inside the town: says the device cannot tell which, and leads to the request', async () => {
    const { say } = open(locale, {
      api: planningDouble(() => refused('planning.outside-any-city')),
    });
    await askFromPickedStart(say);

    const city = nameIn(town.names, locale);
    await screen.findByRole('heading', { name: say('options.outside.unknown', { city }) });
    await press(say('options.changeRequest'));
    expect(button(say('request.build'))).toBeTruthy();
  });

  it('"near me" when the device cannot tell where it is: asks to pick a point', async () => {
    const { say } = open(locale, { position: positionDouble({ kind: 'unavailable' }) });
    await ready(say);

    await press(say('request.build'));

    await screen.findByRole('heading', { name: say('request.pick.start') });
    expect(screen.getByRole('status').textContent).toContain(say('request.noPosition'));
  });

  it('over the limit: says when to try again', async () => {
    const { api, say } = open(locale, {
      api: planningDouble((_request, sent) =>
        sent.length === 1 ? refused('request.too-many', 240) : threeOptions(),
      ),
    });
    await askFromPickedStart(say);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(say('options.failed'));
    expect(alert.textContent).toContain(say('error.request.too-many'));
    expect(alert.textContent).toContain(say('options.retryIn.minutes', { minutes: 4 }));

    // Trying again sends the very same request.
    await press(say('options.retry'));
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent[1]).toEqual(api.sent[0]);
  });

  it('says when to try again in seconds when it is less than a minute', async () => {
    const { say } = open(locale, {
      api: planningDouble(() => refused('request.too-many', 42)),
    });
    await askFromPickedStart(say);

    expect((await screen.findByRole('alert')).textContent).toContain(
      say('options.retryIn.seconds', { seconds: 42 }),
    );
  });

  it('gives a refusal its own message, and an unknown one the general message', async () => {
    const { say } = open(locale, {
      api: planningDouble(() => refused('planning.city-not-published')),
    });
    await askFromPickedStart(say);
    expect((await screen.findByRole('alert')).textContent).toContain(
      say('error.planning.city-not-published'),
    );
    cleanup();

    const second = open(locale, { api: planningDouble(() => refused('something.new')) });
    await askFromPickedStart(second.say);
    expect((await screen.findByRole('alert')).textContent).toContain(say('error.unknown'));
  });

  it('without a network: says so where the Routes would be, and tries again on a tap', async () => {
    const { api, say } = open(locale, {
      api: planningDouble((_request, sent) => (sent.length === 1 ? unreachable : threeOptions())),
    });
    await askFromPickedStart(say);

    expect(await screen.findByRole('heading', { name: say('options.offline') })).toBeTruthy();
    expect(screen.getByText(say('options.offline.note'))).toBeTruthy();

    await press(say('options.retry'));
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent).toHaveLength(2);
  });

  it('while the cities cannot be read, a new Route "needs a network", and the list is asked for again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let reachable = false;
      const api = planningDouble(undefined, () => (reachable ? ok(cityList) : unreachable));
      const { say } = open(locale, { api });

      const action = await screen.findByRole('button', { name: say('request.needsNetwork') });
      expect(action.getAttribute('aria-disabled')).toBe('true');
      expect(screen.getByRole('status').textContent).toContain(say('request.offline.note'));

      reachable = true;
      await act(() => vi.advanceTimersByTimeAsync(2_500));
      await ready(say);
      expect(api.asked.cities).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  // ── The fields of the request (RTE-1) ─────────────────────────────────────

  it('states where: a city or one of its areas starts at a point picked in it', async () => {
    const { api, say } = open(locale);
    await ready(say);

    await click(row(say('request.where')));
    const cities = within(screen.getByRole('dialog', { name: say('request.where') }));
    // A city whose data is not published cannot be asked for.
    expect(cities.queryByText(nameIn(unreadyTown.names, locale))).toBeNull();
    const quarter = nameIn(town.areas[1]?.names ?? [], locale);
    await click(cities.getByRole('radio', { name: new RegExp(`^${quarter}`) }));

    // The map shows the area, and the start is to be picked.
    expect(map.props?.bounds).toEqual([2.002, 1.002, 2.008, 1.006]);
    expect(screen.getByText(quarter)).toBeTruthy();
    expect(screen.getByText(say('request.end.picked'))).toBeTruthy();

    await press(say('request.build'));
    await screen.findByRole('heading', { name: say('request.pick.start') });
    tapMap([2.004, 1.004]);
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent[0]).toMatchObject({
      cityId: town.cityId,
      start: { kind: 'point', longitude: 2.004, latitude: 1.004 },
    });
  });

  it('says where by the names of the city and of its areas, in the language of the interface', async () => {
    const { say } = open(locale);
    await ready(say);
    const townName = nameIn(town.names, locale);
    const gardens = nameIn(town.areas[0]?.names ?? [], locale);

    await click(row(say('request.where')));
    const cities = within(screen.getByRole('dialog', { name: say('request.where') }));
    // Each name is read out in the language it is written in.
    const city = cities.getByRole('radio', { name: townName });
    expect(city.querySelector('[lang]')?.getAttribute('lang')).toBe(locale);
    await click(cities.getByRole('radio', { name: new RegExp(`^${gardens}`) }));

    // The row of the form names the area chosen, in the same language.
    expect(row(say('request.where')).textContent).toContain(gardens);
    expect(screen.queryByText(town.areas[0]?.areaId ?? '')).toBeNull();
  });

  it('says where by the first name the data has, and by its identifier where it has none', async () => {
    const [gardens, quarter] = town.areas;
    if (gardens === undefined || quarter === undefined) throw new Error('the town has two areas');
    // A town named in one language other than the interface's, with an area named in none.
    const partly: CityListing = {
      ...town,
      names: [{ locale: 'de', name: 'Kleinstadt' }],
      areas: [{ ...gardens, names: [] }, quarter],
    };
    const { say } = open(locale, {
      api: planningDouble(undefined, () => ok({ cities: [partly] })),
    });
    await ready(say);

    await click(row(say('request.where')));
    const cities = within(screen.getByRole('dialog', { name: say('request.where') }));
    expect(cities.getAllByRole('radio').map((item) => item.textContent)).toEqual([
      say('request.where.nearMe'),
      'Kleinstadt',
      `${gardens.areaId}Kleinstadt`,
      `${nameIn(quarter.names, locale)}Kleinstadt`,
    ]);
    const city = cities.getByRole('radio', { name: 'Kleinstadt' });
    expect(city.querySelector('[lang]')?.getAttribute('lang')).toBe('de');
  });

  it('says the position was refused only where it was asked for, not where the person chose to pick', async () => {
    const { say } = open(locale);
    await ready(say);
    // "Near me" with the position refused: the start is picked, and the notice says why.
    await press(say('request.build'));
    await screen.findByRole('heading', { name: say('request.pick.start') });
    expect(screen.getByText(say('request.noPermission'))).toBeTruthy();
    await press(say('request.pick.cancel'));

    // The person chooses to pick the start: the refusal is not said again.
    await click(row(say('request.start')));
    const starts = within(screen.getByRole('dialog', { name: say('request.start') }));
    await click(starts.getByRole('radio', { name: say('request.end.picked') }));
    await screen.findByRole('heading', { name: say('request.pick.start') });
    expect(screen.queryByText(say('request.noPermission'))).toBeNull();

    // On the web Escape leaves picking, as it closes a sheet.
    await settle();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: say('request.pick.start') })).toBeNull();
    });
    expect(button(say('request.build'))).toBeTruthy();
  });

  it('states a start and another finish, each picked on the map', async () => {
    const { api, say } = open(locale);
    await ready(say);
    /** Presses the row of an end of the Route and gives the choice it opens. */
    const openEnd = async (end: 'request.start' | 'request.finish') => {
      await click(row(say(end)));
      return within(screen.getByRole('dialog', { name: say(end) }));
    };

    // The start: its own row, its own choice of two.
    const starts = await openEnd('request.start');
    expect(starts.getAllByRole('radio').map((item) => item.textContent)).toEqual([
      say('request.end.position'),
      say('request.end.picked'),
    ]);
    await click(starts.getByRole('radio', { name: say('request.end.picked') }));
    await screen.findByRole('heading', { name: say('request.pick.start') });
    tapMap(inTown);
    // A point the person chose to pick is a change of the form: nothing is sent yet.
    expect(api.sent).toHaveLength(0);
    expect(row(say('request.start')).textContent).toBe(
      `${say('request.start')}${say('request.end.picked')}`,
    );

    // The finish: its own row, and the start among its choices.
    const finishes = await openEnd('request.finish');
    expect(finishes.getAllByRole('radio').map((item) => item.textContent)).toEqual([
      say('request.end.same'),
      say('request.end.position'),
      say('request.end.picked'),
    ]);
    await click(finishes.getByRole('radio', { name: say('request.end.picked') }));
    await screen.findByRole('heading', { name: say('request.pick.finish') });
    // While the finish is picked, the old one is not drawn: the start alone is, as the start.
    expect(map.props?.finish).toBeNull();
    expect(map.props?.start).toEqual(inTown);
    tapMap([2.009, 1.008]);
    expect(map.props?.finish).toEqual([2.009, 1.008]);
    expect(row(say('request.finish')).textContent).toBe(
      `${say('request.finish')}${say('request.end.picked')}`,
    );

    await press(say('request.build'));
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent[0]?.start).toEqual({
      kind: 'point',
      longitude: inTown[0],
      latitude: inTown[1],
    });
    expect(api.sent[0]?.finish).toEqual({ kind: 'point', longitude: 2.009, latitude: 1.008 });
  });

  it('states when by the clock of the city, and sends it as whole seconds', async () => {
    const { api, say, clock } = open(locale);
    await ready(say);
    // "Now" is shown by the clock of the town — three hours east of Greenwich —, not of the device.
    expect(
      screen.getByRole('radio', { name: say('request.when.nowAt', { time: clock(-20) }) }),
    ).toBeTruthy();

    await click(screen.getByRole('radio', { name: say('request.when.later') }));
    // The next quarter of an hour, then a day and half an hour later.
    const time = within(screen.getByRole('group', { name: say('request.when.time') }));
    const day = within(screen.getByRole('group', { name: say('request.when.day') }));
    expect(time.getByText(clock(-15), shown)).toBeTruthy();
    // The day is named while it is near: today, then tomorrow, by the calendar of the town.
    expect(day.getByText(say('request.when.today'), shown)).toBeTruthy();
    await press(say('request.when.dayAfter'));
    expect(day.getByText(say('request.when.tomorrow'), shown)).toBeTruthy();
    await press(say('request.when.later15'));
    await press(say('request.when.later15'));
    expect(time.getByText(clock(15), shown)).toBeTruthy();
    // A start is never in the past: at today the key of the day before cannot be pressed.
    for (let step = 0; step < 4; step += 1) await press(say('request.when.dayBefore'));
    expect(button(say('request.when.dayBefore')).getAttribute('aria-disabled')).toBe('true');
    expect(day.getByText(say('request.when.today'), shown).getAttribute('aria-live')).toBe(
      'polite',
    );

    await askFromPickedStart(say);
    await screen.findByRole('radiogroup', { name: say('options.name') });
    const startAt = Date.UTC(2026, 11, 3, 6, 15) / 1000;
    expect(api.sent[0]?.when).toEqual({ kind: 'at', startAt });
    expect(Number.isInteger(startAt)).toBe(true);
  });

  it('sets a row out as the name of its field, then its value: the start and the finish a row each', async () => {
    const { say } = open(locale);
    await ready(say);

    const rows = [
      row(say('request.where')),
      row(say('request.start')),
      row(say('request.finish')),
      // With one Travel Mode offered, its row says it and opens nothing.
      screen.getByText(say('request.travelMode.foot')),
    ];
    expect(rows.map((item) => item.textContent)).toEqual([
      `${say('request.where')}${say('request.where.nearMe')}`,
      `${say('request.start')}${say('request.end.position')}`,
      `${say('request.finish')}${say('request.end.same')}`,
      say('request.travelMode.foot'),
    ]);
    // The rows stand in that order, and the name comes first in each.
    for (const [index, item] of rows.entries()) {
      const next = rows[index + 1];
      if (next !== undefined) {
        expect(item.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    }
  });

  it('names every field of the form in one style', async () => {
    const { say } = open(locale);
    await ready(say);

    // The names of the fields whose control has none of its own, and the names
    // the stepper and the switch give theirs: one class of text for all.
    const names = [
      say('request.when'),
      say('request.unusual'),
      say('request.duration'),
      say('request.inside'),
      say('request.excludeUnknownHours'),
    ].map((name) => screen.getByText(name, { selector: 'div' }));
    const styles = new Set(
      names.map((name) => {
        const { fontSize, fontFamily, lineHeight, color } = name.style;
        return [fontSize, fontFamily, lineHeight, color].join('|');
      }),
    );
    expect(styles.size).toBe(1);
  });

  it('states how long, whether to go inside, unknown hours and which places', async () => {
    const { api, say } = open(locale);
    await ready(say);

    await press(say('request.duration.less'));
    await press(say('request.duration.less'));
    expect(
      screen.getByText(spaced(say('request.duration.hoursMinutes', { hours: 2, minutes: 30 }))),
    ).toBeTruthy();
    await click(screen.getByRole('switch', { name: new RegExp(say('request.inside')) }));
    await click(
      screen.getByRole('switch', { name: new RegExp(say('request.excludeUnknownHours')) }),
    );
    await click(screen.getByRole('radio', { name: say('request.unusual.unusual') }));

    await askFromPickedStart(say);
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent[0]).toMatchObject({
      durationSeconds: 9000,
      goInside: true,
      excludeUnknownHours: true,
      unusualPercent: 100,
    });
  });

  it('holds "go inside" off where the Profile says "No going inside", says why, and asks for none', async () => {
    const member: RequestMember = { ...neutralMember, dealbreakers: ['no-inside'] };
    const { api, say } = open(locale, { member });
    await ready(say);

    // The planner leaves out every Place that needs going inside: the switch has nothing to allow.
    const inside = screen.getByRole('switch', { name: new RegExp(`^${say('request.inside')}`) });
    expect(inside.getAttribute('aria-checked')).toBe('false');
    expect(inside.getAttribute('aria-disabled')).toBe('true');
    expect(inside.textContent).toBe(`${say('request.inside')}${say('request.inside.held')}`);
    await click(inside);
    expect(inside.getAttribute('aria-checked')).toBe('false');

    await askFromPickedStart(say);
    await screen.findByRole('radiogroup', { name: say('options.name') });
    expect(api.sent[0]?.goInside).toBe(false);
    expect(api.sent[0]?.members[0]?.dealbreakers).toEqual(['no-inside']);
  });

  it('lets "go inside" be switched where the Profile allows it, and says what it does', async () => {
    const { say } = open(locale);
    await ready(say);

    const inside = screen.getByRole('switch', { name: new RegExp(`^${say('request.inside')}`) });
    expect(inside.getAttribute('aria-disabled')).not.toBe('true');
    expect(inside.textContent).toBe(`${say('request.inside')}${say('request.inside.note')}`);
    await click(inside);
    expect(inside.getAttribute('aria-checked')).toBe('true');
  });

  it('names each key of a stepper by what it changes, never by "less" or "more" alone', async () => {
    const { say } = open(locale);
    await ready(say);
    await click(screen.getByRole('radio', { name: say('request.when.later') }));

    const keysOf = (field: MessageKey) =>
      within(screen.getByRole('group', { name: say(field) }))
        .getAllByRole('button')
        .map((key) => key.getAttribute('aria-label'));
    const keys = {
      day: keysOf('request.when.day'),
      time: keysOf('request.when.time'),
      duration: keysOf('request.duration'),
    };
    expect(keys).toEqual({
      day: [say('request.when.dayBefore'), say('request.when.dayAfter')],
      time: [say('request.when.earlier'), say('request.when.later15')],
      duration: [say('request.duration.less'), say('request.duration.more')],
    });
    // Six keys, six names: a screen reader never hears two keys of the form alike.
    expect(new Set(Object.values(keys).flat()).size).toBe(6);
  });

  it('gives each end of the Route one name, in its row and in its sheet, before and after a pick', async () => {
    const { say } = open(locale);
    await ready(say);
    /** The value the row of an end shows, and the choice its sheet marks, and all the sheet offers. */
    const look = async (end: 'request.start' | 'request.finish') => {
      const value = row(say(end)).textContent.slice(say(end).length);
      await click(row(say(end)));
      const sheet = within(screen.getByRole('dialog', { name: say(end) }));
      const chosen = sheet.getByRole('radio', { checked: true }).textContent;
      const offered = sheet.getAllByRole('radio').map((item) => item.textContent);
      return { value, chosen, offered, sheet };
    };
    const close = async () => {
      fireEvent.keyDown(document, { key: 'Escape' });
      await settle();
      expect(screen.queryByRole('dialog')).toBeNull();
    };

    const finish = await look('request.finish');
    expect(finish.value).toBe(say('request.end.same'));
    expect(finish.chosen).toBe(finish.value);
    await close();

    const start = await look('request.start');
    expect(start.value).toBe(say('request.end.position'));
    expect(start.chosen).toBe(start.value);
    await click(start.sheet.getByRole('radio', { name: say('request.end.picked') }));
    tapMap(inTown);

    // Picked, the start keeps the name the sheet gave the choice, and the sheet keeps its words.
    const picked = await look('request.start');
    expect(picked.value).toBe(say('request.end.picked'));
    expect(picked.chosen).toBe(picked.value);
    expect(picked.offered).toEqual(start.offered);
    await close();

    // A city with no start yet: the start is the point on the map still to be picked, in one name.
    await click(row(say('request.start')));
    await click(
      within(screen.getByRole('dialog', { name: say('request.start') })).getByRole('radio', {
        name: say('request.end.position'),
      }),
    );
    await click(row(say('request.where')));
    const cities = within(screen.getByRole('dialog', { name: say('request.where') }));
    await click(cities.getByRole('radio', { name: nameIn(town.names, locale) }));
    const unset = await look('request.start');
    expect(unset.value).toBe(say('request.end.picked'));
    expect(unset.chosen).toBe(unset.value);
    expect(unset.offered).toEqual(start.offered);
  });

  it('signs where the Outing is as the sheets of the ends sign the same things', async () => {
    const { say } = open(locale);
    await ready(say);
    /** The drawing of the sign of a choice, by its name, in the sheet a row opens. */
    const signs = async (field: 'request.where' | 'request.start') => {
      await click(row(say(field)));
      const sheet = screen.getByRole('dialog', { name: say(field) });
      const drawn = new Map(
        within(sheet)
          .getAllByRole('radio')
          .map((item) => [item.textContent, item.querySelector('svg')?.innerHTML ?? null]),
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      await settle();
      return drawn;
    };
    const where = await signs('request.where');
    const start = await signs('request.start');

    const position = start.get(say('request.end.position'));
    const onTheMap = start.get(say('request.end.picked'));
    expect(position).toBeTruthy();
    expect(onTheMap).not.toBe(position);
    // "Near me" is the position; every city and area is a place on the map.
    expect(where.get(say('request.where.nearMe'))).toBe(position);
    const townName = nameIn(town.names, locale);
    const places = [...where].filter(([name]) => name.includes(townName));
    expect(places).toHaveLength(3);
    for (const [, sign] of places) expect(sign).toBe(onTheMap);
  });

  it('closes a sheet by the cross in its head, named for a screen reader, and gives the focus back', async () => {
    const { say } = open(locale);
    await ready(say);
    const opener = row(say('request.where'));
    opener.focus();
    await click(opener);
    const sheet = screen.getByRole('dialog', { name: say('request.where') });

    // The grabber and the cross both close it; the cross is the one in the head, beside the title.
    const head = within(sheet).getByRole('heading', { name: say('request.where') });
    const keys = within(sheet).getAllByRole('button', { name: say('request.close') });
    expect(keys).toHaveLength(2);
    const cross = keys.find((key) => key.querySelector('svg') !== null);
    if (cross === undefined) throw new Error('the head has no cross');
    expect(head.parentElement?.parentElement?.contains(cross)).toBe(true);

    await click(cross);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('states the Travel Mode, on foot, as the one there is: a row to read, not to press', async () => {
    const { say } = open(locale);
    await ready(say);

    expect(screen.getByText(say('request.travelMode'))).toBeTruthy();
    expect(screen.getByText(say('request.travelMode.foot'))).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: new RegExp(`^${say('request.travelMode')}`) }),
    ).toBeNull();
  });

  it('is the first section: one main region with the one first-level heading', async () => {
    render(
      <LocaleProvider locale={locale}>
        <RoutesScreen api={planningDouble()} position={positionDouble(DENIED)} />
      </LocaleProvider>,
    );

    const main = screen.getByRole('main', { name: translate(locale, 'shell.plan.title') });
    const headings = within(main).getAllByRole('heading', { level: 1 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      translate(locale, 'shell.plan.title'),
    ]);
    // The map joins once the city it shows is known.
    expect(within(main).queryByTestId('map')).toBeNull();
    expect((await within(main).findByTestId('map')).getAttribute('aria-label')).toBe(
      translate(locale, 'map.label'),
    );
  });
});

/** A text as a regular expression that matches exactly it. */
function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('every code of the planner has its own text, in both languages', () => {
  const keys = new Set<string>(messageKeys);
  const closedLists: readonly (readonly [string, readonly string[]])[] = [
    [
      'the title of an infeasible reason',
      infeasibleReasons.map((it) => `options.infeasible.${it}`),
    ],
    [
      'the message of an infeasible reason',
      infeasibleReasons.map((it) => `planning.infeasible.${it}`),
    ],
    ['the warning of a stop', stopWarnings.map((it) => `options.warning.${it}`)],
    [
      'the relaxation of a Dealbreaker',
      dealbreakers.map((it) => `planning.relax.dealbreaker.${it}`),
    ],
  ];

  it.each(closedLists)('%s: a code without a text fails here', (_name, wanted) => {
    for (const key of wanted) expect(keys.has(key), key).toBe(true);
    for (const locale of supportedLocales) {
      const texts = wanted.map((key) => translate(locale, key as MessageKey));
      // Each code its own message: no two are the same, and none is empty.
      expect(new Set(texts).size, locale).toBe(wanted.length);
      for (const text of texts) expect(text.trim()).not.toBe('');
    }
  });

  it('each warning of a stop is drawn with its own message', async () => {
    for (const locale of supportedLocales) {
      for (const warning of stopWarnings) {
        const route = classicRoute(0);
        const only = {
          ...route,
          route: {
            ...route.route,
            stops: route.route.stops.map((stop) =>
              stop.type === 'place' ? { ...stop, warnings: [warning] } : stop,
            ),
          },
        };
        const { say } = open(locale, {
          api: planningDouble(() => ok(response({ outcome: 'options', routes: [only] }))),
        });
        await askFromPickedStart(say);
        await screen.findByRole('radiogroup', { name: say('options.name') });
        await press(say('options.open'));

        expect(screen.getAllByText(say(`options.warning.${warning}`))).toHaveLength(3);
        for (const other of stopWarnings) {
          if (other !== warning) {
            expect(screen.queryByText(say(`options.warning.${other}`))).toBeNull();
          }
        }
        cleanup();
      }
    }
  });
});
