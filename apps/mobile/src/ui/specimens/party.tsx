import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View, type ImageSourcePropType } from 'react-native';

import mapDark from '../../../assets/specimens/map.dark.jpg';
import mapLight from '../../../assets/specimens/map.light.jpg';
import mapSun from '../../../assets/specimens/map.sun.jpg';
import photoOther from '../../../assets/specimens/photo-04.jpg';
import { Chat, Composer } from '../party/Chat';
import { Faces } from '../party/Face';
import { MemberRow, Members } from '../party/Members';
import { PartyOption } from '../party/PartyOption';
import { Recap } from '../party/Recap';
import { Review, Stars } from '../party/Review';
import { useTheme } from '../theme/theme';
import type { Scheme } from '../tokens.generated';
import { format } from './format';
import { outingNow, route, stops } from './sample';
import type { Specimen } from './specimen';
import { PHOTOGRAPH } from './Stage';

/**
 * People are named by the data of a screen; a specimen has none, so its two
 * members are named by their roles.
 */
const WORDS = {
  ru: {
    organizer: 'Организатор',
    participant: 'Участник',
    party: 'Компания',
    onTime: 'По графику',
    sent: 'отправлено',
    waiting: 'ждёт сети',
    next: 'Далее',
    guided: 'С гидом',
    themes: ['Архитектура', 'История', 'Парки'],
    vote: { for: 'За', against: 'Против' },
    recalculated: 'Маршрут пересчитан',
    kicker: 'Вариант 1 из 3',
    chat: 'Чат компании',
    send: 'Отправить',
    more: 'Ещё',
    emptyNote:
      'Скажите, сколько есть времени и что хочется увидеть, — соберём прогулку и проверим её.',
    out: 'Выход',
    back: 'Возвращение',
    brand: 'Promenade',
  },
  en: {
    organizer: 'Organizer',
    participant: 'Participant',
    party: 'The party',
    onTime: 'On time',
    sent: 'sent',
    waiting: 'waiting for a network',
    next: 'Next',
    guided: 'With the guide',
    themes: ['Architecture', 'History', 'Parks'],
    vote: { for: 'For', against: 'Against' },
    recalculated: 'Route recalculated',
    kicker: 'Option 1 of 3',
    chat: 'Chat of the party',
    send: 'Send',
    more: 'More',
    emptyNote:
      'Say how long you have and what you would like to see — we plan an outing and check it.',
    out: 'Leave',
    back: 'Back',
    brand: 'Promenade',
  },
} as const;

const places = (n: number, lang: Locale) => {
  if (lang === 'en') return `${n} ${n === 1 ? 'place' : 'places'}`;
  const ten = n % 10;
  const hundred = n % 100;
  const word =
    ten === 1 && hundred !== 11
      ? 'место'
      : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)
        ? 'места'
        : 'мест';
  return `${n} ${word}`;
};

const rateSay = (n: number, lang: Locale) => (lang === 'ru' ? `${n} из 5` : `${n} of 5`);

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** A date as the mockups write it: "14.11.2026", "14 November 2026". */
function date(iso: string, lang: Locale): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  if (lang === 'ru') return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** What was asked for, as a title. */
const asked = (lang: Locale) => {
  const wish = route.wish[lang];
  return `${wish.slice(0, 1).toUpperCase()}${wish.slice(1)}`;
};

const MAP: Record<Scheme, ImageSourcePropType> = { light: mapLight, dark: mapDark, sun: mapSun };

/** The Places of the reference Outing as photographs: the two the components page carries, in turn. */
const PHOTOS: readonly ImageSourcePropType[] = stops.map((_, index) =>
  index % 2 === 0 ? PHOTOGRAPH : photoOther,
);

function Gap() {
  return <View style={{ height: useTheme().space[16] }} />;
}

/** The page with the Chat on it, and under it where one writes, floating. */
function ChatPage({
  children,
  composer,
}: {
  readonly children: ReactNode;
  readonly composer: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View
      style={{
        flexGrow: 1,
        justifyContent: 'space-between',
        backgroundColor: theme.color.surface,
        paddingTop: space[16],
        paddingHorizontal: space[16],
        paddingBottom: theme.system === 'android' ? space[16] : space[12],
        gap: space[24],
      }}
    >
      {children}
      <View style={{ marginHorizontal: space[12] - space[16] }}>{composer}</View>
    </View>
  );
}

function RecapOf({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  return (
    <Recap
      map={MAP[theme.scheme]}
      brand={t.brand}
      kicker={t.kicker}
      title={asked(lang)}
      figures={[
        { label: t.out, value: route.start },
        { label: t.back, value: route.finish },
      ]}
    />
  );
}

export const partySpecimens: readonly Specimen[] = [
  {
    id: 'members',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <>
          <Faces names={[t.organizer, t.participant]} label={t.party} />
          <Gap />
          <Members label={t.party}>
            <MemberRow
              first
              name={t.organizer}
              note={t.onTime}
              mark={{ icon: 'check', word: t.sent }}
              is="ok"
            />
            <MemberRow
              name={t.participant}
              note={t.waiting}
              mark={{ icon: 'walk', word: t.next }}
              is="wait"
            />
          </Members>
        </>
      );
    },
  },
  {
    id: 'party-option',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const first = stops[0];
      return (
        <PartyOption
          name={t.guided}
          line={first === undefined ? '' : first.why[lang]}
          times={`${route.start} — ${route.finish}`}
          facts={`${places(route.stopCount, lang)} · ${format.distance(route.walkingMetres, lang)}`}
          places={PHOTOS.map((photo) => ({ photo, kind: 'museum' }))}
          tags={[
            { member: t.organizer, got: t.themes[0] },
            { member: t.participant, got: t.themes[2] },
          ]}
          chosen
          vote={{ mine: 'for', for: 2, against: 0, labels: t.vote }}
        />
      );
    },
  },
  {
    id: 'chat',
    backdrop: 'bare',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <ChatPage composer={<Composer hint={t.chat} send={t.send} />}>
          <Chat
            label={t.chat}
            lines={[
              { event: t.recalculated },
              { from: t.organizer, text: t.kicker, at: route.checkedAt, reaction: '2' },
              { text: t.onTime, at: route.nowBeforeStart, mine: true },
            ]}
          />
        </ChatPage>
      );
    },
  },
  {
    id: 'review',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <>
          <Stars value={4.6} label={rateSay(5, lang)} />
          <Gap />
          <Review
            author={t.participant}
            date={date(outingNow.story[lang].source.revision_date, lang)}
            rating={4}
            ratingLabel={rateSay(4, lang)}
            text={t.emptyNote}
            more={t.more}
          />
        </>
      );
    },
  },
  {
    id: 'recap',
    backdrop: 'page',
    render: ({ lang }) => <RecapOf lang={lang} />,
  },
];
