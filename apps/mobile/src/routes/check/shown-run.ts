import type {
  MeasuredRouteRunEntry,
  RequestMember,
  RouteOptionMeasures,
  RouteRequest,
  RouteRun,
  RouteRunSummary,
} from '@promenade/contracts';
import { messageKeys, type MessageKey } from '@promenade/i18n';

import type { Translator } from '../../i18n/LocaleProvider';
import type { MapPosition, MapRoute } from '../../map';
import type { IconName } from '../../ui/icons.generated';
import { lineLengthMeters } from '../request/geometry';
import {
  mapRoutesOf,
  offerOf,
  shownOptions,
  type Offer,
  type ShownOption,
} from '../request/offered';
import { durationText } from '../request/say';

/**
 * A stored run of Route requests as the service page shows it (S1.1-10):
 * each request with what it asked and what it was answered, the measures of
 * its options and of the whole run (S1.1-11), and the runs another can be
 * compared with. Pure functions of the answers of the API.
 */

/** What a request of a run came to. */
export type EntryOutcome = 'options' | 'infeasible' | 'no-further-option' | 'refused';

export interface ShownEntry {
  readonly entry: MeasuredRouteRunEntry;
  readonly outcome: EntryOutcome;
  /** The answer as the request screen holds one; `null` when the request was refused. */
  readonly offer: Offer | null;
  /** The Routes offered, with their stops; empty unless the outcome is `options`. */
  readonly options: readonly ShownOption[];
}

export function shownEntry(entry: MeasuredRouteRunEntry, locale: string): ShownEntry {
  const { response } = entry;
  if (response === null) return { entry, outcome: 'refused', offer: null, options: [] };
  const routes = response.answer.outcome === 'options' ? response.answer.routes : [];
  const offer = offerOf(response, routes);
  return {
    entry,
    outcome: response.answer.outcome,
    offer,
    options: shownOptions(offer, locale),
  };
}

/** A leg of a Route: how long the walk takes and how long its line is. */
export interface ShownLeg {
  readonly seconds: number;
  readonly meters: number;
}

/** The legs of an option, in order: the one to each stop, then the one back. */
export function legsOf(entry: ShownEntry, optionNumber: number): readonly ShownLeg[] {
  const offered = entry.offer?.routes.find((one) => one.route.optionNumber === optionNumber);
  if (offered === undefined) return [];
  return offered.route.legs.map((leg, index) => ({
    seconds: leg.travelSeconds,
    meters: lineLengthMeters(offered.legLines[index] ?? []),
  }));
}

/** The request of another run at the same place: the same request when both runs are of one file. */
export function entryAt(run: RouteRun, position: number): MeasuredRouteRunEntry | null {
  return run.entries.find((entry) => entry.position === position) ?? null;
}

/**
 * The runs a run can be compared with: the others of its name — the same
 * requests —, the latest first, as the list gives them.
 */
export function comparableRuns(
  runs: readonly RouteRunSummary[],
  run: Pick<RouteRunSummary, 'runId' | 'name'>,
): readonly RouteRunSummary[] {
  return runs.filter((other) => other.name === run.name && other.runId !== run.runId);
}

/** The option a panel shows: the one chosen when the answer still has it, else the first. */
export function chosenOption(options: readonly ShownOption[], chosen: number): ShownOption | null {
  return options.find((option) => option.optionNumber === chosen) ?? options[0] ?? null;
}

/** Where the request starts and ends, as the map draws them. */
export function endsOfRequest(request: RouteRequest): {
  readonly start: MapPosition;
  readonly finish: MapPosition;
} {
  const at = (end: RouteRequest['start']): MapPosition =>
    end.kind === 'point'
      ? [end.longitude, end.latitude]
      : [end.centerLongitude, end.centerLatitude];
  return { start: at(request.start), finish: at(request.finish) };
}

/**
 * The Routes of the map. One run: its options, the one chosen drawn in full
 * and the others faint, as the request screen draws them. Two runs: the
 * chosen option of each, the run in front in full and the other faint —
 * where the two agree, one line; where they part, two. A stop of the run
 * behind that the run in front has too, at the same place in its order, is
 * not drawn again: the map would spread the two marks apart, and two equal
 * Routes would look different.
 */
