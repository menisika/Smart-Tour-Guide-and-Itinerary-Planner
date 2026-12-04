import type { CityListing, RouteRun, RouteRunSummary } from '@promenade/contracts';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import type { ApiAnswer } from '../../api/endpoint';
import { useTranslator } from '../../i18n/LocaleProvider';
import { MapView, type MapBounds, type MapPosition, type MapSource } from '../../map';
import { Txt } from '../../ui/base/Txt';
import { Action } from '../../ui/controls/Action';
import { Options } from '../../ui/controls/Options';
import { Segments } from '../../ui/controls/Segments';
import { FILL } from '../../ui/layout/face';
import { Over } from '../../ui/layout/Over';
import { SheetHead } from '../../ui/layout/SheetHead';
import { Sheet } from '../../ui/sheets/Sheet';
import { StateView } from '../../ui/states/StateView';
import { useTheme } from '../../ui/theme/theme';
import { PanelAction, WebPanel } from '../../ui/web/Panel';
import { boundsOfBoundary, boundsOfPositions, withMargin } from '../request/geometry';
import { PANEL_COLUMN, useWide } from '../request/layout';
import { boundsOfOption } from '../request/offered';
import { ReadingScroll } from '../request/ReadingScroll';
import { EntryDetail } from './EntryDetail';
import { RunMeasures } from './MeasureTable';
import { RequestStrip } from './RequestStrip';
import { runsApi, type RunsApi } from './runs-api';
import {
  chosenOption,
  comparableRuns,
  endsOfRequest,
  entryAt,
  mapRoutesOfPanels,
  runClock,
  runText,
  shownEntry,
  type ShownEntry,
} from './shown-run';

/**
 * The service page of the stored runs of Route requests (S1.1-10), on the
 * pattern of `/map-check`: a run read back from the base, its requests one at
 * a time on the map of its city — the Routes offered, the stops of the one
 * looked at in order with their times and reasons —, and another run of the
 * same requests beside it, to see what a change of configuration did. The
 * measures of the options of a request and the means of a whole run (S1.1-11)
 * stand in each of the two panels, so that the runs are compared by numbers
 * as well as on the map.
 *
 * What is shown is named by the address (`?run=…&compare=…&request=…`), so
 * that a look can be sent to someone; the page tells its route through
 * `onShow`. The endpoints answer in the local environment only, and the page
 * says so where they do not.
 */

/** What the address names: the run, the run beside it, and the request looked at, from 0. */
export interface ShownRuns {
  readonly run?: string | undefined;
  readonly compare?: string | undefined;
  readonly request?: number | undefined;
}

export interface RunsScreenProps {
  /** The API; a test hands in its own. */
  readonly api?: RunsApi;
  readonly shown: ShownRuns;
  readonly onShow: (next: ShownRuns) => void;
}

type Listed =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly runs: readonly RouteRunSummary[] }
  /** The endpoints are closed: this is not the local environment. */
  | { readonly state: 'off' }
  | { readonly state: 'unreachable' }
  | { readonly state: 'failed'; readonly code: string };

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly run: RouteRun }
  | { readonly state: 'unreachable' }
  | { readonly state: 'failed'; readonly code: string };

/** The share of the height a narrow window leaves to the map above the sheet. */
const MAP_SHARE = 0.4;

function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function failedOrUnreachable(answer: Exclude<ApiAnswer<unknown>, { kind: 'ok' }>) {
  return answer.kind === 'unreachable'
    ? ({ state: 'unreachable' } as const)
    : ({ state: 'failed', code: answer.code } as const);
}

/** A run read from the API: asked again whenever another is named. */
function useRun(api: RunsApi, runId: string | null): Loaded | null {
  const [held, setHeld] = useState<{ readonly runId: string; readonly loaded: Loaded } | null>(
    null,
  );
  useEffect(() => {
    if (runId === null) return undefined;
    const abort = new AbortController();
    void api.run(runId, abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      setHeld({
        runId,
        loaded:
          answer.kind === 'ok' ? { state: 'ready', run: answer.data } : failedOrUnreachable(answer),
      });
    });
    return () => {
      abort.abort();
    };
  }, [api, runId]);
  if (runId === null) return null;
  return held?.runId === runId ? held.loaded : { state: 'loading' };
}

