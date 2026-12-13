import { isCopiedRequest, type RouteViolation, type RouteVersion } from '@promenade/contracts';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Icon } from '../../ui/base/Icon';
import { Txt } from '../../ui/base/Txt';
import { SheetHead } from '../../ui/layout/SheetHead';
import { Figures } from '../../ui/route/Figures';
import { Verdict } from '../../ui/sheets/Verdict';
import { useTheme } from '../../ui/theme/theme';
import type { ShownOption } from '../request/offered';
import { ReadingScroll } from '../request/ReadingScroll';
import { durationText, spareSeconds, walkText } from '../request/say';
import { Timeline } from '../request/Timeline';
import { violationText } from './say-version';
import { endsOfVersion, returnsToStart } from './shown-version';

/**
 * Whether a version fits the time the person has, and by how much it does or
 * does not (`EDT-1`; the approved screens `edit--usual` and `edit--error`):
 * the time to spare, or how much longer it is, or how many rules it breaks.
 */
export function FitVerdict({ version }: { readonly version: RouteVersion }) {
  const { t } = useTranslator();
  const budget = version.request.durationSeconds;
  const violations = violationsShown(version);
  const over = violations.find((violation) => violation.code === 'over-time-budget');
  // A copy's time is the Route's, not one the person has: it fits nothing, and says so of nothing.
  if (violations.length === 0 && isCopiedRequest(version.request)) return null;
  if (violations.length === 0) {
    return (
      <Verdict
        kind="ok"
        lead={t('options.fits', { duration: durationText(t, budget) })}
        rest={t('options.reserve', {
          duration: durationText(
            t,
            spareSeconds(version.route.startAt, version.route.finishAt, budget),
          ),
        })}
      />
    );
  }
  return (
    <Verdict
      kind="stop"
      lead={over === undefined ? t('routes.verdict.breaks') : t('routes.verdict.over')}
      rest={
        over === undefined
          ? t('routes.verdict.rules', { count: version.violations.length })
          : t('routes.verdict.longer', { duration: durationText(t, over.seconds ?? 0) })
      }
    />
  );
}

/**
 * The rules a version is shown to break: all of them, but for a copy, whose
 * time is the Route's and no budget of the person's (`CAT-1`), the time.
 */
function violationsShown(version: RouteVersion): readonly RouteViolation[] {
  return isCopiedRequest(version.request)
    ? version.violations.filter((violation) => violation.code !== 'over-time-budget')
    : version.violations;
}

/** Every rule the version breaks, each in words with its size (`EDT-1`). */
export function Violations({ version }: { readonly version: RouteVersion }) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const violations = violationsShown(version);
  if (violations.length === 0) return null;
  return (
    <View
      style={{
        gap: space[6],
        padding: space[12],
        borderRadius: theme.radius.m,
        backgroundColor: theme.color.stopTint,
      }}
    >
      <Txt type="labelStrong">{t('routes.edit.breaks.lead')}</Txt>
      <Txt type="label" tone="ink2">
        {t('routes.edit.breaks.rest')}
      </Txt>
      <View role="list" aria-label={t('routes.violations')} style={{ gap: space[4] }}>
        {violations.map((violation, index) => (
          <View
            key={`${violation.code}-${String(index)}`}
            role="listitem"
            style={{ flexDirection: 'row', gap: space[8], alignItems: 'flex-start' }}
          >
            <Icon name="alert" tone="stop" size={18} />
            <Txt type="label" style={{ flex: 1 }}>
              {violationText(translator, version, violation)}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * A saved version opened (`EDT-6`; the approved screens `route--usual` and
 * `route--list`): its two times and its walk, whether it fits, what it breaks
 * when edited by hand, and its stops in order.
 */
export function VersionBody({
  version,
  shown,
  title,
  timeZone,
}: {
  readonly version: RouteVersion;
  readonly shown: ShownOption;
  readonly title: string;
  readonly timeZone: string;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  // A round trip comes back; a walk to somewhere else ends there — by the request, not the line.
  const finishWord = t(returnsToStart(version) ? 'options.return' : 'options.finish');
  const clock = (seconds: number) => translator.time(seconds * 1000, timeZone);
  return (
    <>
      <SheetHead
        title={title}
        note={
          version.route.origin === 'edited'
            ? t('routes.route.edited')
            : t(`options.character.${version.route.character}`)
        }
      />
      <ReadingScroll
        label={title}
        contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}
      >
        <Figures
          items={[
            { label: t('options.leave'), value: clock(shown.startAt) },
            { label: finishWord, value: clock(shown.finishAt) },
            { label: t('options.walk'), value: walkText(translator, shown) },
          ]}
        />
        <FitVerdict version={version} />
        <Violations version={version} />
        <Timeline
          label={t('options.stops')}
          option={shown}
          timeZone={timeZone}
          startWord={t('map.terminus.start')}
          finishWord={finishWord}
          ends={endsOfVersion(version)}
        />
      </ReadingScroll>
    </>
  );
}
