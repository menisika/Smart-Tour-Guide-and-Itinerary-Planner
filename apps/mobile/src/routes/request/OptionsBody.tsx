import type { InfeasibleReason, Relaxation, RoutePlace } from '@promenade/contracts';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Action } from '../../ui/controls/Action';
import type { IconName } from '../../ui/icons.generated';
import { SheetHead } from '../../ui/layout/SheetHead';
import { Figures } from '../../ui/route/Figures';
import { creditsOnce, PhotoCredits } from '../../ui/route/PhotoCredits';
import { Variant, Variants } from '../../ui/route/Variants';
import { Verdict } from '../../ui/sheets/Verdict';
import { Banner } from '../../ui/states/Banner';
import { Skeleton } from '../../ui/states/Skeleton';
import { StateView } from '../../ui/states/StateView';
import { Steps } from '../../ui/states/Steps';
import { useTheme } from '../../ui/theme/theme';
import { SECONDS_PER_MINUTE } from './city-clock';
import type { More, OutsideEnd } from './flow';
import { nameOf, type ShownOption, type ShownStop } from './offered';
import { relaxedDuration } from './request-form';
import { QuietAction } from './QuietAction';
import { ReadingScroll } from './ReadingScroll';
import { durationText, spareSeconds, timeSpanText, walkText } from './say';
import { creditsOfStops, photoOfStop } from './stop-photos';
import { Timeline } from './Timeline';

/**
 * What the sheet holds once a request is sent: the Routes offered with
 * "another option" (`RTE-7`), one of them opened with the reason and the
 * warnings of every stop (`RTE-9`, `RTE-13`), and each state in which there
 * is nothing to offer — with its own message and what can be done about it
 * (`RTE-10`; the edge cases of specification §4.5).
 */

/** The clock time of an instant in the city, "14:00". */
function clock(translator: Translator, epochSeconds: number, timeZone: string): string {
  return translator.time(epochSeconds * 1000, timeZone);
}

/** When to try again, for an answer that says so (`request.too-many`). */
function retryText(t: Translator['t'], retryAfterSeconds: number | null): string | null {
  if (retryAfterSeconds === null) return null;
  return retryAfterSeconds < SECONDS_PER_MINUTE
    ? t('options.retryIn.seconds', { seconds: retryAfterSeconds })
    : t('options.retryIn.minutes', { minutes: Math.ceil(retryAfterSeconds / SECONDS_PER_MINUTE) });
}

/** What a person reads for a refusal of the API: the message of its code, and when to try again. */
export function refusalText(
  translator: Translator,
  code: string,
  retryAfterSeconds: number | null,
): string {
  const retry = retryText(translator.t, retryAfterSeconds);
  return retry === null ? translator.error(code) : `${translator.error(code)} ${retry}`;
}

// ── The Routes offered ──────────────────────────────────────────────────────

function timesText(translator: Translator, option: ShownOption, timeZone: string): string {
  return timeSpanText(translator.locale, option.startAt, option.finishAt, timeZone);
}

function reserveText(t: Translator['t'], option: ShownOption, budgetSeconds: number): string {
  return t('options.reserve', {
    duration: durationText(t, spareSeconds(option.startAt, option.finishAt, budgetSeconds)),
  });
}

export interface OptionsListProps {
  readonly options: readonly ShownOption[];
  readonly chosen: number;
  /** The time the person said they have: what "to spare" is counted from. */
  readonly budgetSeconds: number;
  /** When the Places were last re-checked (`RTE-12`). */
  readonly checkedAt: number;
  readonly timeZone: string;
  readonly more: More;
  readonly onChoose: (optionNumber: number) => void;
}