/** The runs of a list not read yet: one array, so that what is worked out of it holds. */
const NO_RUNS: readonly RouteRunSummary[] = [];

/** Whether a position lies within bounds. */
function within(
  [longitude, latitude]: MapPosition,
  [west, south, east, north]: MapBounds,
): boolean {
  return longitude >= west && longitude <= east && latitude >= south && latitude <= north;
}

/**
 * What the map shows for a request: its option looked at; with none, the
 * city its two ends stand in — and, where an end stands outside it, as a
 * start refused for lying outside every city does, the city and that end
 * together, so that the map says how far out it was asked.
 */
function boundsOfEntry(
  shown: ShownEntry,
  chosen: number,
  cityBounds: MapBounds | null,
): MapBounds | null {
  const option = chosenOption(shown.options, chosen);
  if (option !== null) return boundsOfOption(option);
  const { start, finish } = endsOfRequest(shown.entry.request);
  if (cityBounds === null) {
    const ends = boundsOfPositions([start, finish]);
    return ends === null ? null : withMargin(ends, 0.12);
  }
  if (within(start, cityBounds) && within(finish, cityBounds)) return cityBounds;
  const [west, south, east, north] = cityBounds;
  const all = boundsOfPositions([start, finish, [west, south], [east, north]]);
  return all === null ? null : withMargin(all, 0.12);
}

