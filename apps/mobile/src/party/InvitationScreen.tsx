import {
  type InvitationRead,
  type PartyOptions,
  type PartyView,
  type Relaxation,
} from '@promenade/contracts';
import { translate } from '@promenade/i18n';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { planningApi, type PlanningApi } from '../api/planning';
import { partyApi, type PartyApi } from '../api/party';
import { useInterfaceLanguage } from '../i18n/InterfaceLanguage';
import { useTranslator } from '../i18n/LocaleProvider';
import { creditReach, MapView, type MapBounds, type MapSource } from '../map';
import { useProfile } from '../profile';
import { useRouteCollection, type RouteCollection } from '../routes/collection';
import { deviceSeconds, randomUuid } from '../routes/collection/ids';
import { firstVersionOfOption, type Making } from '../routes/collection/saved-route';
import { Frame } from '../routes/request/Frame';
import { useWide } from '../routes/request/layout';
import {
  boundsOfOption,
  mapRoutesOf,
  offerOf,
  shownOptions,
  type ShownOption,
} from '../routes/request/offered';
import { ReadingScroll } from '../routes/request/ReadingScroll';
import { distanceText, timeSpanText } from '../routes/request/say';
import { legTimeText } from '../routes/request/Timeline';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Bar, barReach, leadReach } from '../ui/layout/Bar';
import { MemberRow, Members } from '../ui/party/Members';
import { PartyOption } from '../ui/party/PartyOption';
import { Banner } from '../ui/states/Banner';
import { Skeleton } from '../ui/states/Skeleton';
import { StateView } from '../ui/states/StateView';
import { useTheme } from '../ui/theme/theme';
import { WebNav } from '../ui/web/WebNav';
import { namedPageTitle } from '../web/page-metadata';
import { useDocumentTitle } from '../web/use-document-title';
import {
  AnswerForm,
  answerOfDraft,
  type AnswerDraft,
  draftOfAnswer,
  draftOfProfile,
  emptyDraft,
  profileSaysSomething,
} from './AnswerForm';
import { invitationAddress, LinkSheet } from './LinkSheet';
import type { MemberTokens } from './member-tokens-type';
import { useMemberTokens } from './member-tokens';
import { useClientNow } from './use-client-now';
import { PartyHead } from './PartyHead';
import { optionWords } from './party-words';

/** The share of the height a phone leaves to the map above the sheet. */
const MAP_SHARE = { shown: 0.3, expanded: 0.08 } as const;
/** About a kilometre around the meeting point, before there is a Route to show. */
const AROUND_DEGREES = { longitude: 0.012, latitude: 0.007 } as const;

/** What the page shows: the Party, or why it shows none. */
export type InvitationPage =
  | { readonly state: 'loading' }
  | { readonly state: 'shown'; readonly party: PartyView }
  | { readonly state: 'replaced' }
  | { readonly state: 'unknown' }
  | { readonly state: 'offline' }
  | { readonly state: 'failed' };

/** What the server's read of an Invitation says to show. */
export function invitationPageOf(read: InvitationRead | null): InvitationPage {
  if (read === null) return { state: 'loading' };
  if (read.ok) return { state: 'shown', party: read.party };
  return read.code === 'party.invitation-replaced' ? { state: 'replaced' } : { state: 'unknown' };
}

/** An action of the page under way, or one that failed with the code it was refused by. */
type Doing =
  | { readonly state: 'idle' }
  | { readonly state: 'busy'; readonly what: 'answer' | 'plan' | 'offer' | 'vote' | 'choose' }
  | { readonly state: 'failed'; readonly code: string };

