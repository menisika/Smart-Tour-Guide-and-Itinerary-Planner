import type { InfeasibleReason, Relaxation, RoutePlace } from '@promenade/contracts';
import { messageKeys, type MessageKey } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Icon } from '../../ui/base/Icon';
import { Txt } from '../../ui/base/Txt';
import { Action } from '../../ui/controls/Action';
import type { IconName } from '../../ui/icons.generated';
import { SheetHead } from '../../ui/layout/SheetHead';
import { ruleAbove } from '../../ui/lists/ListTitle';
import { Figures } from '../../ui/route/Figures';
import { Thumb } from '../../ui/route/Thumb';
import { Variant, Variants } from '../../ui/route/Variants';
import { Verdict } from '../../ui/sheets/Verdict';
import { Banner } from '../../ui/states/Banner';
import { Skeleton } from '../../ui/states/Skeleton';
import { StateView } from '../../ui/states/StateView';
import { Steps } from '../../ui/states/Steps';
import { useTheme } from '../../ui/theme/theme';
import { SECONDS_PER_MINUTE } from './city-clock';
import type { More } from './flow';
import { nameOf, type ShownOption, type ShownStop } from './offered';
import { ReadingScroll } from './ReadingScroll';
import { distanceText, durationText, timeSpanText } from './say';

/**
 * What the sheet holds once a request is sent: the Routes offered with
 * "another option" (`RTE-7`), one of them opened with the reason and the
 * warnings of every stop (`RTE-9`, `RTE-13`), and each state in which there
 * is nothing to offer — with its own message and what can be done about it
 * (`RTE-10`; the edge cases of specification §4.5).
 */