export function RunsScreen({ api = runsApi, shown, onShow }: RunsScreenProps) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const wide = useWide() && theme.system === 'web';

  const [listed, setListed] = useState<Listed>({ state: 'loading' });
  const [cities, setCities] = useState<readonly CityListing[]>([]);
  const [sources, setSources] = useState<Readonly<Record<string, MapSource>>>({});
  /** The option looked at in each request of each run, by `run/position`; the first by default. */
  const [chosen, setChosen] = useState<Readonly<Record<string, number>>>({});
  const [front, setFront] = useState<'run' | 'compared'>('run');
  const [over, setOver] = useState<'run' | 'compare' | null>(null);

  // ── The runs and the cities ───────────────────────────────────────────────

  useEffect(() => {
    const abort = new AbortController();
    void api.runs(abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.kind === 'ok') setListed({ state: 'ready', runs: answer.data.runs });
      else if (answer.kind === 'refused' && answer.code === 'request.not-found')
        setListed({ state: 'off' });
      else setListed(failedOrUnreachable(answer));
    });
    void api.cities(abort.signal).then((answer) => {
      if (!abort.signal.aborted && answer.kind === 'ok') setCities(answer.data.cities);
    });
    return () => {
      abort.abort();
    };
  }, [api]);

  const runs = listed.state === 'ready' ? listed.runs : NO_RUNS;
  const runId = shown.run ?? runs[0]?.runId ?? null;
  const summary = runs.find((run) => run.runId === runId) ?? null;
  const comparable = useMemo(
    () => (summary === null ? [] : comparableRuns(runs, summary)),
    [runs, summary],
  );
  const compareId =
    shown.compare !== undefined && comparable.some((run) => run.runId === shown.compare)
      ? shown.compare
      : null;

  const loadedRun = useRun(api, listed.state === 'ready' ? runId : null);
  const loadedCompared = useRun(api, compareId);
  const run = loadedRun?.state === 'ready' ? loadedRun.run : null;
  const compared = loadedCompared?.state === 'ready' ? loadedCompared.run : null;

  const city = cities.find((one) => one.cityId === run?.cityId) ?? null;
  const timeZone = city?.timeZone ?? deviceTimeZone();
  const cityId = run?.cityId ?? null;
  const hasSource = cityId !== null && sources[cityId] !== undefined;
  useEffect(() => {
    if (cityId === null || hasSource) return undefined;
    const abort = new AbortController();
    void api.cityMap(cityId, abort.signal).then((answer) => {
      if (abort.signal.aborted || answer.kind !== 'ok') return;
      const { archiveUrl, attribution } = answer.data;
      setSources((known) => ({ ...known, [cityId]: { archiveUrl, attribution } }));
    });
    return () => {
      abort.abort();
    };
  }, [api, cityId, hasSource]);

  // ── The request looked at, in each run ────────────────────────────────────

  const count = run?.entries.length ?? 0;
  const position = Math.min(Math.max(0, shown.request ?? 0), Math.max(0, count - 1));
  const entry = run === null ? null : entryAt(run, position);
  const comparedEntry = compared === null ? null : entryAt(compared, position);
  const here = useMemo(
    () => (entry === null ? null : shownEntry(entry, translator.locale)),
    [entry, translator.locale],
  );
  const there = useMemo(
    () => (comparedEntry === null ? null : shownEntry(comparedEntry, translator.locale)),
    [comparedEntry, translator.locale],
  );
  const chosenIn = (ofRun: RouteRun | null) =>
    ofRun === null ? 0 : (chosen[`${ofRun.runId}/${position}`] ?? 0);
  const choose = (ofRun: RouteRun) => (optionNumber: number) => {
    setChosen((held) => ({ ...held, [`${ofRun.runId}/${position}`]: optionNumber }));
  };
  const differs =
    entry !== null &&
    comparedEntry !== null &&
    (entry.label !== comparedEntry.label ||
      JSON.stringify(entry.request) !== JSON.stringify(comparedEntry.request));

  // ── What the map shows ────────────────────────────────────────────────────

  const comparing = compareId !== null;
  const inFront = comparing && front === 'compared' && there !== null ? there : here;
  const behind = inFront === here ? there : here;
  const frontRun = inFront === here ? run : compared;
  const behindRun = inFront === here ? compared : run;
  const frontChosen = chosenIn(frontRun);
  const behindChosen = chosenIn(behindRun);
  const routes = useMemo(
    () =>
      inFront === null
        ? []
        : mapRoutesOfPanels(
            { options: inFront.options, chosen: frontChosen },
            comparing && behind !== null ? { options: behind.options, chosen: behindChosen } : null,
          ),
    [inFront, behind, comparing, frontChosen, behindChosen],
  );
  const ends = inFront === null ? null : endsOfRequest(inFront.entry.request);
  const cityBounds = city === null ? null : boundsOfBoundary(city.boundary);
  const bounds =
    (inFront === null ? null : boundsOfEntry(inFront, frontChosen, cityBounds)) ?? cityBounds;

  const map =
    bounds === null ? null : (
      <MapView
        source={cityId === null ? null : (sources[cityId] ?? null)}
        language={translator.locale}
        bounds={bounds}
        routes={routes}
        start={ends?.start ?? null}
        finish={ends?.finish ?? null}
        {...(wide && comparing ? { padding: { right: PANEL_COLUMN } } : {})}
        accessibilityLabel={t('map.label')}
      />
    );

  // ── The words of the runs ─────────────────────────────────────────────────

  const named = (one: RouteRunSummary | RouteRun) => runText(translator, one, timeZone);
  const show = (next: ShownRuns) => {
    onShow({
      run: next.run,
      ...(next.compare === undefined ? {} : { compare: next.compare }),
      ...(next.request === undefined ? {} : { request: next.request }),
    });
  };
  const current = { run: runId ?? undefined, compare: compareId ?? undefined, request: position };

  // ── A state in place of the page ──────────────────────────────────────────

  const state = ((): ReactNode => {
    if (listed.state === 'loading' || loadedRun?.state === 'loading') {
      return <StateView icon="history" title={t('runs.loading')} />;
    }
    if (listed.state === 'off') {
      return <StateView icon="lock" title={t('runs.off')} text={t('runs.off.note')} tone="off" />;
    }
    if (listed.state === 'unreachable' || loadedRun?.state === 'unreachable') {
      return (
        <StateView
          icon="noNetwork"
          title={t('runs.unreachable')}
          text={t('runs.unreachable.note')}
          tone="off"
        />
      );
    }
    if (listed.state === 'failed' || loadedRun?.state === 'failed') {
      const code =
        listed.state === 'failed'
          ? listed.code
          : loadedRun?.state === 'failed'
            ? loadedRun.code
            : '';
      return (
        <StateView
          icon="alert"
          title={t('runs.failed')}
          text={`${translator.error(code)} ${t('runs.refused.code', { code })}`}
          tone="error"
          {...(shown.run === undefined
            ? {}
            : {
                actions: (
                  <Action
                    kind="second"
                    icon="history"
                    label={t('runs.latest')}
                    onPress={() => {
                      show({});
                    }}
                  />
                ),
              })}
        />
      );
    }
    if (runs.length === 0 || run === null) {
      return <StateView icon="route" title={t('runs.none')} text={t('runs.none.note')} />;
    }
    return null;
  })();

  if (state !== null || run === null || here === null) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.mGround }}>
        {wide ? (
          <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: PANEL_COLUMN }}>
            <WebPanel>
              <Txt type="label" tone="inkLabel">
                {t('runs.kicker')}
              </Txt>
              {state}
            </WebPanel>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: space[16] }}>
            <Txt type="label" tone="inkLabel">
              {t('runs.kicker')}
            </Txt>
            {state}
          </ScrollView>
        )}
      </View>
    );
  }

  // ── The page ──────────────────────────────────────────────────────────────

  const runWords = named(run);
  const head = (
    <View style={{ gap: space[12], paddingBottom: space[12] }}>
      <View style={{ gap: space[2] }}>
        <Txt type="label" tone="inkLabel">
          {t('runs.kicker')}
        </Txt>
        <Txt type="title" role="heading" aria-level={1}>
          {runWords.label}
        </Txt>
        <Txt type="caption" tone="ink2">
          {runWords.note}
        </Txt>
      </View>
      <RunMeasures run={run} />
      <RequestStrip
        items={run.entries.map((one) => ({
          position: one.position,
          label: one.label,
          outcome: shownEntry(one, translator.locale).outcome,
        }))}
        chosen={position}
        onChoose={(next) => {
          show({ ...current, request: next });
        }}
      />
      {comparing ? (
        <Segments
          name={t('runs.front')}
          items={[{ label: t('runs.front.run') }, { label: t('runs.front.compared') }]}
          chosen={front === 'run' ? 0 : 1}
          onChoose={(index) => {
            setFront(index === 0 ? 'run' : 'compared');
          }}
        />
      ) : null}
    </View>
  );

  const detail = (
    <EntryDetail
      shown={here}
      count={count}
      chosen={chosenIn(run)}
      onChoose={choose(run)}
      timeZone={timeZone}
    />
  );

  const comparedHead =
    compared === null ? null : (
      <View style={{ gap: space[2], paddingBottom: space[12] }}>
        <Txt type="label" tone="inkLabel">
          {t('runs.compared')}
        </Txt>
        <Txt type="title" role="heading" aria-level={1}>
          {named(compared).label}
        </Txt>
        <Txt type="caption" tone="ink2">
          {named(compared).note}
        </Txt>
        <View style={{ paddingTop: space[10] }}>
          <RunMeasures run={compared} />
        </View>
      </View>
    );

  const comparedBody = !comparing ? null : loadedCompared?.state === 'ready' ? (
    there === null ? (
      <StateView icon="question" title={t('runs.compared.none')} />
    ) : (
      <EntryDetail
        shown={there}
        count={compared?.entries.length ?? 0}
        chosen={chosenIn(compared)}
        onChoose={compared === null ? () => undefined : choose(compared)}
        timeZone={timeZone}
        differs={differs}
      />
    )
  ) : loadedCompared?.state === 'loading' ? (
    <StateView icon="history" title={t('runs.loading')} />
  ) : (
    <StateView
      icon="alert"
      title={t('runs.failed')}
      text={
        loadedCompared?.state === 'failed'
          ? translator.error(loadedCompared.code)
          : t('runs.unreachable.note')
      }
      tone="error"
    />
  );

  const foot = (
    <>
      <PanelAction>
        <Action
          kind="second"
          icon="history"
          label={t('runs.run')}
          value={t('runs.kept', { count: runs.length })}
          onPress={() => {
            setOver('run');
          }}
        />
      </PanelAction>
      <PanelAction>
        <Action
          kind="second"
          icon="swap"
          label={t('runs.compare')}
          value={
            compared === null ? t('runs.compare.none') : runClock(translator, compared, timeZone)
          }
          disabled={comparable.length === 0}
          onPress={() => {
            setOver('compare');
          }}
        />
      </PanelAction>
    </>
  );

  const overSheet =
    over === 'run' ? (
      <Over
        label={t('runs.run')}
        closeLabel={t('request.close')}
        onClose={() => {
          setOver(null);
        }}
      >
        <SheetHead title={t('runs.run')} />
        <ScrollView showsVerticalScrollIndicator={false}>
          <Options
            name={t('runs.run')}
            items={runs.map((one) => {
              const words = named(one);
              return { label: words.label, note: words.note };
            })}
            chosen={runs.findIndex((one) => one.runId === run.runId)}
            onChoose={(index) => {
              const next = runs[index];
              setOver(null);
              if (next !== undefined) show({ run: next.runId, request: position });
            }}
          />
        </ScrollView>
      </Over>
    ) : over === 'compare' ? (
      <Over
        label={t('runs.compare')}
        closeLabel={t('request.close')}
        onClose={() => {
          setOver(null);
        }}
      >
        <SheetHead title={t('runs.compare')} note={t('runs.compare.note')} />
        <ScrollView showsVerticalScrollIndicator={false}>
          <Options
            name={t('runs.compare')}
            items={[
              { label: t('runs.compare.none') },
              ...comparable.map((one) => {
                const words = named(one);
                return { label: words.label, note: words.note };
              }),
            ]}
            chosen={
              compareId === null ? 0 : 1 + comparable.findIndex((one) => one.runId === compareId)
            }
            onChoose={(index) => {
              const next = index === 0 ? undefined : comparable[index - 1];
              setOver(null);
              setFront('run');
              show({ run: run.runId, compare: next?.runId, request: position });
            }}
          />
        </ScrollView>
      </Over>
    ) : null;

  if (wide) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.mGround }}>
        <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: PANEL_COLUMN }}>
          {map}
        </View>
        <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: PANEL_COLUMN }}>
          <WebPanel foot={foot}>
            {head}
            <ReadingScroll
              label={here.entry.label}
              contentContainerStyle={{ paddingTop: space[8], paddingBottom: space[24] }}
            >
              {detail}
            </ReadingScroll>
          </WebPanel>
        </View>
        {comparing ? (
          <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: PANEL_COLUMN }}>
            <WebPanel>
              {comparedHead}
              <ReadingScroll
                label={t('runs.compared')}
                contentContainerStyle={{ paddingTop: space[8], paddingBottom: space[24] }}
              >
                {comparedBody}
              </ReadingScroll>
            </WebPanel>
          </View>
        ) : null}
        {overSheet === null ? null : (
          <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: PANEL_COLUMN }}>
            {overSheet}
          </View>
        )}
      </View>
    );
  }

  const share = `${Math.round(MAP_SHARE * 100)}%` as const;
  return (
    <View style={{ flex: 1, backgroundColor: theme.color.mGround }}>
      <View style={{ position: 'absolute', top: 0, right: 0, left: 0, height: share }}>{map}</View>
      <View style={{ position: 'absolute', top: share, right: 0, bottom: 0, left: 0 }}>
        <Sheet top={0} expandLabel={t('runs.kicker')}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: space[16], paddingBottom: space[24] }}
            showsVerticalScrollIndicator={false}
          >
            {head}
            {detail}
            {comparing ? (
              <View style={{ gap: space[12], paddingTop: space[16] }}>
                {comparedHead}
                {comparedBody}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[10] }}>{foot}</View>
          </ScrollView>
        </Sheet>
      </View>
      {overSheet === null ? null : <View style={FILL}>{overSheet}</View>}
    </View>
  );
}