export interface InvitationScreenProps {
  readonly invitationToken: string;
  /** What the server read for the page it rendered: the Party as a visitor sees it; `null` where it read nothing. */
  readonly initial: InvitationRead | null;
  /** Opens a Route of the Organizer's collection: the one the Party agreed on. */
  readonly onOpenRoute: (routeId: string) => void;
  /** Leads to the application's own start: planning a Route of one's own. */
  readonly onStart: () => void;
  /** Leaves the page on a phone, which has no bar of the web. */
  readonly onBack: () => void;
  /** The link was replaced: the page moves to the new one, which is the Party's address now. */
  readonly onReplaced: (invitationToken: string) => void;
  /** Given by a test. */
  readonly api?: PartyApi;
  readonly planning?: PlanningApi;
  readonly collection?: RouteCollection | null;
  readonly tokens?: MemberTokens | null;
  readonly making?: Making;
  /** The clock of the device, in seconds; given by a test. */
  readonly now?: () => number;
}

const deviceMaking: Making = { newId: randomUuid, now: deviceSeconds };

/** The text of each relaxation the Organizer may choose, in words of the planning catalogue. */
function relaxationWords(
  t: ReturnType<typeof useTranslator>['t'],
  relaxation: Relaxation,
  clock: (seconds: number) => string,
  startAt: number,
): string | null {
  switch (relaxation.relax) {
    case 'time-budget':
      return t('planning.relax.time-budget', {
        minutes: Math.ceil(relaxation.addSeconds / 60),
      });
    case 'start-time':
      return t(
        relaxation.shiftSeconds > 0 ? 'planning.relax.start-later' : 'planning.relax.start-earlier',
        {
          time: clock(startAt + relaxation.shiftSeconds),
        },
      );
    case 'allow-inside':
      return t('planning.relax.allow-inside');
    case 'include-unknown-hours':
      return t('planning.relax.include-unknown-hours');
    case 'break':
      return t('planning.relax.break');
    // Only a member lifts their own Dealbreaker (§4.8, rules); a pinned Place a Party has none of.
    case 'dealbreaker':
    case 'pinned-place':
      return null;
  }
}

/**
 * The Invitation of a Party (`PTY-1…12`, §3.5; the approved `web-invitation`,
 * `party-answer`, `party-options`, `party-vote` and `party-outing`), at
 * `/i/<token>`, on the public web and in the application alike: one page
 * that follows the Party through its states.
 *
 * - Whoever opens the link answers the five questions, with no account; the
 *   answer is pre-filled from the Profile of the device where there is one,
 *   and the member token it gives is kept by the browser (`PTY-3`, `PTY-4`).
 * - A member who answered sees who else did, and can change their answer.
 * - The Organizer — known by their person — has the options planned for
 *   every member who answered, sees what each option gives whom, offers them
 *   to the Party, is offered a recalculation when an answer comes late, and
 *   chooses (`PTY-7…11`). The choice is saved in their collection first, as
 *   any offered option is, and then becomes the Route of the Outing.
 * - The members vote for and against each option offered; the choice shows
 *   to everyone once it is made. Until the real-time gateway, the page shows
 *   what the server holds when it is opened.
 */
