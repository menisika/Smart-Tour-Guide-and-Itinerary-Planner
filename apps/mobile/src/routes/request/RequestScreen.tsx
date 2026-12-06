import type { CityListing, Relaxation, RequestMember, RouteRequest } from '@promenade/contracts';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Platform } from 'react-native';

import { planningApi, type PlanningApi } from '../../api/planning';
import { useTranslator } from '../../i18n/LocaleProvider';
import { creditReach, MapView, type MapPosition, type MapSource } from '../../map';
import { Action } from '../../ui/controls/Action';
import { RoundControl } from '../../ui/controls/RoundControl';
import { Bar, barReach, leadReach } from '../../ui/layout/Bar';
import { SheetHead } from '../../ui/layout/SheetHead';
import { useTheme } from '../../ui/theme/theme';
import type { RouteCollection } from '../collection/collection-type';
import { firstVersionOfOption } from '../collection/saved-route';
import { useRouteCollection } from '../collection/use-route-collection';
import { cityName, EndChoice, TravelModeChoice, WhereChoice, whereText } from './Choices';
import { roundUpTo } from './city-clock';
import {
  boundsOfForm,
  cityOfRequest,
  publishedCities,
  stageOfAnswer,
  withAnotherOption,
  type Stage,
} from './flow';
import { FadingScroll } from './FadingScroll';
import { Frame } from './Frame';
import { boundsOfBoundary, boundsOfPositions, cityAt, withMargin } from './geometry';
import { barRoom, useWide } from './layout';
import {
  boundsOfOption,
  endsOf,
  mapRoutesOf,
  nextOptionNumber,
  optionOfMapRoute,
  shownOptions,
} from './offered';
import {
  Building,
  Infeasible,
  Nowhere,
  Offline,
  OpenedOption,
  OptionsFoot,
  OptionsList,
  Refused,
} from './OptionsBody';
import { devicePosition, type PositionAnswer, type PositionSource } from './position';
import { NoticeBand, RequestBody, type FormChoice, type Notice } from './RequestBody';
import {
  buildRouteRequest,
  DURATION_STEP_SECONDS,
  firstForm,
  relaxed,
  withoutPosition,
  withWhere,
  type RequestForm,
} from './request-form';
import { SaveAction, type SaveState } from './SaveAction';
import { setShellBarAside } from './shell-bar';
import { legTimeText } from './Timeline';

/**
 * The person as a member of a request until their Profile is wired in: the
 * neutral Profile — every theme neutral, no Dealbreaker, normal pace.
 */
export const neutralMember: RequestMember = {
  memberId: 'me',
  interests: [],
  dealbreakers: [],
  pace: 'normal',
};

export interface RequestScreenProps {
  /** The planning API; a test hands in its own. */
  readonly api?: PlanningApi;
  /** Where the position of the device comes from; a test hands in its own. */
  readonly position?: PositionSource;
  /** The person as a member of the Party: the mapping of their Profile. */
  readonly member?: RequestMember;
  /** The clock of the device, in seconds since the Unix epoch. */
  readonly now?: () => number;
  /**
   * Where a saved option is kept; a test hands in its own. Left out, it is the
   * collection of this device or browser, and `null` where there is none — then
   * no option is offered to save.
   */
  readonly collection?: RouteCollection | null;
  /** Makes the identifier of a Route and of its first version (a UUID); a test hands in its own. */
  readonly newId?: () => string;
}

type Cities =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly cities: readonly CityListing[] }
  /** The list could not be read; it is asked for again by itself. */
  | { readonly state: 'missing' };

/** How soon the list of cities is asked for again, and the longest it waits. */
const FIRST_RETRY_MS = 2_000;
const LONGEST_RETRY_MS = 30_000;
/** How often the time of "now" on the form is read again. */
const CLOCK_TICK_MS = 20_000;

/** The share of the height a phone leaves to the map above the sheet, by what the sheet holds. */
const MAP_SHARE = {
  form: 0.22,
  /** A point is picked: the sheet holds a line of words, and a notice when the position failed. */
  picking: 0.78,
  pickingNoticed: 0.68,
  state: 0.42,
  options: 0.35,
  opened: 0.3,
  expanded: 0.08,
} as const;

const deviceClock = () => Date.now() / 1000;