/** The Routes offered, as one choice: each with its character, its times and its measures. */
export function OptionsList({
  options,
  chosen,
  budgetSeconds,
  checkedAt,
  timeZone,
  more,
  onChoose,
}: OptionsListProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();

  return (
    <>
      <Txt type="label" tone="ink2" style={{ marginBottom: space[8] }}>
        {t('options.kicker', {
          count: options.length,
          time: clock(translator, checkedAt, timeZone),
        })}
      </Txt>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: space[8], paddingBottom: space[16] }}
        showsVerticalScrollIndicator={false}
      >
        <Variants label={t('options.name')}>
          {options.map((option) => (
            <Variant
              key={option.optionNumber}
              name={t(`planning.character.${option.character}`)}
              why={t(`options.character.${option.character}`)}
              times={timesText(translator, option, timeZone)}
              facts={t('options.facts', {
                places: t('options.places', { count: option.stops.length }),
                distance: walkText(translator, option),
              })}
              reserve={reserveText(t, option, budgetSeconds)}
              places={option.stops.map((stop) => {
                const photo = photoOfStop(stop);
                return {
                  kind: kindOf(stop),
                  photo: photo === undefined ? undefined : { uri: photo.url },
                };
              })}
              chosen={option.optionNumber === chosen}
              onPress={() => {
                onChoose(option.optionNumber);
              }}
            />
          ))}
        </Variants>
        <PhotoCredits
          label={t('routes.photos.credits')}
          credits={creditsOnce(options.flatMap((option) => creditsOfStops(option.stops)))}
        />
        {more.kind === 'none' ? (
          <Txt type="caption" tone="ink2" role="status">
            {t('planning.no-further-option')}
          </Txt>
        ) : null}
        {more.kind === 'offline' ? (
          <Banner
            icon="noNetwork"
            lead={t('options.another.failed')}
            rest={t('options.offline.note')}
            tone="warn"
          />
        ) : null}
        {more.kind === 'refused' ? (
          <Banner
            icon="warning"
            lead={t('options.another.failed')}
            rest={refusalText(translator, more.code, more.retryAfterSeconds)}
            tone="warn"
          />
        ) : null}
      </ScrollView>
    </>
  );
}

/** The two actions under the Routes offered: another option, and opening the one looked at. */
export function OptionsFoot({
  more,
  onAnother,
  onOpen,
}: {
  readonly more: More;
  readonly onAnother: () => void;
  readonly onOpen: () => void;
}) {
  const { t } = useTranslator();
  const asking = more.kind === 'asking';
  // Once no other option is left, the key promises no calculation: the line above says why.
  const none = more.kind === 'none';
  return (
    <>
      <Action
        kind="second"
        icon="reload"
        label={t(asking ? 'options.another.busy' : 'options.another')}
        {...(none ? {} : { value: t('options.another.note') })}
        busy={asking}
        disabled={none}
        onPress={onAnother}
      />
      <Action label={t('options.open')} onPress={onOpen} />
    </>
  );
}

// ── One option, opened ──────────────────────────────────────────────────────

/** The kind of the Place of a stop, for its sign; a Break is taken over a cup. */
function kindOf(stop: ShownStop): string {
  return stop.type === 'break' ? 'cup' : (stop.place?.kindId ?? 'building');
}

/**
 * One of the Routes offered, opened, as the approved screen `route--list`
 * draws it: its character, when it leaves and when it ends, its walk, that it
 * fits the time the person has, and the Route itself from the start to the
 * finish — each stop at its time with why it is here and what it warns
 * about, and the walk of every leg between them.
 */
export function OpenedOption({
  option,
  budgetSeconds,
  timeZone,
  returns,
}: {
  readonly option: ShownOption;
  readonly budgetSeconds: number;
  readonly timeZone: string;
  /** Whether the start and the finish of the request are one point (`sameEnd`). */
  readonly returns: boolean;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  // A round trip comes back; a walk to somewhere else ends there.
  const finishWord = t(returns ? 'options.return' : 'options.finish');

  return (
    <>
      <SheetHead
        title={t(`planning.character.${option.character}`)}
        note={t(`options.character.${option.character}`)}
      />
      <ReadingScroll
        label={t(`planning.character.${option.character}`)}
        contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}
      >
        <Figures
          items={[
            { label: t('options.leave'), value: clock(translator, option.startAt, timeZone) },
            { label: finishWord, value: clock(translator, option.finishAt, timeZone) },
            { label: t('options.walk'), value: walkText(translator, option) },
          ]}
        />
        <Verdict
          kind="ok"
          lead={t('options.fits', { duration: durationText(t, budgetSeconds) })}
          rest={reserveText(t, option, budgetSeconds)}
        />
        <Timeline
          label={t('options.stops')}
          option={option}
          timeZone={timeZone}
          startWord={t('map.terminus.start')}
          finishWord={finishWord}
        />
      </ReadingScroll>
    </>
  );
}

