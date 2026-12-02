import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Segments } from '../../ui/controls/Segments';
import { Stepper } from '../../ui/controls/Stepper';
import { Switch } from '../../ui/controls/Switch';
import type { IconName } from '../../ui/icons.generated';
import { SettingRow } from '../../ui/lists/Settings';
import { Banner } from '../../ui/states/Banner';
import { useTheme } from '../../ui/theme/theme';
import { roundUpTo, sameTimeAfterDays, SECONDS_PER_DAY } from './city-clock';
import {
  DURATION_STEP_SECONDS,
  steppedDuration,
  unusualSettings,
  type RequestForm,
} from './request-form';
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

/** The rows that open a choice, as one card (design/system/parts/lists.js, `list`). */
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

/** Where the Route starts and ends, in a few words, for the row that opens the choice. */
export function endsText(t: Translator['t'], form: RequestForm): string {
  const start =
    form.start.kind === 'position'
      ? t('request.end.position')
      : form.start.kind === 'picked'
        ? t('request.end.picked')
        : t('request.end.pick');
  if (form.finish.kind === 'same') return start;
  const finish =
    form.finish.kind === 'position' ? t('request.end.position') : t('request.end.picked');
  return t('request.ends.fromTo', { start, finish });
}

export interface RequestBodyProps {
  readonly form: RequestForm;
  /** Where the Outing is, in words: "near me", or the city or the area chosen. */
  readonly whereText: string;
  /** The time zone of the city: every time is shown and entered by its clock (ADR-0029, point 5). */
  readonly timeZone: string;
  /** The clock of the device, in seconds since the epoch; `null` until the screen is on a device. */
  readonly now: number | null;
  readonly notice: Notice | null;
  readonly onOpen: (choice: 'where' | 'ends' | 'mode') => void;
  readonly onChange: (form: RequestForm) => void;
}

/**
 * The form of a Route request (`RTE-1`; the approved screen `request`): where,
 * the start and the finish, the Travel Mode, when, how long, whether to go
 * inside, whether Places with unknown hours are left out, and the familiar ↔
 * unusual setting. It holds nothing: the screen owns the form.
 */
export function RequestBody({
  form,
  whereText,
  timeZone,
  now,
  notice,
  onOpen,
  onChange,
}: RequestBodyProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();

  const startAt = form.when.kind === 'at' ? form.when.startAt : null;
  const earliest = now ?? 0;
  const setStart = (next: number) => {
    // A start is never in the past, and never further ahead than the planner looks.
    if (next < earliest || next > earliest + FARTHEST_START_SECONDS) return;
    onChange({ ...form, when: { kind: 'at', startAt: next } });
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ gap: space[12], paddingBottom: space[12] }}
      showsVerticalScrollIndicator={false}
    >
      {notice === null ? null : <NoticeBand notice={notice} />}

      <Rows>
        <SettingRow
          first
          icon="pin"
          label={whereText}
          note={t('request.where')}
          onPress={() => {
            onOpen('where');
          }}
        />
        <SettingRow
          icon="station"
          label={endsText(t, form)}
          note={t('request.ends')}
          onPress={() => {
            onOpen('ends');
          }}
        />
        <SettingRow
          icon="walk"
          label={t(`request.travelMode.${form.travelMode}`)}
          note={t('request.travelMode')}
          onPress={() => {
            onOpen('mode');
          }}
        />
      </Rows>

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
                    startAt: startAt ?? roundUpTo(now ?? Date.now() / 1000, DURATION_STEP_SECONDS),
                  },
          });
        }}
      />
      {startAt === null ? null : (
        <>
          <Stepper
            name={t('request.when.day')}
            note={translator.date(startAt * 1000, timeZone)}
            value={dayText(translator.locale, startAt, timeZone)}
            less={t('request.when.dayBefore')}
            more={t('request.when.dayAfter')}
            onLess={() => {
              setStart(sameTimeAfterDays(startAt, timeZone, -1));
            }}
            onMore={() => {
              setStart(sameTimeAfterDays(startAt, timeZone, 1));
            }}
          />
          <Stepper
            name={t('request.when.time')}
            note={t('request.when.time.note')}
            value={translator.time(startAt * 1000, timeZone)}
            less={t('request.when.earlier')}
            more={t('request.when.later15')}
            onLess={() => {
              setStart(startAt - DURATION_STEP_SECONDS);
            }}
            onMore={() => {
              setStart(startAt + DURATION_STEP_SECONDS);
            }}
          />
        </>
      )}

      <Stepper
        name={t('request.duration')}
        note={t('request.duration.note')}
        value={durationText(t, form.durationSeconds)}
        less={t('request.duration.less')}
        more={t('request.duration.more')}
        onLess={() => {
          onChange({ ...form, durationSeconds: steppedDuration(form.durationSeconds, -1) });
        }}
        onMore={() => {
          onChange({ ...form, durationSeconds: steppedDuration(form.durationSeconds, 1) });
        }}
      />

      <Switch
        label={t('request.inside')}
        note={t('request.inside.note')}
        on={form.goInside}
        onChange={(goInside) => {
          onChange({ ...form, goInside });
        }}
      />
      <Switch
        label={t('request.excludeUnknownHours')}
        on={form.excludeUnknownHours}
        onChange={(excludeUnknownHours) => {
          onChange({ ...form, excludeUnknownHours });
        }}
      />

      <View style={{ gap: space[6] }}>
        <Txt type="label" tone="ink2">
          {t('request.unusual')}
        </Txt>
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
      </View>
    </ScrollView>
  );
}