const KNOWN_KEYS: ReadonlySet<string> = new Set(messageKeys);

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
    duration: durationText(t, Math.max(0, budgetSeconds - (option.finishAt - option.startAt))),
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
        contentContainerStyle={{ gap: space[8], padding: space[2], paddingBottom: space[12] }}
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
                distance: distanceText(translator, option.walkMeters),
              })}
              reserve={reserveText(t, option, budgetSeconds)}
              places={option.stops.map((stop) => ({ kind: kindOf(stop) }))}
              chosen={option.optionNumber === chosen}
              onPress={() => {
                onChoose(option.optionNumber);
              }}
            />
          ))}
        </Variants>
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
  return (
    <>
      <Action
        kind="second"
        icon="reload"
        label={t(asking ? 'options.another.busy' : 'options.another')}
        value={t('options.another.note')}
        busy={asking}
        disabled={more.kind === 'none'}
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

/** The name of a theme of Interests; its identifier when this version has no text for it. */
function themeName(t: Translator['t'], themeId: string): string {
  const key = `theme.${themeId}`;
  return KNOWN_KEYS.has(key) ? t(key as MessageKey) : themeId;
}

/**
 * "Why it is here", in one line (`RTE-9`): the leading feature the planner
 * names, in the words of the catalogue — never a text a model wrote
 * (ADR-0015, point 4).
 */
export function whyText(t: Translator['t'], stop: ShownStop): string | null {
  if (stop.type === 'break') return t('options.stop.break');
  const lead = stop.why[0];
  if (lead === undefined) return null;
  return lead.feature === 'theme'
    ? t('planning.why.theme', { theme: themeName(t, lead.themeId) })
    : t(`planning.why.${lead.feature}`);
}

const NUMBER = 20;
const PICTURE = 44;
const WARNING_SIGN = 14;

function StopRow({
  stop,
  first,
  timeZone,
}: {
  readonly stop: ShownStop;
  readonly first: boolean;
  readonly timeZone: string;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { color, space } = theme;
  const why = whyText(t, stop);

  return (
    <View
      role="listitem"
      style={[
        {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: space[12],
          paddingVertical: space[10],
        },
        ruleAbove(theme, first),
      ]}
    >
      <View>
        <Thumb kind={kindOf(stop)} size={PICTURE} style={{ marginLeft: space[8] }} />
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: -space[4],
            width: NUMBER,
            height: NUMBER,
            borderRadius: theme.radius.full,
            backgroundColor: color.ink,
            boxShadow: `0 0 0 2px ${color.surface}`,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt type="numeral" tone="surface">
            {stop.order}
          </Txt>
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space[2] }}>
        <Txt type="row" lang={stop.lang}>
          {stop.name}
        </Txt>
        <Txt type="caption" tone="ink2">
          {t('options.stop.time', {
            arrive: clock(translator, stop.arriveAt, timeZone),
            visit: durationText(t, stop.visitSeconds),
          })}
        </Txt>
        {why === null ? null : (
          <Txt type="guideAside" tone="ink2">
            {why}
          </Txt>
        )}
        {stop.warnings.map((warning) => (
          <View
            key={warning}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[6] }}
          >
            <View style={{ marginTop: space[2] }}>
              <Icon name="warning" tone="warn" size={WARNING_SIGN} />
            </View>
            <Txt type="caption" tone="warn" style={{ flex: 1 }}>
              {t(`options.warning.${warning}`)}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * One of the Routes offered, opened: its character, its two times and its
 * walk, that it fits the time the person has, and its stops in order — each
 * with why it is here and what it warns about.
 */
export function OpenedOption({
  option,
  budgetSeconds,
  timeZone,
}: {
  readonly option: ShownOption;
  readonly budgetSeconds: number;
  readonly timeZone: string;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();

  return (
    <>
      <SheetHead
        title={t(`planning.character.${option.character}`)}
        note={t(`options.character.${option.character}`)}
      />
      <ReadingScroll
        label={t(`planning.character.${option.character}`)}
        contentContainerStyle={{ gap: space[12], paddingBottom: space[16] }}
      >
        <Figures
          items={[
            { label: t('options.leave'), value: clock(translator, option.startAt, timeZone) },
            { label: t('options.return'), value: clock(translator, option.finishAt, timeZone) },
            { label: t('options.walk'), value: distanceText(translator, option.walkMeters) },
          ]}
        />
        <Verdict
          kind="ok"
          lead={t('options.fits', { duration: durationText(t, budgetSeconds) })}
          rest={reserveText(t, option, budgetSeconds)}
        />
        <View role="list" aria-label={t('options.stops')}>
          {option.stops.map((stop, index) => (
            <StopRow key={stop.order} stop={stop} first={index === 0} timeZone={timeZone} />
          ))}
        </View>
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
    case 'time-budget':
      return {
        label: t('planning.relax.time-budget', {
          minutes: Math.ceil(relaxation.addSeconds / SECONDS_PER_MINUTE),
        }),
        note: t('options.relax.time-budget.note', {
          duration: durationText(t, context.budgetSeconds + relaxation.addSeconds),
        }),
      };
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
  /** Back to the form, with the date and the time open. */
  readonly onOtherTime: () => void;
  readonly onChangeRequest: () => void;
}

/**
 * Nothing fits (`RTE-10`): the message of the reason, and under it every way
 * out the planner named, each one tap. Two more are the person's own to
 * take: another start, where the way itself is the trouble, and another time,
 * where everything is closed.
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
  onOtherTime,
  onChangeRequest,
}: InfeasibleProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const shiftsStart = relaxations.some((relaxation) => relaxation.relax === 'start-time');

  return (
    <InSheet>
      <StateView
        icon={REASON_ICONS[reason]}
        title={t(`options.infeasible.${reason}`)}
        text={t(`planning.infeasible.${reason}`)}
        actions={
          <Action kind="plain" label={t('options.changeRequest')} onPress={onChangeRequest} />
        }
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
                kind="second"
                icon={RELAXATION_ICONS[relaxation.relax]}
                label={label}
                {...(note === undefined ? {} : { value: note })}
                onPress={() => {
                  onRelax(relaxation);
                }}
              />
            );
          })}
          {reason === 'all-closed' && !shiftsStart ? (
            <Action
              kind="second"
              icon="calendar"
              label={t('options.relax.otherTime')}
              value={t('options.relax.otherTime.note')}
              onPress={onOtherTime}
            />
          ) : null}
          {reason === 'no-path' || reason === 'budget-below-travel' || reason === 'nothing-fits' ? (
            <Action
              kind="second"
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

/** The start is outside every city with data (specification §4.5). */
export function Nowhere({
  onChooseCity,
  onChangeRequest,
}: {
  readonly onChooseCity: () => void;
  readonly onChangeRequest: () => void;
}) {
  const { t } = useTranslator();
  return (
    <InSheet>
      <StateView
        icon="map"
        title={t('options.nowhere')}
        text={t('options.nowhere.note')}
        tone="off"
        actions={
          <>
            <Action icon="pin" label={t('options.chooseCity')} onPress={onChooseCity} />
            <Action kind="plain" label={t('options.changeRequest')} onPress={onChangeRequest} />
          </>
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
            <Action kind="plain" label={t('options.changeRequest')} onPress={onChangeRequest} />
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
            <Action kind="plain" label={t('options.changeRequest')} onPress={onChangeRequest} />
          </>
        }
      />
    </InSheet>
  );
}
