// @vitest-environment jsdom
import {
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
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import type { MapViewProps } from '../../map';
import { boundsOfBoundary } from '../request/geometry';
import { PANEL_COLUMN } from '../request/layout';
import {
  inTown,
  outOfTown,
  refused,
  START_AT,
  town,
  TOWN_TIME_ZONE,
  unreachable,
} from '../request/testing/answers';
import { RunsScreen, type ShownRuns } from './RunsScreen';
import {
  earlierRun,
  LABELS,
  latestRun,
  otherRun,
  runsDouble,
  type RunsDouble,
} from './testing/runs';

// The map component is another lane's: here it is a double that remembers what the page gave it.
const map = vi.hoisted(() => ({ props: null as MapViewProps | null }));
vi.mock('../../map', () => ({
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

/** The page with its address held as the router holds it: what it shows next is what it asked for. */
function Page({
  api,
  first,
  onShow,
}: {
  readonly api: RunsDouble;
  readonly first: ShownRuns;
  readonly onShow: (next: ShownRuns) => void;
}) {
  const [shown, setShown] = useState(first);
  return (
    <RunsScreen
      api={api}
      shown={shown}
      onShow={(next) => {
        onShow(next);
        setShown(next);
      }}
    />
  );
}

function open(
  locale: Locale,
  {
    api = runsDouble(),
    first = {},
  }: { readonly api?: RunsDouble; readonly first?: ShownRuns } = {},
) {
  const shownAs: ShownRuns[] = [];
  render(
    <LocaleProvider locale={locale}>
      <Page api={api} first={first} onShow={(next) => shownAs.push(next)} />
    </LocaleProvider>,
  );
  const say = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const clock = (minutesAfterStart: number) =>
    formatTime(locale, (START_AT + minutesAfterStart * 60) * 1000, TOWN_TIME_ZONE);
  return { api, say, clock, shownAs };
}

/**
 * Text as a query finds it: a query reads every space of the page as a plain
 * one, the no-break space that keeps a number with its unit too.
 */
const spaced = (text: string) => text.replace(/\s+/g, ' ');
/**
 * A figure of the page by its whole text: its unit is drawn smaller than its
 * number, so the text is the line's, not one piece of it.
 */
const figure = (text: string) => {
  const whole = (element: Element) => spaced(element.textContent) === spaced(text);
  return screen.getByText(
    (_, element) =>
      element !== null && whole(element) && [...element.children].every((child) => !whole(child)),
  );
};
const settle = () => act(() => Promise.resolve());
async function click(element: HTMLElement) {
  await settle();
  fireEvent.click(element);
}

/**
 * The rows of the stops of the Route looked at, in order, as text; the first
 * list of the page by default. The walks of the legs between them are rows of
 * the list too, each said as a walk, and are left out here.
 */
function stopRows(
  say: (key: MessageKey, values?: Record<string, string | number>) => string,
  index = 0,
): string[] {
  const list = screen.getAllByRole('list', { name: say('options.stops') })[index];
  if (list === undefined) throw new Error('no list of stops on the page');
  const onFoot = say('options.leg', { leg: '·' }).split('·')[0] ?? '';
  return within(list)
    .getAllByRole('listitem')
    .filter((item) => item.getAttribute('aria-label')?.startsWith(onFoot) !== true)
    .map((item) => item.textContent);
}

/** What the map was last given: the Routes, each as its identifier, its weight and its stops in order. */
function drawn() {
  return (map.props?.routes ?? []).map((route) => ({
    id: route.id,
    emphasis: route.emphasis,
    stops: route.stops.map((stop) => stop.id),
  }));
}

/**
 * The width of the window, as `react-native-web` reads it: jsdom lays out
 * nothing, so its document is 0 wide until a test says otherwise.
 */
function windowOf(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
  });
  window.dispatchEvent(new Event('resize'));
}

const WINDOWS = [
  { name: 'a phone', width: 390 },
  { name: 'a desk', width: 1280 },
] as const;

describe.each(supportedLocales.flatMap((locale) => WINDOWS.map((shape) => ({ locale, ...shape }))))(
  'the page of the runs of Route requests, in $locale on $name',
  ({ locale, width }) => {
    beforeEach(() => {
      windowOf(width);
      return () => {
        windowOf(0);
      };
    });

    it('draws the latest run: its Routes on the map, the stops in order with their times and reasons', async () => {
      const { say, clock } = open(locale);

      await screen.findByRole('heading', { name: LABELS.options });
      // The three Routes offered, the first in full and over the others.
      expect(drawn()).toEqual([
        { id: 'option-1', emphasis: 'other', stops: ['place-2', 'place-1'] },
        { id: 'option-2', emphasis: 'other', stops: ['place-2', 'place-1'] },
        { id: 'option-0', emphasis: 'chosen', stops: ['place-1', 'place-2', 'break-1', 'place-3'] },
      ]);
      expect(map.props?.start).toEqual(inTown);
      expect(map.props?.finish).toEqual(inTown);

      // The stops between the start and the finish, each at its time, with why it is here.
      const rows = stopRows(say);
      expect(rows).toHaveLength(6);
      expect(rows[0]).toContain(say('options.leave'));
      expect(rows[1]).toContain(clock(10));
      expect(rows[1]).toContain(locale === 'ru' ? 'Botanichesky sad' : 'Botanical Garden');
      expect(rows[1]).toContain(
        translate(locale, 'planning.why.theme', { theme: translate(locale, 'theme.nature') }),
      );
      expect(rows[2]).toContain(clock(50));
      expect(rows[2]).toContain(say('planning.why.off-the-beaten-path'));
      expect(rows[2]).toContain(say('options.warning.unknown-hours'));
      expect(rows[3]).toContain(clock(90));
      expect(rows[3]).toContain(say('options.break.title', { duration: '·' }).split('·')[0] ?? '');
      expect(rows[4]).toContain(clock(120));
      expect(rows[4]).toContain(say('planning.why.pinned'));
      expect(rows[4]).toContain(say('options.warning.temporarily-closed'));
      expect(rows[5]).toContain(say('options.return'));
      expect(rows[5]).toContain(clock(150));

      // How long it took, by part.
      expect(figure(translate(locale, 'runs.millis', { ms: 140 }))).toBeTruthy();
      expect(
        figure(
          translate(locale, 'runs.seconds', {
            s: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(1.84),
          }),
        ),
      ).toBeTruthy();
    });

    it('opens another option of a request on the map and in the list of stops', async () => {
      const { say } = open(locale);
      await screen.findByRole('heading', { name: LABELS.options });

      const options = screen.getByRole('radiogroup', { name: say('options.name') });
      const unusual = within(options).getAllByRole('radio')[1];
      if (unusual === undefined) throw new Error('no second option');
      await click(unusual);

      await waitFor(() => {
        expect(drawn().at(-1)).toEqual({
          id: 'option-1',
          emphasis: 'chosen',
          stops: ['place-2', 'place-1'],
        });
      });
      expect(stopRows(say)).toHaveLength(4);
    });

    it('goes from request to request by its number, each said by what it came to', async () => {
      const { say, shownAs } = open(locale);
      await screen.findByRole('heading', { name: LABELS.options });

      const strip = screen.getByRole('radiogroup', { name: say('runs.requests') });
      const discs = within(strip).getAllByRole('radio');
      expect(discs.map((disc) => disc.getAttribute('aria-label'))).toEqual([
        translate(locale, 'runs.request.options', { number: 1, label: LABELS.options }),
        translate(locale, 'runs.request.infeasible', { number: 2, label: LABELS.infeasible }),
        translate(locale, 'runs.request.refused', { number: 3, label: LABELS.refused }),
      ]);

      // Nothing fits: the reason, and the ways out the planner named.
      const second = discs[1];
      if (second === undefined) throw new Error('no second request');
      await click(second);
      await screen.findByRole('heading', { name: LABELS.infeasible });
      expect(shownAs.at(-1)).toEqual({ run: latestRun.runId, request: 1 });
      expect(screen.getByText(say('options.infeasible.budget-below-travel'))).toBeTruthy();
      expect(
        screen.getByText(spaced(translate(locale, 'planning.relax.time-budget', { minutes: 25 }))),
      ).toBeTruthy();
      expect(drawn()).toEqual([]);
      expect(screen.queryByRole('list', { name: say('options.stops') })).toBeNull();
      // No Route to fit: the map shows the town the request was asked in.
      expect(map.props?.bounds).toEqual(boundsOfBoundary(town.boundary));

      // Refused: the message of its code, and the code; the map shows where it was asked.
      const third = within(
        screen.getByRole('radiogroup', { name: say('runs.requests') }),
      ).getAllByRole('radio')[2];
      if (third === undefined) throw new Error('no third request');
      await click(third);
      await screen.findByRole('heading', { name: LABELS.refused });
      expect(screen.getByText(say('runs.outcome.refused'))).toBeTruthy();
      const code = translate(locale, 'runs.refused.code', { code: 'planning.outside-any-city' });
      expect(screen.getByText((text) => text.includes(code))).toBeTruthy();
      expect(map.props?.start).toEqual(outOfTown);
      // A start outside the town: the map holds the town and reaches out to the start.
      const [west, south, east, north] = map.props?.bounds ?? [0, 0, 0, 0];
      const [townWest, townSouth] = boundsOfBoundary(town.boundary) ?? [0, 0];
      expect(west).toBeLessThanOrEqual(townWest);
      expect(south).toBeLessThanOrEqual(townSouth);
      expect(east).toBeGreaterThanOrEqual(outOfTown[0]);
      expect(north).toBeGreaterThanOrEqual(outOfTown[1]);
    });

    it('puts another run of the same requests beside it, and the run in front on the map at will', async () => {
      const { say, shownAs } = open(locale, { first: { compare: earlierRun.runId } });

      await waitFor(() => {
        expect(screen.getAllByRole('heading', { name: LABELS.options })).toHaveLength(2);
      });
      // Where the two agree, one line; where they part, two: this run in full, the other faint.
      expect(drawn()).toEqual([
        { id: 'behind-option-0', emphasis: 'other', stops: ['place-2', 'place-1'] },
        { id: 'option-0', emphasis: 'chosen', stops: ['place-1', 'place-2', 'break-1', 'place-3'] },
      ]);
      expect(stopRows(say, 0)).toHaveLength(6);
      expect(stopRows(say, 1)).toHaveLength(4);
      // On a desk the compared run stands in a panel at the right, and the map fits the Routes beside it.
      expect(map.props?.padding).toEqual(width >= 900 ? { right: PANEL_COLUMN } : undefined);

      await click(screen.getByRole('radio', { name: say('runs.front.compared') }));
      await waitFor(() => {
        expect(drawn()).toEqual([
          {
            id: 'behind-option-0',
            emphasis: 'other',
            stops: ['place-1', 'place-2', 'break-1', 'place-3'],
          },
          { id: 'option-0', emphasis: 'chosen', stops: ['place-2', 'place-1'] },
        ]);
      });

      // The second request was asked otherwise in the earlier run: the page says so.
      const second = within(
        screen.getByRole('radiogroup', { name: say('runs.requests') }),
      ).getAllByRole('radio')[1];
      if (second === undefined) throw new Error('no second request');
      await click(second);
      await screen.findByText(say('runs.differs'));
      expect(shownAs.at(-1)).toEqual({
        run: latestRun.runId,
        compare: earlierRun.runId,
        request: 1,
      });
    });

    it('draws the measures of each option and of the whole run, beside those of the run compared with', async () => {
      const { say } = open(locale, { first: { compare: earlierRun.runId } });
      await waitFor(() => {
        expect(screen.getAllByRole('table', { name: say('runs.measures') })).toHaveLength(2);
      });
      const percent = (value: number) => new Intl.NumberFormat(locale).format(value);
      const tenths = (value: number) =>
        new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).format(value / 10);
      const character = (name: 'classic' | 'unusual' | 'relaxed') =>
        say(`planning.character.${name}`);
      /** The rows of a table as their cells: the option, then its four measures. */
      const rowsOf = (table: HTMLElement) =>
        within(table)
          .getAllByRole('row')
          .slice(1)
          .map((row) =>
            [...within(row).getAllByRole('rowheader'), ...within(row).getAllByRole('cell')].map(
              (cell) => cell.textContent,
            ),
          );

      const [here, there] = screen.getAllByRole('table', { name: say('runs.measures') });
      if (here === undefined || there === undefined) throw new Error('two tables of measures');
      // The columns, each by its name.
      expect(
        within(here)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual([
        say('runs.measure.option'),
        say('runs.measure.time'),
        say('runs.measure.pace'),
        say('runs.measure.inside'),
        say('runs.measure.repeated'),
      ]);
      // This run: three options, the counts of `MEASURES`.
      expect(rowsOf(here)).toEqual([
        [character('classic'), percent(83), tenths(12), percent(67), percent(67)],
        [character('unusual'), percent(67), tenths(10), percent(50), percent(100)],
        [character('relaxed'), percent(67), tenths(10), percent(50), percent(100)],
      ]);
      // The run compared with, beside it: one option, which shares nothing.
      expect(rowsOf(there)).toEqual([
        [character('unusual'), percent(67), tenths(10), percent(50), percent(0)],
      ]);

      // Each run as a whole, under its name: the means over every option it offered.
      const cellsOf = (table: HTMLElement) =>
        within(table)
          .getAllByRole('cell')
          .map((cell) => cell.textContent);
      expect(
        cellsOf(screen.getByRole('table', { name: say('runs.measures.run', { count: 3 }) })),
      ).toEqual([percent(72), tenths(11), percent(56), percent(89)]);
      expect(
        cellsOf(screen.getByRole('table', { name: say('runs.measures.run', { count: 1 }) })),
      ).toEqual([percent(67), tenths(10), percent(50), percent(0)]);

      // A request with no option has no table.
      const second = within(
        screen.getByRole('radiogroup', { name: say('runs.requests') }),
      ).getAllByRole('radio')[1];
      if (second === undefined) throw new Error('no second request');
      await click(second);
      await waitFor(() => {
        expect(screen.getAllByRole('heading', { name: LABELS.infeasible })).toHaveLength(2);
      });
      expect(screen.queryByRole('table', { name: say('runs.measures') })).toBeNull();
    });

    it('offers for comparison only the runs of the same requests', async () => {
      const { say, shownAs } = open(locale);
      await screen.findByRole('heading', { name: LABELS.options });

      await click(screen.getByRole('button', { name: new RegExp(`^${say('runs.compare')}`) }));
      const choices = await screen.findByRole('radiogroup', { name: say('runs.compare') });
      const offered = within(choices).getAllByRole('radio');
      // Nothing, and the earlier run; the run of other requests is not there.
      expect(offered).toHaveLength(2);
      expect(offered[1]?.textContent).toContain(String(earlierRun.requestCount));
      expect(screen.queryByText(new RegExp(otherRun.name))).toBeNull();

      const earlier = offered[1];
      if (earlier === undefined) throw new Error('no earlier run');
      await click(earlier);
      await waitFor(() => {
        expect(shownAs.at(-1)).toEqual({
          run: latestRun.runId,
          compare: earlierRun.runId,
          request: 0,
        });
      });
    });

    it('says where the runs are not served, cannot be reached, or are none yet', async () => {
      const off = open(locale, { api: runsDouble(() => refused('request.not-found')) });
      expect(await screen.findByText(off.say('runs.off'))).toBeTruthy();
      expect(map.props).toBeNull();
      cleanup();

      const away = open(locale, { api: runsDouble(() => unreachable) });
      expect(await screen.findByText(away.say('runs.unreachable'))).toBeTruthy();
      cleanup();

      const none = open(locale, { api: runsDouble(() => ({ kind: 'ok', data: { runs: [] } })) });
      expect(await screen.findByText(none.say('runs.none'))).toBeTruthy();
    });

    it('says that a run named by the address is not kept, and offers the latest', async () => {
      const { say, shownAs } = open(locale, {
        first: { run: '00000000-0000-4000-8000-000000000000' },
      });
      expect(await screen.findByText(say('runs.failed'))).toBeTruthy();
      const unknown = translate(locale, 'error.planning.run-unknown');
      expect(screen.getByText((text) => text.includes(unknown))).toBeTruthy();

      await click(screen.getByRole('button', { name: say('runs.latest') }));
      await screen.findByRole('heading', { name: LABELS.options });
      expect(shownAs.at(-1)).toEqual({ run: undefined });
    });
  },
);