export function mapRoutesOfPanels(
  front: { readonly options: readonly ShownOption[]; readonly chosen: number },
  behind: { readonly options: readonly ShownOption[]; readonly chosen: number } | null,
): readonly MapRoute[] {
  if (behind === null) return mapRoutesOf(front.options, front.chosen);
  const inFront = chosenOption(front.options, front.chosen);
  const atBack = chosenOption(behind.options, behind.chosen);
  const frontRoutes = inFront === null ? [] : mapRoutesOf([inFront], inFront.optionNumber);
  const shared = new Set(
    frontRoutes.flatMap((route) => route.stops.map((stop) => `${stop.order}/${stop.id}`)),
  );
  const backRoutes =
    atBack === null
      ? []
      : faint(mapRoutesOf([atBack], -1), 'behind').map((route) => ({
          ...route,
          stops: route.stops.filter((stop) => !shared.has(`${stop.order}/${stop.id}`)),
        }));
  return [...backRoutes, ...frontRoutes];
}

/** Routes of the run behind, named apart from those in front, which may have the same numbers. */
function faint(routes: readonly MapRoute[], prefix: string): readonly MapRoute[] {
  return routes.map((route) => ({ ...route, id: `${prefix}-${route.id}`, emphasis: 'other' }));
}

// ── Measures ────────────────────────────────────────────────────────────────

/** What the measures of an option or a run are made of, less the option they belong to. */
export type Measures = Pick<
  RouteOptionMeasures,
  'timeUsedPercent' | 'stopsPerHourTenths' | 'insidePercent' | 'repeatedPercent'
>;

/** The measures of every option of a run, as their means: what two runs are compared by first. */
export interface RunMeasures extends Measures {
  /** How many options the means are over. */
  readonly options: number;
}

/** The mean of whole numbers, a half rounded up. */
function meanOf(values: readonly number[]): number {
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/** The means of the measures over every option the run offered; `null` when it offered none. */
export function runMeasures(run: RouteRun): RunMeasures | null {
  const all = run.entries.flatMap((entry) => entry.measures);
  if (all.length === 0) return null;
  return {
    options: all.length,
    timeUsedPercent: meanOf(all.map((one) => one.timeUsedPercent)),
    stopsPerHourTenths: meanOf(all.map((one) => one.stopsPerHourTenths)),
    insidePercent: meanOf(all.map((one) => one.insidePercent)),
    repeatedPercent: meanOf(all.map((one) => one.repeatedPercent)),
  };
}

/**
 * The measures as a person reads them, in the numerals of the language:
 * shares as whole per cent — the sign is in the name of their column —, stops
 * an hour to a tenth.
 */
export interface MeasureTexts {
  readonly timeUsed: string;
  readonly stopsPerHour: string;
  readonly inside: string;
  readonly repeated: string;
}

export function measureTexts({ locale }: Translator, measures: Measures): MeasureTexts {
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  return {
    timeUsed: whole.format(measures.timeUsedPercent),
    stopsPerHour: new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(measures.stopsPerHourTenths / 10),
    inside: whole.format(measures.insidePercent),
    repeated: whole.format(measures.repeatedPercent),
  };
}

/** A row of the table of the measures of a request: an option by its character. */
export interface MeasureRow extends MeasureTexts {
  readonly optionNumber: number;
  readonly name: string;
  /** The option looked at, on the map and in the list of stops. */
  readonly chosen: boolean;
}

/** The measures of each option of a request, in the order of the options; none when none was offered. */
export function measureRows(
  translator: Translator,
  shown: ShownEntry,
  chosen: number,
): readonly MeasureRow[] {
  const looked = chosenOption(shown.options, chosen);
  return shown.entry.measures.flatMap((measures) => {
    const option = shown.options.find((one) => one.optionNumber === measures.optionNumber);
    if (option === undefined) return [];
    return [
      {
        optionNumber: option.optionNumber,
        name: translator.t(`planning.character.${option.character}`),
        chosen: option.optionNumber === looked?.optionNumber,
        ...measureTexts(translator, measures),
      },
    ];
  });
}

// ── Words ───────────────────────────────────────────────────────────────────

const KNOWN_KEYS: ReadonlySet<string> = new Set(messageKeys);

/** A text of the catalogue by a key built from data; the data itself when this version has none. */
function textOr(t: Translator['t'], key: string, fallback: string): string {
  return KNOWN_KEYS.has(key) ? t(key as MessageKey) : fallback;
}

/** A length of time the planning took: milliseconds under a second, then seconds to a tenth. */
export function millisText({ t, locale }: Translator, millis: number): string {
  if (millis < 1000) return t('runs.millis', { ms: millis });
  const seconds = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(millis / 1000);
  return t('runs.seconds', { s: seconds });
}

/**
 * What a member of the request wants: the themes they like and dislike as
 * the value, their Dealbreakers and pace as its note.
 */
export function memberFact(
  t: Translator['t'],
  member: RequestMember,
): { readonly value: string; readonly note: string } {
  const themes = (attitude: 'like' | 'dislike') =>
    member.interests
      .filter((interest) => interest.attitude === attitude)
      .map((interest) => textOr(t, `theme.${interest.themeId}`, interest.themeId))
      .join(', ');
  const liked = themes('like');
  const disliked = themes('dislike');
  const themesLine = [
    ...(liked === '' ? [] : [t('runs.profile.likes', { themes: liked })]),
    ...(disliked === '' ? [] : [t('runs.profile.dislikes', { themes: disliked })]),
    ...(liked === '' && disliked === '' ? [t('runs.profile.neutral')] : []),
  ];
  const rest = [
    ...member.dealbreakers.map((dealbreaker) =>
      textOr(t, `dealbreaker.${dealbreaker}`, dealbreaker),
    ),
    t('runs.profile.pace', { pace: t(`pace.${member.pace}`) }),
  ];
  return { value: themesLine.join(' · '), note: rest.join(' · ') };
}

/**
 * A line of what a request asked: its sign and its name, the value it was
 * asked with, and what else is said of that value — three things a reader
 * tells apart at a glance.
 */
export interface Fact {
  readonly icon: IconName;
  readonly label: string;
  readonly value: string;
  readonly note?: string;
}

/**
 * The day of the week of an instant in the city: the planner's answer
 * depends on it — a museum closed on Mondays —, so the page names it.
 */
function weekdayText(locale: string, epochMillis: number, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone }).format(epochMillis);
}