export function InvitationScreen({
  invitationToken,
  initial,
  onOpenRoute,
  onStart,
  onBack,
  onReplaced,
  api = partyApi,
  planning = planningApi,
  collection,
  tokens,
  making = deviceMaking,
  now = deviceSeconds,
}: InvitationScreenProps) {
  const ofThisDevice = useRouteCollection();
  const kept = collection === undefined ? ofThisDevice : collection;
  const tokensOfDevice = useMemberTokens();
  const memberTokens = tokens === undefined ? tokensOfDevice : tokens;
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const web = theme.system === 'web';
  const wide = useWide() && web;
  const language = useInterfaceLanguage();
  const { profile, setUp, state: profileState } = useProfile();

  const [page, setPage] = useState<InvitationPage>(() => invitationPageOf(initial));
  const [asked, setAsked] = useState(0);
  const [memberToken, setMemberToken] = useState<string | null>(null);
  const [source, setSource] = useState<MapSource | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AnswerDraft | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  const [doing, setDoing] = useState<Doing>({ state: 'idle' });
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [sharing, setSharing] = useState(false);
  const clockNow = useClientNow(now);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Read in the browser: as the member this browser answered as, if it did, and as the
  // Organizer when the person of this device is one. A token the Party no longer knows is let go.
  const shownOutingId = page.state === 'shown' ? page.party.outingId : null;
  useEffect(() => {
    // On a phone whose database is still opening, the page is read as a visitor's; it is read
    // again with the member's token once the database is open.
    const abort = new AbortController();
    const stopped = () => abort.signal.aborted;
    void (async () => {
      let outingId = shownOutingId;
      if (outingId === null) {
        const first = await api.read(invitationToken, null, abort.signal);
        if (stopped()) return;
        if (first.kind !== 'ok') {
          setPage(pageOfRefusal(first));
          return;
        }
        outingId = first.data.outingId;
        setPage({ state: 'shown', party: first.data });
      }
      const held = memberTokens === null ? null : await memberTokens.get(outingId);
      if (stopped()) return;
      let answer = await api.read(invitationToken, held, abort.signal);
      if (stopped()) return;
      if (answer.kind === 'refused' && answer.code === 'party.member-unknown' && held !== null) {
        await memberTokens?.forget(outingId);
        answer = await api.read(invitationToken, null, abort.signal);
        if (stopped()) return;
        setMemberToken(null);
      } else if (answer.kind === 'ok') {
        setMemberToken(held);
      }
      if (answer.kind === 'ok') setPage({ state: 'shown', party: answer.data });
      else setPage(pageOfRefusal(answer));
    })();
    return () => {
      abort.abort();
    };
    // The page is read again on "Try again" and after an action that changed nothing it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, invitationToken, asked, memberTokens]);

  const party = page.state === 'shown' ? page.party : null;
  const cityId = party?.outing.cityId ?? null;
  useEffect(() => {
    if (cityId === null) return undefined;
    const abort = new AbortController();
    void planning.cityMap(cityId, abort.signal).then((answer) => {
      if (abort.signal.aborted || answer.kind !== 'ok') return;
      setSource({ archiveUrl: answer.data.archiveUrl, attribution: answer.data.attribution });
    });
    return () => {
      abort.abort();
    };
  }, [planning, cityId]);

  const options: PartyOptions | null = party?.options ?? null;
  const offer = useMemo(() => {
    if (options?.response.answer.outcome !== 'options') return null;
    return offerOf(options.response, options.response.answer.routes);
  }, [options]);
  const shown = useMemo(
    () => (offer === null ? [] : shownOptions(offer, translator.locale)),
    [offer, translator.locale],
  );
  const chosenNumber = party?.choice?.optionNumber ?? null;
  const looked = chosenNumber ?? selected;
  const lookedAt: ShownOption | undefined =
    shown.find((option) => option.optionNumber === looked) ?? shown[0];

  // The form: the answer given, else the Profile of this device.
  const fromProfile =
    party?.you?.answer == null && setUp === 'done' && profileSaysSomething(profile);
  const shownDraft: AnswerDraft =
    draft ??
    (party?.you?.answer != null
      ? draftOfAnswer(party.you.answer)
      : profileState === 'ready'
        ? draftOfProfile(profile)
        : emptyDraft);

  // ── Actions ───────────────────────────────────────────────────────────────

  const settle = (next: PartyView) => {
    if (!mounted.current) return;
    setPage({ state: 'shown', party: next });
    setDoing({ state: 'idle' });
  };
  const failed = (answer: { readonly kind: string; readonly code?: string }) => {
    if (!mounted.current) return;
    setDoing({
      state: 'failed',
      code: answer.kind === 'refused' && answer.code !== undefined ? answer.code : 'offline',
    });
  };

  const sendAnswer = async () => {
    if (party === null || doing.state === 'busy') return;
    const answer = answerOfDraft(shownDraft, translator.locale);
    if (answer.name === '') {
      setNameMissing(true);
      return;
    }
    setNameMissing(false);
    setDoing({ state: 'busy', what: 'answer' });
    const sent = await api.answer(invitationToken, memberToken, answer);
    if (sent.kind !== 'ok') {
      failed(sent);
      return;
    }
    await memberTokens?.put(sent.data.party.outingId, sent.data.memberToken).catch(() => undefined);
    if (!mounted.current) return;
    setMemberToken(sent.data.memberToken);
    setEditing(false);
    setDraft(null);
    settle(sent.data.party);
  };

  const plan = async () => {
    if (party === null || doing.state === 'busy') return;
    setDoing({ state: 'busy', what: 'plan' });
    const planned = await api.plan(party.outingId);
    if (planned.kind !== 'ok') {
      failed(planned);
      return;
    }
    setSelected(0);
    settle(planned.data);
  };

  const offerToParty = async () => {
    if (party === null || options === null || doing.state === 'busy') return;
    setDoing({ state: 'busy', what: 'offer' });
    const offered = await api.offer(party.outingId, options.requestId);
    if (offered.kind === 'ok') settle(offered.data);
    else failed(offered);
  };

  const vote = async (optionNumber: number, side: 'for' | 'against') => {
    if (party === null || options === null) return;
    const mine = party.you?.votes.find((one) => one.optionNumber === optionNumber)?.side;
    const cast = await api.vote(invitationToken, {
      memberToken,
      requestId: options.requestId,
      optionNumber,
      side: mine === side ? null : side,
    });
    if (cast.kind === 'ok') settle(cast.data);
    else failed(cast);
  };

  const choose = async () => {
    if (party === null || options === null || offer === null || kept === null) return;
    if (options.request === null || doing.state === 'busy') return;
    setDoing({ state: 'busy', what: 'choose' });
    const version = firstVersionOfOption(offer, looked, options.request, making);
    if (version === null) {
      failed({ kind: 'refused', code: 'party.option-unknown' });
      return;
    }
    try {
      // Saved first, as any offered option is: the Outing is a saved Route of the Organizer's.
      await kept.save(version);
    } catch {
      failed({ kind: 'refused', code: 'server.unexpected' });
      return;
    }
    const chosen = await api.choose(party.outingId, {
      requestId: options.requestId,
      optionNumber: looked,
      routeId: version.routeId,
      versionId: version.versionId,
    });
    if (chosen.kind === 'ok') settle(chosen.data);
    else failed(chosen);
  };

  // ── What the page shows ───────────────────────────────────────────────────

  const other = language.languages.find((one) => one.code !== language.locale);
  const controls = web ? (
    <View
      style={{
        position: 'absolute',
        top: space[12],
        right: space[12],
        ...(wide ? {} : { left: space[12] }),
        alignItems: 'flex-end',
      }}
    >
      <WebNav
        name={t('app.name')}
        languages={{
          current: t('language.short'),
          other: other === undefined ? '' : translate(other.code, 'language.short'),
        }}
        action={t('party.toApp')}
        {...(other === undefined
          ? {}
          : {
              onLanguage: () => {
                language.choose(other.code);
              },
            })}
        onAction={onStart}
      />
    </View>
  ) : (
    <Bar
      lead="back"
      leadLabel={t('options.back')}
      onLead={onBack}
      overPhoto={theme.system === 'android'}
    />
  );

  const meeting =
    party === null
      ? null
      : ([party.outing.meetingPoint.longitude, party.outing.meetingPoint.latitude] as const);
  const bounds: MapBounds | null =
    lookedAt !== undefined && (options?.offered === true || party?.viewer === 'organizer')
      ? boundsOfOption(lookedAt)
      : meeting === null
        ? null
        : [
            meeting[0] - AROUND_DEGREES.longitude,
            meeting[1] - AROUND_DEGREES.latitude,
            meeting[0] + AROUND_DEGREES.longitude,
            meeting[1] + AROUND_DEGREES.latitude,
          ];
  const map = (
    <MapView
      source={source}
      language={translator.locale}
      bounds={bounds}
      padding={{ top: barReach(theme), left: leadReach(theme) }}
      routes={
        lookedAt === undefined
          ? []
          : mapRoutesOf(shown, lookedAt.optionNumber, (leg) => legTimeText(t, leg))
      }
      start={meeting}
      finish={meeting}
      onStopPress={(routeId) => {
        const number = /^option-(\d+)$/.exec(routeId)?.[1];
        if (number !== undefined && chosenNumber === null) setSelected(Number(number));
      }}
      accessibilityLabel={t('map.label')}
    />
  );

  let title = t('party.loading');
  let body: ReactNode;
  let foot: ReactNode | undefined;

  if (party !== null) {
    title = t('party.title', { name: party.organizerName });
    const clock = (seconds: number) => translator.time(seconds * 1000, party.outing.timeZone);
    const answered = party.members.filter((member) => member.answered).length;
    const organizer = party.viewer === 'organizer';
    const youId = party.you?.memberId ?? null;
    const notice =
      doing.state === 'failed' ? (
        <View role="alert">
          <Banner
            icon={doing.code === 'offline' ? 'noNetwork' : 'alert'}
            lead={t(doing.code === 'offline' ? 'party.error.offline' : nameOfFailure(doing))}
            rest={
              doing.code === 'offline'
                ? t('party.error.offline.note')
                : translator.error(doing.code)
            }
            tone="stop"
          />
        </View>
      ) : null;

    const memberList = (languages: boolean) => (
      <View>
        <Txt
          type="label"
          tone="ink2"
          role="heading"
          aria-level={2}
          style={{ marginBottom: space[4] }}
        >
          {t('party.members')}
        </Txt>
        <Members label={t('party.members')}>
          {party.members.map((member, index) => {
            const role = t(
              member.role === 'organizer'
                ? 'party.member.organizer'
                : languages
                  ? 'party.outing.participant'
                  : 'party.member.answered',
            );
            return (
              <MemberRow
                key={member.memberId}
                first={index === 0}
                name={
                  member.memberId === youId
                    ? t('party.member.you', { name: member.name })
                    : member.name
                }
                note={
                  languages
                    ? t('party.outing.member', {
                        role,
                        language: translate(member.language, 'language.name'),
                      })
                    : role
                }
                is="ok"
              />
            );
          })}
        </Members>
      </View>
    );

    const optionCards = (voting: boolean) => (
      <View role="list" aria-label={t('party.vote.title')} style={{ gap: space[10] }}>
        {shown.map((option) => {
          const partyOption = options?.options.find(
            (one) => one.optionNumber === option.optionNumber,
          );
          if (partyOption === undefined) return null;
          const hasBreak = option.stops.some((stop) => stop.type === 'break');
          const words = optionWords(t, partyOption, party.members, hasBreak);
          const name = t(`planning.character.${option.character}`);
          const mine =
            party.you?.votes.find((one) => one.optionNumber === option.optionNumber)?.side ?? '';
          const isChosen = chosenNumber === option.optionNumber;
          return (
            <View role="listitem" key={option.optionNumber}>
              <PartyOption
                name={name}
                times={timeSpanText(
                  translator.locale,
                  option.startAt,
                  option.finishAt,
                  party.outing.timeZone,
                )}
                line={words.line}
                tags={words.tags}
                places={option.stops.map((stop) => ({ kind: stop.place?.kindId ?? 'break' }))}
                facts={t('options.facts', {
                  places: t('options.places', {
                    count: option.stops.filter((stop) => stop.type === 'place').length,
                  }),
                  distance: distanceText(translator, option.walkMeters ?? 0),
                })}
                chosen={isChosen}
                selected={chosenNumber === null && looked === option.optionNumber}
                {...(chosenNumber === null
                  ? {
                      onSelect: () => {
                        setSelected(option.optionNumber);
                      },
                    }
                  : {})}
                {...(voting
                  ? {
                      vote: {
                        mine,
                        for: partyOption.votesFor,
                        against: partyOption.votesAgainst,
                        labels: { for: t('party.vote.for'), against: t('party.vote.against') },
                        ...(party.state === 'deciding' && party.you !== null
                          ? {
                              onVote: (side: 'for' | 'against') => {
                                void vote(option.optionNumber, side);
                              },
                            }
                          : {}),
                      },
                    }
                  : {})}
              />
            </View>
          );
        })}
      </View>
    );

    const head = <PartyHead party={party} now={clockNow} />;

    if (party.viewer === 'visitor' || editing) {
      body = (
        <ReadingScroll
          label={title}
          contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}
        >
          {head}
          {notice}
          <AnswerForm
            draft={shownDraft}
            onChange={setDraft}
            fromProfile={fromProfile}
            nameMissing={nameMissing}
          />
        </ReadingScroll>
      );
      foot = (
        <View style={{ flex: 1, gap: space[8] }}>
          <Action
            icon="check"
            label={t(
              doing.state === 'busy' && doing.what === 'answer'
                ? 'party.answer.sending'
                : party.you?.answer != null
                  ? 'party.answer.save'
                  : 'party.answer.send',
            )}
            busy={doing.state === 'busy' && doing.what === 'answer'}
            onPress={() => void sendAnswer()}
          />
        </View>
      );
    } else if (options === null || (!options.offered && !organizer)) {
      // Gathering: the answers come in.
      body = (
        <ReadingScroll
          label={title}
          contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}
        >
          {head}
          {notice}
          {organizer ? (
            <View>
              <Txt type="bodyStrong">{t('party.gathering')}</Txt>
              <Txt type="label" tone="ink2">
                {t('party.gathering.note')}
              </Txt>
            </View>
          ) : (
            <Banner
              icon="check"
              lead={t(options === null ? 'party.answered' : 'party.options.waiting')}
              rest={t(options === null ? 'party.answered.note' : 'party.options.waiting.note')}
              tone="ok"
            />
          )}
          {memberList(false)}
        </ReadingScroll>
      );
      foot = organizer ? (
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space[8] }}>
          <View style={{ flexGrow: 1, flexBasis: 160 }}>
            <Action
              kind="second"
              icon="people"
              label={t('party.invite')}
              onPress={() => {
                setSharing(true);
              }}
            />
          </View>
          <View style={{ flexGrow: 2, flexBasis: 220 }}>
            <Action
              icon="route"
              label={t(
                doing.state === 'busy' && doing.what === 'plan' ? 'party.planning' : 'party.plan',
              )}
              value={t('party.plan.for', { count: answered })}
              busy={doing.state === 'busy' && doing.what === 'plan'}
              onPress={() => void plan()}
            />
          </View>
        </View>
      ) : (
        <Action
          kind="second"
          icon="edit"
          label={t('party.answer.change')}
          onPress={() => {
            setDraft(null);
            setEditing(true);
          }}
        />
      );
    } else if (options.response.answer.outcome !== 'options') {
      // Nothing fits everyone: what blocks, without naming whose, and what would help (`PTY-9`).
      const infeasible = options.response.answer;
      const blocking =
        infeasible.outcome === 'infeasible'
          ? infeasible.relaxations.find((one) => one.relax === 'dealbreaker')
          : undefined;
      const ways =
        infeasible.outcome === 'infeasible'
          ? infeasible.relaxations.flatMap((one) => {
              const words = relaxationWords(t, one, clock, party.outing.startAt);
              return words === null ? [] : [words];
            })
          : [];
      body = (
        <ReadingScroll
          label={title}
          contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}
        >
          {head}
          {notice}
          <Banner
            icon="alert"
            lead={t('party.nothing')}
            rest={[
              ...(blocking?.relax === 'dealbreaker'
                ? [
                    t('party.nothing.dealbreaker', {
                      dealbreaker: t(`dealbreaker.${blocking.dealbreaker}`),
                    }),
                  ]
                : []),
              ...(ways.length > 0 ? [t('party.nothing.relax', { ways: ways.join(', ') })] : []),
              t('party.nothing.note'),
            ].join(' ')}
            tone="warn"
          />
          {memberList(false)}
        </ReadingScroll>
      );
      foot = organizer ? (
        <Action
          icon="reload"
          label={t('party.options.recalculate')}
          busy={doing.state === 'busy' && doing.what === 'plan'}
          onPress={() => void plan()}
        />
      ) : undefined;
    } else if (!options.offered) {
      // The Organizer's look at the options planned, before the Party sees them (`party-options`).
      body = (
        <ReadingScroll
          label={title}
          contentContainerStyle={{ gap: space[12], paddingBottom: space[16] }}
        >
          <Txt type="caption" tone="ink2">
            {t('party.options.kicker', { members: party.members.length, answered })}
          </Txt>
          <Txt type="title" role="heading" aria-level={1}>
            {title}
          </Txt>
          {notice}
          {options.late ? (
            <Banner
              icon="people"
              lead={t('party.options.late')}
              rest={t('party.options.late.note')}
              tone="warn"
            />
          ) : (
            <Banner
              icon="check"
              lead={t('party.options.safe')}
              rest={t('party.options.safe.note')}
              tone="ok"
            />
          )}
          {optionCards(false)}
        </ReadingScroll>
      );
      foot = options.late ? (
        <Action
          icon="reload"
          label={t('party.options.recalculate')}
          busy={doing.state === 'busy' && doing.what === 'plan'}
          onPress={() => void plan()}
        />
      ) : (
        <Action
          icon="people"
          label={t('party.options.offer')}
          busy={doing.state === 'busy' && doing.what === 'offer'}
          onPress={() => void offerToParty()}
        />
      );
    } else if (party.choice === null) {
      // The Party votes (`party-vote`); the Organizer chooses.
      body = (
        <ReadingScroll
          label={title}
          contentContainerStyle={{ gap: space[12], paddingBottom: space[16] }}
        >
          <View>
            <Txt type="title" role="heading" aria-level={1}>
              {t('party.vote.title')}
            </Txt>
            <Txt type="label" tone="ink2">
              {t('party.vote.note')}
            </Txt>
          </View>
          {notice}
          {organizer && options.late ? (
            <Banner
              icon="people"
              lead={t('party.options.late')}
              rest={t('party.options.late.note')}
              tone="warn"
            />
          ) : null}
          {optionCards(true)}
        </ReadingScroll>
      );
      foot = organizer ? (
        options.late ? (
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space[8] }}>
            <View style={{ flexGrow: 1, flexBasis: 160 }}>
              <Action
                kind="second"
                icon="reload"
                label={t('party.options.recalculate')}
                busy={doing.state === 'busy' && doing.what === 'plan'}
                onPress={() => void plan()}
              />
            </View>
            <View style={{ flexGrow: 2, flexBasis: 220 }}>
              <Action
                icon="check"
                label={t(
                  doing.state === 'busy' && doing.what === 'choose'
                    ? 'party.vote.choosing'
                    : 'party.vote.choose',
                )}
                busy={doing.state === 'busy' && doing.what === 'choose'}
                disabled={kept === null}
                onPress={() => void choose()}
              />
            </View>
          </View>
        ) : (
          <Action
            icon="check"
            label={t(
              doing.state === 'busy' && doing.what === 'choose'
                ? 'party.vote.choosing'
                : 'party.vote.choose',
            )}
            busy={doing.state === 'busy' && doing.what === 'choose'}
            disabled={kept === null}
            onPress={() => void choose()}
          />
        )
      ) : undefined;
    } else {
      // Agreed (`party-vote`, chosen; `party-outing` for the Organizer).
      const choice = party.choice;
      body = (
        <ReadingScroll
          label={title}
          contentContainerStyle={{ gap: space[12], paddingBottom: space[16] }}
        >
          <View>
            <Txt type="title" role="heading" aria-level={1}>
              {t(organizer ? 'party.outing.title' : 'party.vote.title')}
            </Txt>
            {organizer ? (
              <Txt type="label" tone="ink2">
                {t('party.outing.note')}
              </Txt>
            ) : null}
          </View>
          <Banner
            icon="check"
            lead={t('party.chosen')}
            rest={t('party.chosen.note', {
              name: party.organizerName,
              number: choice.optionNumber + 1,
            })}
            tone="ok"
          />
          {optionCards(true)}
          {organizer ? memberList(true) : null}
        </ReadingScroll>
      );
      foot = organizer ? (
        <Action
          icon="route"
          label={t('party.outing.open')}
          onPress={() => {
            onOpenRoute(choice.routeId);
          }}
        />
      ) : undefined;
    }
  } else if (page.state === 'loading') {
    body = (
      <View aria-busy>
        <StateView icon="people" title={t('party.loading')}>
          <Skeleton />
        </StateView>
      </View>
    );
  } else {
    const [icon, heading, note] =
      page.state === 'replaced'
        ? (['link', 'party.error.replaced', 'party.error.replaced.note'] as const)
        : page.state === 'unknown'
          ? (['link', 'party.error.unknown', 'party.error.unknown.note'] as const)
          : page.state === 'offline'
            ? (['noNetwork', 'party.error.offline', 'party.error.offline.note'] as const)
            : (['alert', 'party.error.failed', 'party.error.failed.note'] as const);
    title = t(heading);
    const retry = page.state === 'offline' || page.state === 'failed';
    body = (
      <StateView
        icon={icon}
        title={t(heading)}
        text={t(note)}
        {...(page.state === 'failed' ? { tone: 'error' as const } : {})}
        actions={
          retry ? (
            <Action
              icon="reload"
              label={t('party.retry')}
              onPress={() => {
                setPage({ state: 'loading' });
                setAsked((held) => held + 1);
              }}
            />
          ) : (
            <Action icon="plus" label={t('party.toApp')} onPress={onStart} />
          )
        }
      />
    );
  }

  const over =
    sharing && party !== null ? (
      <LinkSheet
        party={party}
        address={invitationAddress(party.invitationToken)}
        api={api}
        onReplaced={(next) => {
          setPage({ state: 'shown', party: next });
          onReplaced(next.invitationToken);
        }}
        onClose={() => {
          setSharing(false);
        }}
      />
    ) : undefined;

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
        hug={party === null}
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

/** The heading of a failed action: what did not happen. */
function nameOfFailure(doing: {
  readonly code: string;
}): 'party.answer.failed' | 'party.vote.failed' | 'party.action.failed' {
  if (doing.code === 'party.full' || doing.code === 'request.too-many')
    return 'party.answer.failed';
  if (doing.code === 'party.not-deciding' || doing.code === 'party.options-changed')
    return 'party.vote.failed';
  return 'party.action.failed';
}

/** The page a refused or failed read leads to. */
function pageOfRefusal(answer: {
  readonly kind: 'refused' | 'unreachable';
  readonly code?: string;
}): InvitationPage {
  if (answer.kind === 'unreachable') return { state: 'offline' };
  if (answer.code === 'party.invitation-replaced') return { state: 'replaced' };
  if (answer.code === 'party.invitation-unknown') return { state: 'unknown' };
  return { state: 'failed' };
}

/** The title of the browser's tab, as a part of the tree: a hook may not follow the early states. */
function DocumentTitle({ title }: { readonly title: string }) {
  useDocumentTitle(title);
  return null;
}