// ── Nothing to offer ────────────────────────────────────────────────────────

/** A state fills the sheet and may be taller than it. */
function InSheet({ children }: { readonly children: ReactNode }) {
  return (
    <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

/** The request is sent: the Routes are being built and checked. */
export function Building() {
  const { t } = useTranslator();
  return (
    <ReadingScroll label={t('options.building')}>
      <StateView icon="route" title={t('options.building')} text={t('options.building.note')}>
        <Steps labels={[t('options.building.choosing'), t('options.building.checking')]} now={0} />
        <Skeleton />
      </StateView>
    </ReadingScroll>
  );
}

const REASON_ICONS: Record<InfeasibleReason, IconName> = {
  'no-path': 'route',
  'budget-below-travel': 'timer',
  'all-closed': 'clock',
  'pinned-do-not-fit': 'tack',
  'nothing-fits': 'timer',
};

const RELAXATION_ICONS: Record<Relaxation['relax'], IconName> = {
  'time-budget': 'plus',
  'start-time': 'clock',
  'allow-inside': 'door',
  'include-unknown-hours': 'question',
  dealbreaker: 'shield',
  'pinned-place': 'tack',
  break: 'cup',
};

/** A relaxation in the words of the catalogue: the one change, and by how much (`RTE-10`). */
export function relaxationText(
  translator: Translator,
  relaxation: Relaxation,
  context: {
    /** The time the person said they have. */
    readonly budgetSeconds: number;
    /** When the Party would have left in the answer that offered the relaxation. */
    readonly startAt: number;
    readonly timeZone: string;
    readonly places: ReadonlyMap<string, RoutePlace>;
  },
): { readonly label: string; readonly note?: string } {
  const { t } = translator;
  switch (relaxation.relax) {
    case 'time-budget': {
      const duration = relaxedDuration(context.budgetSeconds, relaxation.addSeconds);
      return {
        label: t('planning.relax.time-budget', {
          minutes: (duration - context.budgetSeconds) / SECONDS_PER_MINUTE,
        }),
        note: t('options.relax.time-budget.note', { duration: durationText(t, duration) }),
      };
    }
    case 'start-time':
      return {
        label: t(
          relaxation.shiftSeconds < 0
            ? 'planning.relax.start-earlier'
            : 'planning.relax.start-later',
          {
            time: clock(translator, context.startAt + relaxation.shiftSeconds, context.timeZone),
          },
        ),
      };
    case 'allow-inside':
    case 'include-unknown-hours':
    case 'break':
      return { label: t(`planning.relax.${relaxation.relax}`) };
    case 'dealbreaker':
      return { label: t(`planning.relax.dealbreaker.${relaxation.dealbreaker}`) };
    case 'pinned-place': {
      const place = context.places.get(relaxation.placeId);
      return {
        label: t('planning.relax.pinned-place', {
          place: place === undefined ? relaxation.placeId : nameOf(place, translator.locale).name,
        }),
      };
    }
  }
}

export interface InfeasibleProps {
  readonly reason: InfeasibleReason;
  readonly relaxations: readonly Relaxation[];
  readonly budgetSeconds: number;
  readonly startAt: number;
  readonly timeZone: string;
  readonly places: ReadonlyMap<string, RoutePlace>;
  /** One tap: the request is changed by this relaxation and sent again. */
  readonly onRelax: (relaxation: Relaxation) => void;
  /** Back to the form, with the map ready for another start. */
  readonly onStartElsewhere: () => void;
  /** Whether the request ends somewhere else than it starts: then a nearer finish is a way out. */
  readonly farFinish: boolean;
  /** Back to the form, with the map ready for another finish. */
  readonly onFinishCloser: () => void;
  /** Back to the form, with the date and the time open. */
  readonly onOtherTime: () => void;
  readonly onChangeRequest: () => void;
}

/**
 * Nothing fits (`RTE-10`): the message of the reason — with the least time
 * that would fit, where the planner named one —, and under it every way out
 * the planner named, each one tap. More are the person's own to take: a
 * nearer finish, where the walk ends somewhere else, or another start, where
 * the way itself is the trouble; and another time, where everything is
 * closed. The words and the buttons say the same.
 */
export function Infeasible({
  reason,
  relaxations,
  budgetSeconds,
  startAt,
  timeZone,
  places,
  onRelax,
  onStartElsewhere,
  farFinish,
  onFinishCloser,
  onOtherTime,
  onChangeRequest,
}: InfeasibleProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const shiftsStart = relaxations.some((relaxation) => relaxation.relax === 'start-time');
  const moreTime = relaxations.find((relaxation) => relaxation.relax === 'time-budget');
  const least =
    moreTime === undefined
      ? null
      : t('options.infeasible.least', {
          budget: durationText(t, budgetSeconds),
          least: durationText(t, relaxedDuration(budgetSeconds, moreTime.addSeconds)),
        });
  // One cause, said once, with its ways out under it. Where nothing fits and the planner names
  // the changes that would, the changes say it: more time is "not enough time", any other is one
  // of the changes below. The advice of the reason is said where no change of its own is offered.
  const named = reason === 'nothing-fits' && relaxations.length > 0;
  const title = t(
    named && moreTime !== undefined
      ? 'options.infeasible.budget-below-travel'
      : `options.infeasible.${reason}`,
  );
  const said = named
    ? (least ?? t('options.infeasible.oneChange'))
    : [least, t(`planning.infeasible.${reason}`)].filter((line) => line !== null).join(' ');
  const theWay =
    reason === 'no-path' || reason === 'budget-below-travel' || reason === 'nothing-fits';
  const otherTime = reason === 'all-closed' && !shiftsStart;
  const finishCloser = theWay && farFinish;
  // A walk that ends elsewhere is mended by its finish, but for no way at all, which either end can mend.
  const startElsewhere = theWay && (!farFinish || reason === 'no-path');
  // The first way out is the one recommended: the planner's first, or the first of the screen's own.
  const first =
    relaxations.length > 0
      ? null
      : otherTime
        ? 'otherTime'
        : finishCloser
          ? 'finishCloser'
          : startElsewhere
            ? 'startElsewhere'
            : null;
  const kindOf = (way: typeof first) => (way === first ? 'main' : 'second');

  return (
    <InSheet>
      <StateView
        icon={REASON_ICONS[reason]}
        title={title}
        text={said}
        actions={<QuietAction label={t('options.changeRequest')} onPress={onChangeRequest} />}
      >
        <View style={{ alignSelf: 'stretch', gap: space[8], marginTop: space[16] }}>
          {relaxations.map((relaxation, index) => {
            const { label, note } = relaxationText(translator, relaxation, {
              budgetSeconds,
              startAt,
              timeZone,
              places,
            });
            return (
              <Action
                key={index}
                // The planner names its ways out most useful first: the first is the one recommended.
                kind={index === 0 ? 'main' : 'second'}
                icon={RELAXATION_ICONS[relaxation.relax]}
                label={label}
                {...(note === undefined ? {} : { value: note })}
                onPress={() => {
                  onRelax(relaxation);
                }}
              />
            );
          })}
          {otherTime ? (
            <Action
              kind={kindOf('otherTime')}
              icon="calendar"
              label={t('options.relax.otherTime')}
              value={t('options.relax.otherTime.note')}
              onPress={onOtherTime}
            />
          ) : null}
          {finishCloser ? (
            <Action
              kind={kindOf('finishCloser')}
              icon="flag"
              label={t('options.relax.finishCloser')}
              value={t('options.relax.finishCloser.note')}
              onPress={onFinishCloser}
            />
          ) : null}
          {startElsewhere ? (
            <Action
              kind={kindOf('startElsewhere')}
              icon="pin"
              label={t('options.relax.startElsewhere')}
              value={t('options.relax.startElsewhere.note')}
              onPress={onStartElsewhere}
            />
          ) : null}
        </View>
      </StateView>
    </InSheet>
  );
}

/**
 * An end of the request lies where no Route is planned (specification §4.5):
 * the end at fault is named, and moving it is the main action. Without a city
 * the start is outside every city with data, and a city is chosen instead.
 */
export function Nowhere({
  end,
  cityName,
  onChooseCity,
  onPickAgain,
  onChangeRequest,
}: {
  readonly end: OutsideEnd | null;
  /** The city the request was for; `null` when the start is in none. */
  readonly cityName: string | null;
  readonly onChooseCity: () => void;
  readonly onPickAgain: (end: 'start' | 'finish') => void;
  readonly onChangeRequest: () => void;
}) {
  const { t } = useTranslator();
  const change = <QuietAction label={t('options.changeRequest')} onPress={onChangeRequest} />;
  const chooseCity = <Action icon="pin" label={t('options.chooseCity')} onPress={onChooseCity} />;
  let title = t('options.nowhere');
  let text = t('options.nowhere.note');
  let main: ReactNode = chooseCity;
  if (cityName !== null && (end === 'start' || end === 'finish')) {
    title = t(end === 'start' ? 'options.outside.start' : 'options.outside.finish', {
      city: cityName,
    });
    text = t('options.outside.end.note');
    main = (
      <Action
        icon="pin"
        label={t(end === 'start' ? 'options.pickStartAgain' : 'options.pickFinishAgain')}
        onPress={() => {
          onPickAgain(end);
        }}
      />
    );
  } else if (cityName !== null && end === 'both') {
    title = t('options.outside.both', { city: cityName });
    text = t('options.outside.both.note');
  } else if (cityName !== null) {
    title = t('options.outside.unknown', { city: cityName });
    text = t('options.outside.unknown.note');
    main = null;
  }
  return (
    <InSheet>
      <StateView
        icon="map"
        title={title}
        text={text}
        tone="off"
        actions={
          main === null ? (
            <Action label={t('options.changeRequest')} onPress={onChangeRequest} />
          ) : (
            <>
              {main}
              {change}
            </>
          )
        }
      />
    </InSheet>
  );
}

/** The API could not be reached: a new Route is built on the server. */
export function Offline({
  onRetry,
  onChangeRequest,
}: {
  readonly onRetry: () => void;
  readonly onChangeRequest: () => void;
}) {
  const { t } = useTranslator();
  return (
    <InSheet>
      <StateView
        icon="noNetwork"
        title={t('options.offline')}
        text={t('options.offline.note')}
        tone="off"
        actions={
          <>
            <Action icon="reload" label={t('options.retry')} onPress={onRetry} />
            <QuietAction label={t('options.changeRequest')} onPress={onChangeRequest} />
          </>
        }
      />
    </InSheet>
  );
}

/** The API refused the request: the message of its code, and when to try again where it says so. */
export function Refused({
  code,
  retryAfterSeconds,
  onRetry,
  onChangeRequest,
}: {
  readonly code: string;
  readonly retryAfterSeconds: number | null;
  readonly onRetry: () => void;
  readonly onChangeRequest: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  return (
    <InSheet>
      <StateView
        icon="alert"
        title={t('options.failed')}
        text={refusalText(translator, code, retryAfterSeconds)}
        tone="error"
        actions={
          <>
            <Action icon="reload" label={t('options.retry')} onPress={onRetry} />
            <QuietAction label={t('options.changeRequest')} onPress={onChangeRequest} />
          </>
        }
      />
    </InSheet>
  );
}