/** What a request asked, as lines of a table: when, how long, where it ends, who and how. */
export function requestFacts(
  translator: Translator,
  request: RouteRequest,
  timeZone: string,
): Fact[] {
  const { t } = translator;
  const leaves = request.when.kind === 'at' ? request.when.startAt * 1000 : null;
  const { start, finish } = endsOfRequest(request);
  const unusual = t('runs.setting.unusual', { percent: request.unusualPercent });
  const settings = [
    ...(request.excludeUnknownHours ? [t('runs.setting.knownHours')] : []),
    ...(request.break === 'requested' ? [t('runs.setting.break')] : []),
    ...(request.requestedKindIds.length === 0
      ? []
      : [t('runs.setting.kinds', { kinds: request.requestedKindIds.join(', ') })]),
    ...(request.pinnedPlaceIds.length === 0
      ? []
      : [t('runs.setting.pinned', { count: request.pinnedPlaceIds.length })]),
  ];
  const solo = request.members.length === 1;

  return [
    leaves === null
      ? { icon: 'calendar', label: t('runs.fact.leaves'), value: t('request.when.now') }
      : {
          icon: 'calendar',
          label: t('runs.fact.leaves'),
          value: t('runs.fact.leaves.value', {
            weekday: weekdayText(translator.locale, leaves, timeZone),
            time: translator.time(leaves, timeZone),
          }),
          note: translator.date(leaves, timeZone, 'long'),
        },
    {
      icon: 'timer',
      label: t('runs.fact.duration'),
      value: durationText(t, request.durationSeconds),
    },
    {
      icon: 'flag',
      label: t('runs.fact.ends'),
      value: t(
        start[0] === finish[0] && start[1] === finish[1]
          ? 'runs.fact.ends.same'
          : 'runs.fact.ends.other',
      ),
    },
    ...request.members.map((member, index): Fact => ({
      icon: solo ? 'person' : 'people',
      label: solo ? t('runs.fact.profile') : t('runs.fact.member', { number: index + 1 }),
      ...memberFact(t, member),
    })),
    {
      icon: 'tune',
      label: t('runs.fact.settings'),
      value: t(request.goInside ? 'runs.setting.inside' : 'runs.setting.outside'),
      note: [unusual, ...settings].join(' · '),
    },
  ];
}

/** The time of day a run was made, to the second: what tells two runs of one day apart. */
export function runClock(translator: Translator, run: RouteRunSummary, timeZone: string): string {
  return new Intl.DateTimeFormat(translator.locale, { timeStyle: 'medium', timeZone }).format(
    run.startedAt * 1000,
  );
}

/**
 * A run as a list names it: when it was made — to the second, for two runs
 * made one after another —, then its name, its size and how long it took.
 */
export function runText(
  translator: Translator,
  run: RouteRunSummary,
  timeZone: string,
): { readonly label: string; readonly note: string } {
  const at = run.startedAt * 1000;
  return {
    label: translator.t('runs.startedAt', {
      day: translator.date(at, timeZone, 'medium'),
      time: new Intl.DateTimeFormat(translator.locale, { timeStyle: 'medium', timeZone }).format(
        at,
      ),
    }),
    note: translator.t('runs.summary', {
      name: run.name,
      count: run.requestCount,
      seconds: Math.max(0, run.finishedAt - run.startedAt),
    }),
  };
}