/** An identifier no one else makes: a UUID, version 4. */
function randomUuid(): string {
  const bytes = new Uint8Array(16);
  const source = globalThis.crypto as Crypto | undefined;
  if (source !== undefined && typeof source.getRandomValues === 'function') {
    source.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1)
      bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The time zone of the device: the clock times are shown by it only while no city is known. */
function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The Route request and the Routes offered (`RTE-1`, `RTE-7`, `RTE-9`,
 * `RTE-10`, `RTE-13`, `RTE-19`; the approved screens `request` and
 * `options`): one screen in steps — the form, the Routes being built, the
 * options on the map with "another option", one of them opened, or the state
 * in which there is nothing to offer and what to do about it.
 *
 * An option can be looked at, another asked for, and an opened option saved to
 * the collection (`EDT-6`); the collection's own screens come with S1.2-03.
 * The Wish and "how we understood the request" come with S1.4-10.
 */
export function RequestScreen({
  api = planningApi,
  position = devicePosition,
  member = neutralMember,
  now = deviceClock,
  collection,
  newId = randomUuid,
}: RequestScreenProps) {
  const ofThisDevice = useRouteCollection();
  const kept = collection === undefined ? ofThisDevice : collection;
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const windowIsWide = useWide();
  const wide = windowIsWide && theme.system === 'web';

  const [cities, setCities] = useState<Cities>({ state: 'loading' });
  const [form, setForm] = useState<RequestForm>(firstForm);
  const [me, setMe] = useState<MapPosition | null>(null);
  const [positionIssue, setPositionIssue] = useState<'denied' | 'unavailable' | null>(null);
  const [locating, setLocating] = useState(false);
  const [picking, setPicking] = useState<'start' | 'finish' | null>(null);
  const [choice, setChoice] = useState<FormChoice | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'form' });
  const [sent, setSent] = useState<RouteRequest | null>(null);
  const [askedForStart, setAskedForStart] = useState(false);
  /** The start is picked because the position could not be had: the notice says why. */
  const [pickForPosition, setPickForPosition] = useState(false);
  /**
   * The point being picked is what a request waits for — Build had no start,
   * or a way out of "Not enough time" asked for another end —: once it is
   * picked, the request goes off, with no second press of Build.
   */
  const [sendAfterPick, setSendAfterPick] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sources, setSources] = useState<Readonly<Record<string, MapSource>>>({});
  const [clock, setClock] = useState<number | null>(null);
  /** What became of saving each option of the request in hand, by its number. */
  const [saves, setSaves] = useState<Readonly<Record<number, SaveState>>>({});

  /** Which asking of the API is the current one: an answer to an earlier one is dropped. */
  const turn = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // ── The cities, the clock, the map of the city ────────────────────────────

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = FIRST_RETRY_MS;
    const ask = async () => {
      const answer = await api.cities(abort.signal);
      if (abort.signal.aborted) return;
      if (answer.kind === 'ok') {
        setCities({ state: 'ready', cities: answer.data.cities });
        return;
      }
      setCities({ state: 'missing' });
      timer = setTimeout(() => void ask(), wait);
      wait = Math.min(wait * 2, LONGEST_RETRY_MS);
    };
    void ask();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [api]);

  useEffect(() => {
    const read = () => {
      setClock(Math.floor(now()));
    };
    read();
    const timer = setInterval(read, CLOCK_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [now]);

  const published = useMemo(
    () => (cities.state === 'ready' ? publishedCities(cities.cities) : []),
    [cities],
  );
  /** The city the form is about, as far as it can be told before the request is sent. */
  const formCity = useMemo(() => cityOfRequest(form, published, me), [form, published, me]);
  /** The city whose map is shown: the form's, the one the person is in, or the first there is. */
  const shownCity =
    formCity ?? (me === null ? null : cityAt(published, me)) ?? published[0] ?? null;
  const sentCity =
    sent === null ? null : (published.find((city) => city.cityId === sent.cityId) ?? null);

  const shownCityId = shownCity?.cityId ?? null;
  const hasSource = shownCityId !== null && sources[shownCityId] !== undefined;
  useEffect(() => {
    if (shownCityId === null || hasSource) return undefined;
    const abort = new AbortController();
    void api.cityMap(shownCityId, abort.signal).then((answer) => {
      if (abort.signal.aborted || answer.kind !== 'ok') return;
      const { archiveUrl, attribution } = answer.data;
      setSources((known) => ({ ...known, [shownCityId]: { archiveUrl, attribution } }));
    });
    return () => {
      abort.abort();
    };
  }, [api, shownCityId, hasSource]);

  // ── The position of the device ────────────────────────────────────────────

  const locate = useCallback(async (): Promise<PositionAnswer> => {
    setLocating(true);
    const answer = await position.locate();
    if (!mounted.current) return answer;
    setLocating(false);
    if (answer.kind === 'position') {
      setMe(answer.position);
      setPositionIssue(null);
    } else {
      // Without the position an end that was to be taken from it is picked on the map.
      setPositionIssue(answer.kind);
      setForm(withoutPosition);
    }
    return answer;
  }, [position]);

  // A person who has already allowed the position sees where they are at
  // once; nobody is asked for the permission before they do something that
  // needs it.
  useEffect(() => {
    let current = true;
    void position.allowed().then((allowed) => {
      if (current && allowed) void locate();
    });
    return () => {
      current = false;
    };
  }, [position, locate]);

  // ── Asking for Routes ─────────────────────────────────────────────────────

  const send = useCallback(
    async (request: RouteRequest, nearMe: boolean) => {
      turn.current += 1;
      const mine = turn.current;
      setSent(request);
      setSaves({});
      setExpanded(false);
      setStage({ kind: 'building' });
      const answer = await api.routes(request);
      const city = published.find((one) => one.cityId === request.cityId) ?? null;
      if (mounted.current && mine === turn.current) {
        setStage(stageOfAnswer(answer, request, city, nearMe));
      }
    },
    [api, published],
  );

  /** Sends the form off, or says what it still needs. */
  const build = async (wanted: RequestForm) => {
    if (cities.state !== 'ready') return;
    let current = wanted;
    let at = me;
    const needsPosition = current.start.kind === 'position' || current.finish.kind === 'position';
    if (needsPosition && at === null) {
      const answer = await locate();
      if (!mounted.current) return;
      if (answer.kind === 'position') at = answer.position;
      else current = withoutPosition(current);
    }
    if (current.start.kind === 'unset') {
      // "Near me" without the position, or a city with no start yet: the person picks a point.
      setAskedForStart(true);
      setSendAfterPick(true);
      setPickForPosition(needsPosition && at === null);
      setStage({ kind: 'form' });
      setPicking('start');
      return;
    }
    const city = cityOfRequest(current, published, at);
    if (city === null) {
      setStage({ kind: 'nowhere', cityId: null, end: 'start' });
      return;
    }
    const built = buildRouteRequest(current, {
      cityId: city.cityId,
      member,
      position: at,
      optionNumber: 0,
    });
    if (built.ok) await send(built.request, current.where.kind === 'near-me');
  };

  const another = async () => {
    if (stage.kind !== 'options' || sent === null || stage.more.kind === 'asking') return;
    turn.current += 1;
    const mine = turn.current;
    setStage({ ...stage, more: { kind: 'asking' } });
    const answer = await api.routes({ ...sent, optionNumber: nextOptionNumber(stage.offer) });
    if (!mounted.current || mine !== turn.current) return;
    setStage((held) => (held.kind === 'options' ? withAnotherOption(held, answer) : held));
  };

  /** Keeps the opened option in the collection; what the person sees is the key's state. */
  const save = async (optionNumber: number) => {
    if (kept === null || sent === null || stage.kind !== 'options') return;
    if (saves[optionNumber] === 'saving' || saves[optionNumber] === 'saved') return;
    const version = firstVersionOfOption(stage.offer, optionNumber, sent, {
      newId,
      now: () => Math.floor(now()),
    });
    if (version === null) return;
    const mine = turn.current;
    setSaves((held) => ({ ...held, [optionNumber]: 'saving' }));
    let result: SaveState = 'saved';
    try {
      await kept.save(version);
    } catch {
      result = 'failed';
    }
    // A new request began while it was kept: its options are other ones.
    if (mounted.current && mine === turn.current) {
      setSaves((held) => ({ ...held, [optionNumber]: result }));
    }
  };

  const toForm = () => {
    turn.current += 1;
    setExpanded(false);
    setStage({ kind: 'form' });
  };

  const relax = (relaxation: Relaxation) => {
    if (stage.kind !== 'infeasible') return;
    const next = relaxed(form, relaxation, stage.startAt);
    setForm(next);
    void build(next);
  };

  // ── What the person does on the form ──────────────────────────────────────

  const startPicking = (end: 'start' | 'finish', thenSend = false) => {
    setChoice(null);
    setExpanded(false);
    setSendAfterPick(thenSend);
    // The person chose to pick: the position is not what is asked about.
    setPickForPosition(false);
    setPicking(end);
  };

  const stopPicking = () => {
    setSendAfterPick(false);
    setPicking(null);
  };

  // On the web Escape leaves picking, as it closes a sheet; a key that already did its work is let be.
  useEffect(() => {
    if (picking === null || typeof document === 'undefined') return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setSendAfterPick(false);
      setPicking(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [picking]);

  const pick = (point: MapPosition) => {
    if (picking === null) return;
    const next: RequestForm =
      picking === 'start'
        ? { ...form, start: { kind: 'picked', position: point } }
        : { ...form, finish: { kind: 'picked', position: point } };
    setForm(next);
    setAskedForStart(false);
    stopPicking();
    if (sendAfterPick) void build(next);
  };

  const fromPosition = (end: 'start' | 'finish') => {
    setChoice(null);
    setForm((held) =>
      end === 'start'
        ? { ...held, start: { kind: 'position' } }
        : { ...held, finish: { kind: 'position' } },
    );
    if (me === null) void locate();
  };

  const nearMe = () => {
    setChoice(null);
    setForm((held) => withWhere(held, { kind: 'near-me' }));
    void locate();
  };

  // ── The bar of the sections stands aside while the screen is in a step of its own ──

  const aside = stage.kind !== 'form' || picking !== null || choice !== null;
  useEffect(() => {
    setShellBarAside(aside);
    return () => {
      setShellBarAside(false);
    };
  }, [aside]);

  // Android's own "back" steps back as the control at the top of the sheet
  // does: a choice closes, picking a point stops, an opened option returns to
  // the list and any other answer to the form. On the form itself it is the
  // system's to answer.
  useEffect(() => {
    if (Platform.OS !== 'android' || !aside) return undefined;
    const heard = BackHandler.addEventListener('hardwareBackPress', () => {
      if (choice !== null) {
        setChoice(null);
      } else if (picking !== null) {
        setSendAfterPick(false);
        setPicking(null);
      } else if (stage.kind === 'options' && stage.opened) {
        setExpanded(false);
        setStage({ ...stage, opened: false });
      } else {
        turn.current += 1;
        setExpanded(false);
        setStage({ kind: 'form' });
      }
      return true;
    });
    return () => {
      heard.remove();
    };
  }, [aside, choice, picking, stage]);

  // ── What the map shows ────────────────────────────────────────────────────

  const offer = stage.kind === 'options' ? stage.offer : null;
  const chosenNumber = stage.kind === 'options' ? stage.chosen : null;
  const options = useMemo(
    () => (offer === null ? [] : shownOptions(offer, translator.locale)),
    [offer, translator.locale],
  );
  const chosen = options.find((option) => option.optionNumber === chosenNumber) ?? null;
  const opened = stage.kind === 'options' && stage.opened;
  // An opened option is shown alone; while they are compared, the others lie faint beside it.
  const routes = useMemo(
    () =>
      chosenNumber === null
        ? []
        : mapRoutesOf(
            opened ? options.filter((option) => option.optionNumber === chosenNumber) : options,
            chosenNumber,
            (leg) => legTimeText(t, leg),
          ),
    [options, chosenNumber, opened, t],
  );
  const ends = useMemo(() => (chosen === null ? null : endsOf(chosen)), [chosen]);

  // The ends of the form: a point picked on the map, and the finish of a round trip at its start.
  // An end taken from the position is where the dot of the person is.
  const pickedStart = form.start.kind === 'picked' ? form.start.position : null;
  const pickedFinish =
    form.finish.kind === 'picked'
      ? form.finish.position
      : form.finish.kind === 'same'
        ? pickedStart
        : null;
  const farFinish = form.finish.kind !== 'same';

  const { where } = form;
  // The form frames what was chosen, and a picked end beyond it as well: an end that is set is in sight.
  const formBounds = useMemo(() => {
    const chosen = boundsOfForm(where, published, me, shownCity);
    const beyond = [pickedStart, pickedFinish].filter(
      (end): end is MapPosition =>
        end !== null &&
        chosen !== null &&
        (end[0] < chosen[0] || end[1] < chosen[1] || end[0] > chosen[2] || end[1] > chosen[3]),
    );
    if (chosen === null || beyond.length === 0) return chosen;
    const all = boundsOfPositions([[chosen[0], chosen[1]], [chosen[2], chosen[3]], ...beyond]);
    return all === null ? chosen : withMargin(all, 0.1);
  }, [where, published, me, shownCity, pickedStart, pickedFinish]);
  const optionBounds = useMemo(() => (chosen === null ? null : boundsOfOption(chosen)), [chosen]);
  // Where nothing fits a walk that ends somewhere else, the map shows both of its ends; where
  // an end lies outside the city, the city and both ends: why is there to see.
  const startAt = pickedStart ?? (form.start.kind === 'position' ? me : null);
  const finishAt =
    form.finish.kind === 'position' ? me : form.finish.kind === 'same' ? startAt : pickedFinish;
  // The city an end lies outside: the one named, or — where the person is in no city — the one
  // the request went to, nearest to them.
  const outsideOf =
    stage.kind === 'nowhere'
      ? (published.find((city) => city.cityId === (stage.cityId ?? sent?.cityId)) ?? null)
      : null;
  // While a point is picked, and where an end lies outside, the city's edge is drawn.
  const edgeCity = picking !== null ? shownCity : outsideOf;
  const area = useMemo(() => edgeCity?.boundary.coordinates ?? null, [edgeCity]);
  const endsBounds = useMemo(() => {
    const showsEnds = (stage.kind === 'infeasible' && farFinish) || outsideOf !== null;
    if (!showsEnds || startAt === null || finishAt === null) return null;
    const cityBounds = outsideOf === null ? null : boundsOfBoundary(outsideOf.boundary);
    const corners: MapPosition[] =
      cityBounds === null
        ? []
        : [
            [cityBounds[0], cityBounds[1]],
            [cityBounds[2], cityBounds[3]],
          ];
    const both = boundsOfPositions([startAt, finishAt, ...corners]);
    return both === null ? null : withMargin(both, 0.25);
  }, [stage.kind, farFinish, outsideOf, startAt, finishAt]);

  // The map is put on the screen once there is something for it to show: it
  // starts at its bounds, and until a city is known there are none.
  const bounds = optionBounds ?? endsBounds ?? formBounds;
  const map =
    bounds === null ? null : (
      <MapView
        source={shownCityId === null ? null : (sources[shownCityId] ?? null)}
        language={translator.locale}
        bounds={bounds}
        // Away from the form the bar has a key at its start over the map: nothing shown is under it.
        {...(picking === null && stage.kind !== 'form'
          ? { padding: { left: leadReach(theme) } }
          : {})}
        routes={routes}
        area={area}
        start={picking === 'start' ? null : ends === null ? pickedStart : ends.start}
        finish={
          picking === 'finish' || (picking === 'start' && form.finish.kind === 'same')
            ? null
            : ends === null
              ? pickedFinish
              : ends.finish
        }
        me={me}
        {...(picking === null
          ? {}
          : {
              onPick: pick,
              pickKeys: t(picking === 'start' ? 'map.pick.start' : 'map.pick.finish'),
            })}
        onStopPress={(routeId) => {
          const optionNumber = optionOfMapRoute(routeId);
          if (optionNumber === null) return;
          setStage((held) =>
            held.kind === 'options' ? { ...held, chosen: optionNumber, opened: true } : held,
          );
        }}
        accessibilityLabel={t('map.label')}
      />
    );

  // ── What the sheet holds ──────────────────────────────────────────────────

  const timeZone = (stage.kind === 'form' ? shownCity : (sentCity ?? shownCity))?.timeZone;
  const cityTime = timeZone ?? deviceTimeZone();
  const budgetSeconds = sent?.durationSeconds ?? form.durationSeconds;
  const overMap = theme.system === 'android';
  const locateControl = (
    <RoundControl
      icon="locate"
      label={t('request.locate')}
      glass={overMap ? 'regular' : 'clear'}
      onPress={nearMe}
    />
  );
  const backLabel = t('options.back');

  let controls: ReactNode;
  let body: ReactNode;
  let foot: ReactNode;
  let mapShare: number = MAP_SHARE.state;

  if (picking !== null) {
    // Why a point is picked is said only where the position was asked for and could not be had.
    const issue: Notice | null = !pickForPosition
      ? null
      : positionIssue === 'denied'
        ? 'no-permission'
        : positionIssue === 'unavailable'
          ? 'no-position'
          : null;
    const noticed = picking === 'start' && issue !== null;
    // The sheet is as tall as its words; drawn up, it gives them the room of a state.
    mapShare = expanded ? MAP_SHARE.state : noticed ? MAP_SHARE.pickingNoticed : MAP_SHARE.picking;
    controls = (
      <Bar
        lead="close"
        leadLabel={t('request.pick.cancel')}
        onLead={stopPicking}
        overPhoto={overMap}
        trailing={locateControl}
      />
    );
    body = (
      // Large text may need more than the sheet has: it scrolls.
      <FadingScroll>
        <SheetHead
          title={t(picking === 'start' ? 'request.pick.start' : 'request.pick.finish')}
          note={t(picking === 'start' ? 'request.pick.start.note' : 'request.pick.finish.note')}
        />
        {noticed ? <NoticeBand notice={issue} /> : null}
      </FadingScroll>
    );
    // The bar's close is the one way back: a second Cancel at the foot said the same.
    foot = null;
  } else if (stage.kind === 'form') {
    const offline = cities.state === 'missing';
    const notice: Notice | null = offline
      ? 'offline'
      : cities.state === 'ready' && published.length === 0
        ? 'no-cities'
        : form.start.kind !== 'picked' && positionIssue === 'denied'
          ? 'no-permission'
          : form.start.kind !== 'picked' && positionIssue === 'unavailable'
            ? 'no-position'
            : askedForStart && form.start.kind === 'unset'
              ? 'no-start'
              : null;
    mapShare = expanded ? MAP_SHARE.expanded : MAP_SHARE.form;
    controls = <Bar lead="none" overPhoto={overMap} trailing={locateControl} />;
    body = (
      <RequestBody
        form={form}
        whereText={whereText(translator, form.where, published)}
        timeZone={cityTime}
        now={clock}
        notice={notice}
        member={member}
        onOpen={setChoice}
        onChange={setForm}
      />
    );
    foot = offline ? (
      <Action icon="noNetwork" label={t('request.needsNetwork')} disabled />
    ) : (
      <Action
        icon="route"
        // While the position is read, the key says what it waits for.
        label={t(locating ? 'request.locating' : 'request.build')}
        busy={locating}
        disabled={cities.state !== 'ready' || published.length === 0}
        onPress={() => void build(form)}
      />
    );
  } else if (stage.kind === 'building') {
    controls = <Bar lead="back" leadLabel={backLabel} onLead={toForm} overPhoto={overMap} />;
    body = <Building />;
  } else if (stage.kind === 'options' && chosen !== null && stage.opened) {
    mapShare = expanded ? MAP_SHARE.expanded : MAP_SHARE.opened;
    controls = (
      <Bar
        lead="back"
        leadLabel={backLabel}
        onLead={() => {
          setExpanded(false);
          setStage({ ...stage, opened: false });
        }}
        overPhoto={overMap}
      />
    );
    body = <OpenedOption option={chosen} budgetSeconds={budgetSeconds} timeZone={cityTime} />;
    foot =
      kept === null ? null : (
        <SaveAction
          state={saves[chosen.optionNumber]}
          onSave={() => void save(chosen.optionNumber)}
        />
      );
  } else if (stage.kind === 'options') {
    mapShare = expanded ? MAP_SHARE.expanded : MAP_SHARE.options;
    controls = <Bar lead="back" leadLabel={backLabel} onLead={toForm} overPhoto={overMap} />;
    body = (
      <OptionsList
        options={options}
        chosen={stage.chosen}
        budgetSeconds={budgetSeconds}
        checkedAt={stage.offer.checkedAt}
        timeZone={cityTime}
        more={stage.more}
        onChoose={(optionNumber) => {
          setStage({ ...stage, chosen: optionNumber });
        }}
      />
    );
    foot = (
      <OptionsFoot
        more={stage.more}
        onAnother={() => void another()}
        onOpen={() => {
          setStage({ ...stage, opened: true });
        }}
      />
    );
  } else if (stage.kind === 'infeasible') {
    controls = <Bar lead="back" leadLabel={backLabel} onLead={toForm} overPhoto={overMap} />;
    body = (
      <Infeasible
        reason={stage.reason}
        relaxations={stage.relaxations}
        budgetSeconds={budgetSeconds}
        startAt={stage.startAt}
        timeZone={cityTime}
        places={stage.places}
        onRelax={relax}
        onStartElsewhere={() => {
          toForm();
          startPicking('start', true);
        }}
        farFinish={farFinish}
        onFinishCloser={() => {
          toForm();
          startPicking('finish', true);
        }}
        onOtherTime={() => {
          toForm();
          setForm((held) =>
            held.when.kind === 'at'
              ? held
              : {
                  ...held,
                  when: { kind: 'at', startAt: roundUpTo(stage.startAt, DURATION_STEP_SECONDS) },
                },
          );
        }}
        onChangeRequest={toForm}
      />
    );
  } else if (stage.kind === 'nowhere') {
    controls = <Bar lead="back" leadLabel={backLabel} onLead={toForm} overPhoto={overMap} />;
    body = (
      <Nowhere
        end={stage.end}
        cityName={
          stage.cityId === null ? null : cityName(published, stage.cityId, translator.locale).name
        }
        onChooseCity={() => {
          toForm();
          setChoice('where');
        }}
        onPickAgain={(end) => {
          toForm();
          startPicking(end, true);
        }}
        onChangeRequest={toForm}
      />
    );
  } else if (stage.kind === 'offline') {
    controls = <Bar lead="back" leadLabel={backLabel} onLead={toForm} overPhoto={overMap} />;
    body = (
      <Offline
        onRetry={() => {
          if (sent !== null) void send(sent, form.where.kind === 'near-me');
        }}
        onChangeRequest={toForm}
      />
    );
  } else {
    controls = <Bar lead="back" leadLabel={backLabel} onLead={toForm} overPhoto={overMap} />;
    body = (
      <Refused
        code={stage.code}
        retryAfterSeconds={stage.retryAfterSeconds}
        onRetry={() => {
          if (sent !== null) void send(sent, form.where.kind === 'near-me');
        }}
        onChangeRequest={toForm}
      />
    );
  }

  const over =
    choice === 'where' ? (
      <WhereChoice
        where={form.where}
        cities={published}
        loading={cities.state === 'loading'}
        onChoose={(next) => {
          if (next.kind === 'near-me') {
            nearMe();
            return;
          }
          setChoice(null);
          setForm((held) => withWhere(held, next));
        }}
        onClose={() => {
          setChoice(null);
        }}
      />
    ) : choice === 'start' || choice === 'finish' ? (
      <EndChoice
        end={choice}
        form={form}
        onStart={(kind) => {
          if (kind === 'position') fromPosition('start');
          else startPicking('start');
        }}
        onFinish={(kind) => {
          if (kind === 'same') {
            setChoice(null);
            setForm((held) => ({ ...held, finish: { kind: 'same' } }));
          } else if (kind === 'position') fromPosition('finish');
          else startPicking('finish');
        }}
        onClose={() => {
          setChoice(null);
        }}
      />
    ) : choice === 'mode' ? (
      <TravelModeChoice
        form={form}
        onChoose={(travelMode) => {
          setChoice(null);
          setForm((held) => ({ ...held, travelMode }));
        }}
        onClose={() => {
          setChoice(null);
        }}
      />
    ) : undefined;

  return (
    <Frame
      map={map}
      controls={controls}
      mapShare={mapShare}
      // Drawn up, the sheet covers the map and the bar's keys stand over the map's last strip;
      // otherwise the strip holds the keys and, under them, the credit of the map.
      mapLeast={expanded ? 0 : barReach(theme) + creditReach(theme)}
      below={wide && !aside ? barRoom(theme.system) : 0}
      wide={wide}
      grabberLabel={t(expanded ? 'request.sheet.collapse' : 'request.sheet.expand')}
      onGrabber={() => {
        setExpanded((held) => !held);
      }}
      foot={foot}
      over={over}
      // A state of a few lines is a panel as tall as they are; the form and the options fill theirs.
      hug={picking !== null || (stage.kind !== 'form' && stage.kind !== 'options')}
    >
      {body}
    </Frame>
  );
}
