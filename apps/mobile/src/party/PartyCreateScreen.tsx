import {
  type CityListing,
  type CreatedOuting,
  MAX_MEMBER_NAME,
  type OutingMode,
} from '@promenade/contracts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { planningApi, type PlanningApi } from '../api/planning';
import { partyApi, type PartyApi } from '../api/party';
import { useTranslator } from '../i18n/LocaleProvider';
import { ensureGuest } from '../identity';
import { creditReach, MapView, type MapPosition, type MapSource } from '../map';
import { useProfile } from '../profile';
import { deviceSeconds } from '../routes/collection/ids';
import {
  instantOf,
  roundUpTo,
  sameTimeAfterDays,
  SECONDS_PER_DAY,
  wallClockAt,
} from '../routes/request/city-clock';
import { FadingScroll } from '../routes/request/FadingScroll';
import { Frame } from '../routes/request/Frame';
import { boundaryHolds, boundsOfBoundary, isPublished } from '../routes/request/geometry';
import { useWide } from '../routes/request/layout';
import { DURATION_STEP_SECONDS, steppedDuration } from '../routes/request/request-form';
import { widestValues } from '../routes/request/RequestBody';
import { dayText, durationText } from '../routes/request/say';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Field } from '../ui/controls/Field';
import { Segments } from '../ui/controls/Segments';
import { Stepper } from '../ui/controls/Stepper';
import { Bar, barReach, leadReach } from '../ui/layout/Bar';
import { SheetHead } from '../ui/layout/SheetHead';
import { SettingRow } from '../ui/lists/Settings';
import { Banner } from '../ui/states/Banner';
import { Skeleton } from '../ui/states/Skeleton';
import { StateView } from '../ui/states/StateView';
import { useTheme } from '../ui/theme/theme';
import { namedPageTitle } from '../web/page-metadata';
import { useDocumentTitle } from '../web/use-document-title';
import { answerOfDraft, draftOfProfile } from './AnswerForm';
import { invitationAddress, LinkSheet } from './LinkSheet';
import { useMemberTokens } from './member-tokens';
import { useClientNow } from './use-client-now';
import type { MemberTokens } from './member-tokens-type';

/** The share of the height a phone leaves to the map above the sheet. */
const MAP_SHARE = { shown: 0.34, expanded: 0.12 } as const;
/** The length a walk with friends starts at: three hours, as the approved drawing has it. */
const FIRST_DURATION = 3 * 3600;
/** The hour of the day a walk is first proposed at, by the city's clock: the early afternoon. */
const FIRST_HOUR = 14;
/** How far ahead a walk can be planned: a fortnight, the horizon of a city's hours (ADR-0029). */
const FARTHEST_DAYS = 13;

type Cities =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly city: CityListing }
  | { readonly state: 'none' }
  | { readonly state: 'offline' };

/** What stands in the way of creating, said in the band at the top of the form. */
type Problem = 'no-name' | 'no-point' | 'offline' | 'no-guest' | { readonly code: string };

/** Tomorrow at two in the afternoon by the city's clock: a sensible first value (ui-rules 5.5). */
export function firstStartAt(now: number, timeZone: string): number {
  const wall = wallClockAt(now, timeZone);
  const today = instantOf({ ...wall, hour: FIRST_HOUR, minute: 0 }, timeZone);
  return sameTimeAfterDays(today, timeZone, 1);
}

export interface PartyCreateScreenProps {
  /** Leaves the screen. */
  readonly onBack: () => void;
  /** The Invitation was made and looked at: its page. */
  readonly onCreated: (invitationToken: string) => void;
  /** Given by a test. */
  readonly api?: PartyApi;
  readonly planning?: PlanningApi;
  readonly tokens?: MemberTokens | null;
  readonly ensure?: () => Promise<string>;
  readonly now?: () => number;
}

/**
 * Creating an Outing with a Party (`PTY-2`; the approved `party-create`,
 * `usual` and `link`): the Organizer sets the day and the time — the opening
 * hours of Places depend on them (§4.8, rules) —, picks where the Party
 * meets on the map, the length of the walk and its mode; the rest the Party
 * says itself. The Organizer's own answer is their Profile, and their name.
 * Creating makes the Guest of this device first: the Outing is the first
 * thing of theirs the server remembers. The Invitation is then ready to send.
 */
