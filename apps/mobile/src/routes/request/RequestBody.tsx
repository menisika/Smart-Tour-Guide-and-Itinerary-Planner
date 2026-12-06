import { useMemo, type ReactNode } from 'react';
import { MAX_OUTING_SECONDS, offeredTravelModes, type RequestMember } from '@promenade/contracts';
import { View } from 'react-native';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Segments } from '../../ui/controls/Segments';
import { Stepper } from '../../ui/controls/Stepper';
import { Switch } from '../../ui/controls/Switch';
import type { IconName } from '../../ui/icons.generated';
import { listRow, SettingRow } from '../../ui/lists/Settings';
import { Banner } from '../../ui/states/Banner';
import { useTheme } from '../../ui/theme/theme';
import { roundUpTo, sameTimeAfterDays, SECONDS_PER_DAY } from './city-clock';
import {
  DURATION_STEP_SECONDS,
  insideHeld,
  steppedDuration,
  unusualSettings,
  type RequestForm,
} from './request-form';
import { FadingScroll } from './FadingScroll';
import { dayText, durationText } from './say';

/** What stands in the way of the request, said in a band at the top of the form. */
export type Notice =
  /** The API cannot be reached: a new Route needs a network. */
  | 'offline'
  /** "Near me" without the permission: the person is asked to pick a point (specification §4.5). */
  | 'no-permission'
  /** The permission is given and the device could not say where it is. */
  | 'no-position'
  /** The request was sent off without a start. */
  | 'no-start'
  /** No city has published data yet. */
  | 'no-cities';

const NOTICES: Record<
  Notice,
  {
    readonly icon: IconName;
    readonly lead:
      | 'request.offline'
      | 'request.noPermission'
      | 'request.noPosition'
      | 'request.noStart'
      | 'request.where.none';
    readonly rest:
      | 'request.offline.note'
      | 'request.noPermission.note'
      | 'request.noPosition.note'
      | 'request.noStart.note'
      | 'request.where.none.note';
  }
> = {
  offline: { icon: 'noNetwork', lead: 'request.offline', rest: 'request.offline.note' },
  'no-permission': {
    icon: 'locate',
    lead: 'request.noPermission',
    rest: 'request.noPermission.note',
  },
  'no-position': { icon: 'locate', lead: 'request.noPosition', rest: 'request.noPosition.note' },
  'no-start': { icon: 'pin', lead: 'request.noStart', rest: 'request.noStart.note' },
  'no-cities': { icon: 'map', lead: 'request.where.none', rest: 'request.where.none.note' },
};

/** The band that says what stands in the way, and the one thing that follows. */
export function NoticeBand({ notice }: { readonly notice: Notice }) {
  const { t } = useTranslator();
  const { icon, lead, rest } = NOTICES[notice];
  return <Banner icon={icon} lead={t(lead)} rest={t(rest)} tone="warn" />;
}

const UNUSUAL_LABELS = [
  'request.unusual.familiar',
  'request.unusual.balanced',
  'request.unusual.unusual',
] as const;

/** How far ahead a start can be set: a year. */
const FARTHEST_START_SECONDS = 365 * SECONDS_PER_DAY;

/**
 * Rows of the form as one card (design/system/parts/lists.js, `list`): the
 * rows that open a choice, and the switches.
 */
