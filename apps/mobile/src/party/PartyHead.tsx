import type { PartyView } from '@promenade/contracts';
import { View } from 'react-native';

import { type Translator, useTranslator } from '../i18n/LocaleProvider';
import { dayText, durationText } from '../routes/request/say';
import { Icon } from '../ui/base/Icon';
import { Txt } from '../ui/base/Txt';
import type { IconName } from '../ui/icons.generated';
import { useTheme } from '../ui/theme/theme';

/** One fact of the Outing: its sign, and what it says. */
function Fact({ icon, text }: { readonly icon: IconName; readonly text: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[6] }}>
      <Icon name={icon} tone="ink2" size={theme.size.iconS} />
      <Txt type="label" tone="ink2">
        {text}
      </Txt>
    </View>
  );
}

/**
 * When the Outing is, by the clock of its city: "Today" or "Tomorrow" first
 * with the date after it, or the date in full further on; then the time.
 */
export function whenText(
  translator: Translator,
  party: Pick<PartyView, 'outing'>,
  now: number | null,
): string {
  const { startAt, timeZone } = party.outing;
  const date = translator.date(startAt * 1000, timeZone, 'long');
  const near = dayText(translator, startAt, timeZone, now);
  const time = translator.time(startAt * 1000, timeZone);
  const nearWord =
    near === translator.t('request.when.today') || near === translator.t('request.when.tomorrow');
  return nearWord ? `${near}, ${date} · ${time}` : `${date} · ${time}`;
}

/** Where the Party meets, in words: the Place's name, or "a point on the map". */
export function meetingText(t: Translator['t'], party: Pick<PartyView, 'outing'>) {
  return party.outing.meetingPointName ?? t('party.meeting.point');
}

/**
 * The head of an Invitation (`web-invitation`, `party-answer`): who answered
 * so far, who invites, and the three facts a member decides by — when, for
 * how long, where the Party meets. The title is the page's one heading.
 */
export function PartyHead({
  party,
  now,
  kicker,
}: {
  readonly party: PartyView;
  /** The clock of the device, for "Today" and "Tomorrow"; `null` on the server. */
  readonly now: number | null;
  /** What stands above the title: by default, how many answered. */
  readonly kicker?: string;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const answered = party.members.filter((member) => member.answered).length;
  return (
    <View style={{ gap: space[6] }}>
      <Txt type="caption" tone="ink2">
        {kicker ?? t('party.kicker', { answered, members: party.members.length })}
      </Txt>
      <Txt type="title" role="heading" aria-level={1}>
        {t('party.title', { name: party.organizerName })}
      </Txt>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[16], rowGap: space[4] }}
      >
        <Fact icon="calendar" text={whenText(translator, party, now)} />
        <Fact
          icon="timer"
          text={t('party.duration', { duration: durationText(t, party.outing.durationSeconds) })}
        />
      </View>
      <Fact icon="pin" text={t('party.meeting', { place: meetingText(t, party) })} />
    </View>
  );
}