export function PartyCreateScreen({
  onBack,
  onCreated,
  api = partyApi,
  planning = planningApi,
  tokens,
  ensure = ensureGuest,
  now = deviceSeconds,
}: PartyCreateScreenProps) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const wide = useWide() && theme.system === 'web';
  const { profile } = useProfile();
  const tokensOfDevice = useMemberTokens();
  const memberTokens = tokens === undefined ? tokensOfDevice : tokens;
  const widest = useMemo(() => widestValues(translator), [translator]);

  const [cities, setCities] = useState<Cities>({ state: 'loading' });
  const [asked, setAsked] = useState(0);
  const [source, setSource] = useState<MapSource | null>(null);
  const [name, setName] = useState('');
  const [point, setPoint] = useState<MapPosition | null>(null);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [duration, setDuration] = useState(FIRST_DURATION);
  const [mode, setMode] = useState<OutingMode>('guided');
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [created, setCreated] = useState<CreatedOuting | null>(null);
  const [expanded, setExpanded] = useState(false);
  const clockNow = useClientNow(now);
  const mounted = useRef(true);
  const isMounted = () => mounted.current;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    void planning.cities(abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.kind !== 'ok') {
        setCities({ state: 'offline' });
        return;
      }
      const city = answer.data.cities.find(isPublished);
      setCities(city === undefined ? { state: 'none' } : { state: 'ready', city });
    });
    return () => {
      abort.abort();
    };
  }, [planning, asked]);

  const city = cities.state === 'ready' ? cities.city : null;
  const timeZone = city?.timeZone ?? 'UTC';
  useEffect(() => {
    if (city === null) return undefined;
    const abort = new AbortController();
    void planning.cityMap(city.cityId, abort.signal).then((answer) => {
      if (abort.signal.aborted || answer.kind !== 'ok') return;
      setSource({ archiveUrl: answer.data.archiveUrl, attribution: answer.data.attribution });
    });
    return () => {
      abort.abort();
    };
  }, [planning, city]);

  // The first time is set once the city's clock is known, in the browser only.
  const shownStartAt =
    startAt ?? (clockNow === null || city === null ? null : firstStartAt(clockNow, timeZone));

  const create = async () => {
    if (city === null || shownStartAt === null || creating) return;
    if (name.trim() === '') {
      setProblem('no-name');
      return;
    }
    if (point === null) {
      setProblem('no-point');
      return;
    }
    setProblem(null);
    setCreating(true);
    try {
      await ensure();
    } catch {
      if (mounted.current) {
        setCreating(false);
        setProblem('no-guest');
      }
      return;
    }
    const answer = await api.create({
      outing: {
        cityId: city.cityId,
        startAt: shownStartAt,
        durationSeconds: duration,
        meetingPoint: { longitude: point[0], latitude: point[1] },
        meetingPointName: null,
        mode,
        travelMode: 'foot',
      },
      organizer: answerOfDraft({ ...draftOfProfile(profile), name }, translator.locale),
    });
    if (!isMounted()) return;
    setCreating(false);
    if (answer.kind !== 'ok') {
      setProblem(answer.kind === 'unreachable' ? 'offline' : { code: answer.code });
      return;
    }
    await memberTokens
      ?.put(answer.data.party.outingId, answer.data.memberToken)
      .catch(() => undefined);
    if (isMounted()) setCreated(answer.data);
  };

  // ── What the screen shows ─────────────────────────────────────────────────

  const title = t('party.create.title');
  const bounds = city === null ? null : boundsOfBoundary(city.boundary);
  const map = (
    <MapView
      source={source}
      language={translator.locale}
      bounds={bounds}
      padding={{ top: barReach(theme), left: leadReach(theme) }}
      area={city?.boundary.coordinates ?? null}
      start={point}
      onPick={(position) => {
        if (city === null || !boundaryHolds(city.boundary, position)) return;
        setPoint(position);
        if (problem === 'no-point') setProblem(null);
      }}
      pickKeys={t('party.create.meeting.pick')}
      accessibilityLabel={t('map.label')}
    />
  );
  const controls = (
    <Bar
      lead="back"
      leadLabel={t('options.back')}
      onLead={onBack}
      overPhoto={theme.system === 'android'}
    />
  );

  const startStep = (next: number) => {
    if (clockNow === null) return undefined;
    return next < clockNow || next > clockNow + FARTHEST_DAYS * SECONDS_PER_DAY
      ? undefined
      : () => {
          setStartAt(next);
        };
  };
  const durationStep = (steps: number) => {
    const next = steppedDuration(duration, steps);
    return next === duration
      ? undefined
      : () => {
          setDuration(next);
        };
  };

  let notice: ReactNode = null;
  if (problem !== null) {
    const [lead, rest]: readonly [string, string] =
      problem === 'no-name'
        ? [t('party.create.noName'), t('party.create.noName.note')]
        : problem === 'no-point'
          ? [t('party.create.noPoint'), t('party.create.noPoint.note')]
          : problem === 'offline'
            ? [t('party.create.failed'), t('party.create.offline.note')]
            : problem === 'no-guest'
              ? [t('party.create.failed'), t('party.create.noGuest.note')]
              : [t('party.create.failed'), translator.error(problem.code)];
    notice = (
      <View role="alert">
        <Banner
          icon={problem === 'no-point' ? 'pin' : 'alert'}
          lead={lead}
          rest={rest}
          tone="stop"
        />
      </View>
    );
  }

  let body: ReactNode;
  let foot: ReactNode | undefined;
  if (cities.state === 'loading') {
    body = (
      <View aria-busy>
        <StateView icon="people" title={t('request.where.loading')}>
          <Skeleton />
        </StateView>
      </View>
    );
  } else if (cities.state === 'none' || cities.state === 'offline') {
    body = (
      <StateView
        icon={cities.state === 'none' ? 'map' : 'noNetwork'}
        title={t(cities.state === 'none' ? 'request.where.none' : 'party.error.offline')}
        text={t(cities.state === 'none' ? 'request.where.none.note' : 'party.create.offline.note')}
        actions={
          <Action
            icon="reload"
            label={t('party.retry')}
            onPress={() => {
              setCities({ state: 'loading' });
              setAsked((held) => held + 1);
            }}
          />
        }
      />
    );
  } else {
    body = (
      <FadingScroll contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}>
        <SheetHead title={title} note={t('party.create.note')} />
        {notice}
        <Field
          name={t('party.create.name')}
          value={name}
          hint={t('party.create.name.hint')}
          wrong={problem === 'no-name'}
          onChangeText={(value) => {
            setName(value.slice(0, MAX_MEMBER_NAME));
            if (problem === 'no-name') setProblem(null);
          }}
        />
        <View
          style={
            theme.system === 'android'
              ? {}
              : {
                  borderRadius: theme.radius.card,
                  backgroundColor: theme.color.surface2,
                  overflow: 'hidden',
                }
          }
        >
          <SettingRow
            first
            icon="pin"
            label={t('party.create.meeting')}
            value={t(point === null ? 'party.create.meeting.pick' : 'party.create.meeting.picked')}
          />
          <SettingRow
            icon="walk"
            label={t('request.travelMode')}
            value={t('request.travelMode.foot')}
          />
        </View>
        {shownStartAt === null ? null : (
          <>
            <Stepper
              name={t('party.create.day')}
              note={translator.date(shownStartAt * 1000, timeZone)}
              value={dayText(translator, shownStartAt, timeZone, clockNow)}
              less={t('request.when.dayBefore')}
              more={t('request.when.dayAfter')}
              widest={widest}
              onLess={startStep(sameTimeAfterDays(shownStartAt, timeZone, -1))}
              onMore={startStep(sameTimeAfterDays(shownStartAt, timeZone, 1))}
            />
            <Stepper
              name={t('party.create.time')}
              note={t('request.when.time.note')}
              value={translator.time(shownStartAt * 1000, timeZone)}
              less={t('request.when.earlier')}
              more={t('request.when.later15')}
              widest={widest}
              onLess={startStep(
                roundUpTo(shownStartAt, DURATION_STEP_SECONDS) - DURATION_STEP_SECONDS,
              )}
              onMore={startStep(
                roundUpTo(shownStartAt, DURATION_STEP_SECONDS) + DURATION_STEP_SECONDS,
              )}
            />
          </>
        )}
        <Stepper
          name={t('request.duration')}
          note={t('request.duration.note')}
          value={durationText(t, duration)}
          less={t('request.duration.less')}
          more={t('request.duration.more')}
          widest={widest}
          onLess={durationStep(-1)}
          onMore={durationStep(1)}
        />
        <View style={{ gap: space[8] }}>
          <Txt type="body">{t('party.create.mode')}</Txt>
          <Segments
            name={t('party.create.mode')}
            items={[
              { label: t('party.create.mode.guided'), icon: 'speaker' },
              { label: t('party.create.mode.quiet'), icon: 'quiet' },
            ]}
            chosen={mode === 'guided' ? 0 : 1}
            onChoose={(index) => {
              setMode(index === 0 ? 'guided' : 'quiet');
            }}
          />
        </View>
        <Txt type="caption" tone="ink2">
          {t('party.create.limit')}
        </Txt>
      </FadingScroll>
    );
    foot = (
      <Action
        icon="people"
        label={t(creating ? 'party.create.creating' : 'party.create.action')}
        busy={creating}
        onPress={() => void create()}
      />
    );
  }

  const over =
    created === null ? undefined : (
      <LinkSheet
        party={created.party}
        address={invitationAddress(created.party.invitationToken)}
        api={api}
        onReplaced={(party) => {
          setCreated({ ...created, party });
        }}
        onOpen={() => {
          onCreated(created.party.invitationToken);
        }}
        onClose={() => {
          onCreated(created.party.invitationToken);
        }}
      />
    );

  return (
    <>
      <DocumentTitle title={namedPageTitle(t, title)} />
      <Frame
        map={map}
        controls={controls}
        mapShare={expanded ? MAP_SHARE.expanded : MAP_SHARE.shown}
        mapLeast={expanded ? 0 : barReach(theme) + creditReach(theme)}
        below={0}
        wide={wide}
        hug={cities.state !== 'ready'}
        grabberLabel={t(expanded ? 'request.sheet.collapse' : 'request.sheet.expand')}
        onGrabber={() => {
          setExpanded((held) => !held);
        }}
        foot={foot}
        over={over}
      >
        <View role="main" aria-label={title} style={{ flex: 1, minHeight: 0 }}>
          {body}
        </View>
      </Frame>
    </>
  );
}

/** The title of the browser's tab, as a part of the tree. */
function DocumentTitle({ title }: { readonly title: string }) {
  useDocumentTitle(title);
  return null;
}