function Rows({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  if (theme.system === 'android') return <View>{children}</View>;
  return (
    <View
      style={{
        borderRadius: theme.radius.card,
        backgroundColor: theme.color.surface2,
        overflow: 'hidden',
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${theme.color.ink}` } : {}),
      }}
    >
      {children}
    </View>
  );
}

/**
 * Where the Route starts, in a word or two: the value of its row, in the
 * words of the choice its sheet marks. A start still to be picked is a point
 * on the map already, as the sheet says: only the point is not there yet.
 */
export function startText(t: Translator['t'], form: RequestForm): string {
  return t(form.start.kind === 'position' ? 'request.end.position' : 'request.end.picked');
}

/** Where the Route ends, in a word or two: the value of its row, in the words of its sheet. */
export function finishText(t: Translator['t'], form: RequestForm): string {
  switch (form.finish.kind) {
    case 'same':
      return t('request.end.same');
    case 'position':
      return t('request.end.position');
    case 'picked':
      return t('request.end.picked');
  }
}

/** A day of each month, for the widest date. */
const MONTHS = 12;
/** Clock times of two figures in both halves of a day: the widest a clock writes. */
const WIDEST_HOURS = [0, 10, 12, 22] as const;
const LAST_MINUTES = 45;

/**
 * The widest values the steppers of the form can show, in the language of the
 * interface: the words of a near day and the dates of the days further on, a
 * clock time of two figures in either half of the day, and a length of two
 * figures of hours and minutes. Given to each stepper, they make one width
 * for every value, and the keys of the three steppers stand in one column.
 */
export function widestValues(translator: Translator): readonly string[] {
  const { t } = translator;
  const zone = 'UTC';
  const dates = Array.from({ length: MONTHS }, (_, month) =>
    dayText(translator, Date.UTC(2026, month, 28, 12) / 1000, zone, null),
  );
  const times = WIDEST_HOURS.map((hour) =>
    translator.time(Date.UTC(2026, 0, 1, hour, LAST_MINUTES), zone),
  );
  return [
    t('request.when.today'),
    t('request.when.tomorrow'),
    ...dates,
    ...times,
    durationText(t, MAX_OUTING_SECONDS - DURATION_STEP_SECONDS),
  ];
}

/** A choice a row of the form opens. */
export type FormChoice = 'where' | 'start' | 'finish' | 'mode';

/**
 * A field of the form whose control has no name of its own: the name above
 * the control, in the one style the name of every field has — the style the
 * stepper and the switch give theirs.
 */
function Field({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space[8] }}>
      <Txt type="body">{name}</Txt>
      {children}
    </View>
  );
}

export interface RequestBodyProps {
  readonly form: RequestForm;
  /**
   * The person as a member of the request: a Dealbreaker of their Profile
   * decides what the form can no longer allow. Without it, nothing does.
   */
  readonly member?: RequestMember;
  /** Where the Outing is, in words: "near me", or the city or the area chosen. */
  readonly whereText: string;
  /** The time zone of the city: every time is shown and entered by its clock (ADR-0029, point 5). */
  readonly timeZone: string;
  /** The clock of the device, in seconds since the epoch; `null` until the screen is on a device. */
  readonly now: number | null;
  readonly notice: Notice | null;
  readonly onOpen: (choice: FormChoice) => void;
  readonly onChange: (form: RequestForm) => void;
}

/**
 * The form of a Route request (`RTE-1`; the approved screen `request`): where,
 * the start, the finish, the Travel Mode, when, how long, whether to go
 * inside, whether Places with unknown hours are left out, and the familiar ↔
 * unusual setting. It holds nothing: the screen owns the form.
 *
 * How it is set out, by the owner's decision of 2 December 2026, which
 * departs from the approved drawing in the rows: a row that opens a choice
 * reads as the settings of the system do — the name of the field at the
 * left, its value at the right, cut when it is long, then the chevron — and
 * the start and the finish are a row each. Everything stands between one
 * left edge and one right edge; the name of every field is in one style;
 * a field is a step of the spacing scale from the next, and its name half
 * of that from its control.
 */
export function RequestBody({
  form,
  member,
  whereText,
  timeZone,
  now,
  notice,
  onOpen,
  onChange,
}: RequestBodyProps) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const widest = useMemo(() => widestValues(translator), [translator]);
  // "No going inside" in the Profile leaves the planner no Place to go inside: the switch is held off.
  const held = member !== undefined && insideHeld(form, member);

  const startAt = form.when.kind === 'at' ? form.when.startAt : null;
  const earliest = now ?? 0;
  // A start is never in the past, and never further ahead than the planner
  // looks: a step past either is no step, and its key cannot be pressed.
  const startAtStep = (next: number) =>
    next < earliest || next > earliest + FARTHEST_START_SECONDS
      ? undefined
      : () => {
          onChange({ ...form, when: { kind: 'at', startAt: next } });
        };
  const durationStep = (steps: number) => {
    const next = steppedDuration(form.durationSeconds, steps);
    return next === form.durationSeconds
      ? undefined
      : () => {
          onChange({ ...form, durationSeconds: next });
        };
  };

  return (
    <FadingScroll contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}>
      {notice === null ? null : <NoticeBand notice={notice} />}

      <Rows>
        <SettingRow
          first
          icon="map"
          label={t('request.where')}
          value={whereText}
          onPress={() => {
            onOpen('where');
          }}
        />
        <SettingRow
          icon="pin"
          label={t('request.start')}
          value={startText(t, form)}
          onPress={() => {
            onOpen('start');
          }}
        />
        <SettingRow
          icon="flag"
          label={t('request.finish')}
          value={finishText(t, form)}
          onPress={() => {
            onOpen('finish');
          }}
        />
        <SettingRow
          icon="walk"
          label={t('request.travelMode')}
          value={t(`request.travelMode.${form.travelMode}`)}
          // With one mode offered there is nothing to choose: the row says it.
          {...(offeredTravelModes.length > 1
            ? {
                onPress: () => {
                  onOpen('mode');
                },
              }
            : {})}
        />
      </Rows>

      <Field name={t('request.when')}>
        <Segments
          name={t('request.when')}
          items={[
            {
              label:
                now === null
                  ? t('request.when.now')
                  : t('request.when.nowAt', { time: translator.time(now * 1000, timeZone) }),
            },
            { label: t('request.when.later'), icon: 'calendar' },
          ]}
          chosen={startAt === null ? 0 : 1}
          onChoose={(index) => {
            onChange({
              ...form,
              when:
                index === 0
                  ? { kind: 'now' }
                  : {
                      kind: 'at',
                      startAt:
                        startAt ?? roundUpTo(now ?? Date.now() / 1000, DURATION_STEP_SECONDS),
                    },
            });
          }}
        />
        {startAt === null ? null : (
          <>
            <Stepper
              name={t('request.when.day')}
              note={translator.date(startAt * 1000, timeZone)}
              value={dayText(translator, startAt, timeZone, now)}
              less={t('request.when.dayBefore')}
              more={t('request.when.dayAfter')}
              widest={widest}
              onLess={startAtStep(sameTimeAfterDays(startAt, timeZone, -1))}
              onMore={startAtStep(sameTimeAfterDays(startAt, timeZone, 1))}
            />
            <Stepper
              name={t('request.when.time')}
              note={t('request.when.time.note')}
              value={translator.time(startAt * 1000, timeZone)}
              less={t('request.when.earlier')}
              more={t('request.when.later15')}
              widest={widest}
              onLess={startAtStep(startAt - DURATION_STEP_SECONDS)}
              onMore={startAtStep(startAt + DURATION_STEP_SECONDS)}
            />
          </>
        )}
      </Field>

      <Stepper
        name={t('request.duration')}
        note={t('request.duration.note')}
        value={durationText(t, form.durationSeconds)}
        less={t('request.duration.less')}
        more={t('request.duration.more')}
        widest={widest}
        onLess={durationStep(-1)}
        onMore={durationStep(1)}
      />

      <Field name={t('request.unusual')}>
        <Segments
          name={t('request.unusual')}
          items={UNUSUAL_LABELS.map((key) => ({ label: t(key) }))}
          chosen={Math.max(
            0,
            unusualSettings.findIndex((percent) => percent === form.unusualPercent),
          )}
          onChoose={(index) => {
            onChange({ ...form, unusualPercent: unusualSettings[index] ?? form.unusualPercent });
          }}
        />
        <Txt type="caption" tone="ink2">
          {t('request.cafes.note')}
        </Txt>
      </Field>

      {/* The switches are rows of a card, as the choices at the top are: the ring of a
          keyboard's focus is drawn inside the edge of a row, and their words keep clear of it. */}
      <Rows>
        <Switch
          label={t('request.inside')}
          note={t(held ? 'request.inside.held' : 'request.inside.note')}
          on={held ? false : form.goInside}
          disabled={held}
          style={listRow(theme, true)}
          onChange={(goInside) => {
            onChange({ ...form, goInside });
          }}
        />
        <Switch
          label={t('request.excludeUnknownHours')}
          note={t('request.excludeUnknownHours.note')}
          on={form.excludeUnknownHours}
          style={listRow(theme, false)}
          onChange={(excludeUnknownHours) => {
            onChange({ ...form, excludeUnknownHours });
          }}
        />
      </Rows>
    </FadingScroll>
  );
}
