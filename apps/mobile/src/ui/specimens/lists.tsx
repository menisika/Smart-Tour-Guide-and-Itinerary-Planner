import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';

import mapDark from '../../../assets/specimens/map.dark.jpg';
import mapLight from '../../../assets/specimens/map.light.jpg';
import mapSun from '../../../assets/specimens/map.sun.jpg';
import photo4 from '../../../assets/specimens/photo-04.jpg';
import { Txt } from '../base/Txt';
import { Journal } from '../lists/Journal';
import { ListTitle } from '../lists/ListTitle';
import { Log } from '../lists/Log';
import { PlaceRow } from '../lists/PlaceRow';
import { Points } from '../lists/Points';
import { Reading } from '../lists/Reading';
import { SavedRoute } from '../lists/SavedRoute';
import { SettingList } from '../lists/Settings';
import { Chart } from '../route/Chart';
import { Thumb } from '../route/Thumb';
import { TimetablePane } from '../route/TimetablePane';
import { useTheme } from '../theme/theme';
import type { Scheme } from '../tokens.generated';
import { format } from './format';
import { route, sample, stops } from './sample';
import type { Specimen } from './specimen';
import { PHOTOGRAPH } from './Stage';

/** Russian picks one of three forms of a noun by the number before it. */
function plural(n: number, [one, few, many]: readonly [string, string, string]): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (ten === 1 && hundred !== 11) return one;
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return few;
  return many;
}

export const WORDS = {
  ru: {
    title: 'Архитектура начала XX века, без музеев',
    onTime: 'По графику',
    finishAt: (at: string) => `финиш в ${at}`,
    skipped: 'пропущено',
    theLine: 'Линия прогулки',
    settings: 'Прогулка',
    storyLanguage: 'Язык рассказов',
    language: 'Русский',
    packName: 'Пакет маршрута',
    megabytes: 'МБ',
    sunMode: 'Яркое солнце',
    sunNote: 'сплошные панели, крупнее и контрастнее',
    chat: 'Чат компании',
    askGuide: 'Спросить гида',
    partyPositions: 'Где сейчас компания',
    needsNetwork: 'нужна сеть',
    moveUp: 'Выше',
    moveDown: 'Ниже',
    remove: 'Убрать',
    visit: (minutes: number) => `на месте ${format.duration(minutes, 'ru')}`,
    journal: 'Журнал',
    journalItems: ['Посещение', 'Оценка рассказа'],
    sent: 'отправлено',
    waiting: 'ждёт сети',
    themes: ['Архитектура', 'История', 'Парки'],
    inside: 'Заходить внутрь',
    budgetNote: 'шаг 15 минут',
    recalculated: 'Маршрут пересчитан',
    places: (n: number) => `${n} ${plural(n, ['место', 'места', 'мест'])}`,
  },
  en: {
    title: 'Early 20th-century architecture, no museums',
    onTime: 'On time',
    finishAt: (at: string) => `finish at ${at}`,
    skipped: 'skipped',
    theLine: 'The line of the outing',
    settings: 'The outing',
    storyLanguage: 'Language of the stories',
    language: 'English',
    packName: 'Route pack',
    megabytes: 'MB',
    sunMode: 'Bright sunlight',
    sunNote: 'solid panes, heavier, higher in contrast',
    chat: 'Chat of the party',
    askGuide: 'Ask the guide',
    partyPositions: 'Where the party is now',
    needsNetwork: 'needs a network',
    moveUp: 'Move up',
    moveDown: 'Move down',
    remove: 'Remove',
    visit: (minutes: number) => `${format.duration(minutes, 'en')} at the place`,
    journal: 'Journal',
    journalItems: ['A visit', 'Rating of a story'],
    sent: 'sent',
    waiting: 'waiting for a network',
    themes: ['Architecture', 'History', 'Parks'],
    inside: 'Go inside',
    budgetNote: 'in steps of 15 minutes',
    recalculated: 'Route recalculated',
    places: (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`,
  },
} as const satisfies Record<Locale, Record<string, unknown>>;

/**
 * The photograph a specimen shows for a Place. The components page carries
 * two of the photographs of the reference Outing; the other Places borrow one
 * of them, since a specimen shows how a photograph stands, not which.
 */
export function photoOf(order: number): ImageSourcePropType {
  if (order === 4) return photo4;
  if (order === 2) return PHOTOGRAPH;
  return order % 2 === 0 ? PHOTOGRAPH : photo4;
}

const MAP: Record<Scheme, ImageSourcePropType> = { light: mapLight, dark: mapDark, sun: mapSun };

/** What stands on the solid page: Android's page has narrower margins. */
export function OnPage({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ marginHorizontal: theme.system === 'android' ? -theme.space[4] : 0 }}>
      {children}
    </View>
  );
}

/** A Route as a small picture: the map with its line; an Outing that is over has a walked, grey line. */
function LineMap({ walked }: { readonly walked: boolean }) {
  const theme = useTheme();
  return (
    <Image
      source={MAP[theme.scheme]}
      alt=""
      resizeMode="cover"
      style={{
        width: '100%',
        height: '100%',
        ...(walked ? { filter: 'grayscale(1)', opacity: 0.8 } : {}),
      }}
    />
  );
}

function SavedPair({ lang }: { readonly lang: Locale }) {
  const { space } = useTheme();
  const t = WORDS[lang];
  const facts = `${t.places(route.stopCount)} · ${format.distance(route.walkingMetres, lang)}`;
  return (
    <OnPage>
      <View style={{ gap: space[10] }}>
        {[false, true].map((walked) => (
          <SavedRoute
            key={String(walked)}
            map={<LineMap walked={walked} />}
            title={t.title}
            times={`${route.start} — ${route.finish}`}
            facts={facts}
          />
        ))}
      </View>
    </OnPage>
  );
}

function ChartSpecimen({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const again = sample.recalculated;
  const shown = again.stops.filter((s) => s.order >= 5 && s.order <= 10);
  const from = (shown[0]?.arriveMin ?? 0) - 6;
  const textScale = theme.scaled(1, 'body');
  const second = shown[1];
  return (
    <TimetablePane>
      <Txt type="label" tone="ink2">
        {`${t.onTime} · ${t.finishAt(again.route.finish)}`}
      </Txt>
      <View style={{ height: Math.round(430 * textScale), overflow: 'hidden' }}>
        <Chart
          label={t.theLine}
          scale={6 * textScale}
          until={76}
          minute={(second?.arriveMin ?? from) - from + 3}
          skipped={{
            order: again.skipped.order,
            name: again.skipped.name[lang],
            before: again.skipped.order + 1,
            word: t.skipped,
          }}
          stops={shown.map((s) => ({
            order: s.order,
            name: s.name[lang],
            why: s.why[lang],
            arrive: s.arrive,
            arriveMin: s.arriveMin - from,
            leaveMin: s.leaveMin - from,
            leg: `${format.duration(s.legMinutes, lang)} · ${format.distance(s.legMetres, lang)}`,
            kind: s.kind,
            photo: photoOf(s.order),
          }))}
        />
      </View>
    </TimetablePane>
  );
}

export const listSpecimens: readonly Specimen[] = [
  {
    id: 'chart',
    backdrop: 'bare',
    render: ({ lang }) => <ChartSpecimen lang={lang} />,
  },
  {
    id: 'rows',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <OnPage>
          <SettingList
            title={t.settings}
            rows={[
              { icon: 'globe', label: t.storyLanguage, value: t.language },
              {
                icon: 'pack',
                label: t.packName,
                value: `${route.packMegabytes} ${t.megabytes}`,
              },
              { icon: 'sun', label: t.sunMode, note: t.sunNote },
              { icon: 'chat', label: t.chat, off: t.needsNetwork },
              { icon: 'mic', label: t.askGuide, off: t.needsNetwork },
              { icon: 'people', label: t.partyPositions, off: t.needsNetwork },
            ]}
          />
        </OnPage>
      );
    },
  },
  {
    id: 'places',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <OnPage>
          <View role="list">
            {stops.slice(0, 3).map((s, i) => (
              <PlaceRow
                key={s.order}
                order={s.order}
                name={s.name[lang]}
                time={`${s.arrive} · ${t.visit(route.visitMinutes)}`}
                kind={s.kind}
                // The third is shown as a Place without a photograph.
                photo={i === 2 ? undefined : photoOf(s.order)}
                moveUp={t.moveUp}
                moveDown={t.moveDown}
                remove={t.remove}
                first={i === 0}
              />
            ))}
          </View>
        </OnPage>
      );
    },
  },
  {
    id: 'journal',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const [first, second] = stops;
      const [visit, rating] = t.journalItems;
      if (first === undefined || second === undefined) return null;
      return (
        <OnPage>
          <ListTitle>{t.journal}</ListTitle>
          <Journal
            label={t.journal}
            sent={t.sent}
            waiting={t.waiting}
            entries={[
              { at: first.arrive, label: `${visit} · ${first.name[lang]}`, sent: true },
              { at: second.arrive, label: `${visit} · ${second.name[lang]}`, sent: false },
              { at: second.leave, label: rating, sent: false },
            ]}
          />
        </OnPage>
      );
    },
  },
  {
    id: 'reading',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const wish = route.wish[lang];
      return (
        <OnPage>
          <Reading
            remove={t.remove}
            rows={[
              { icon: 'building', label: t.themes[0], from: wish },
              { icon: 'museum', label: t.inside, from: wish, is: 'hard' },
              { icon: 'question', label: t.themes[2], from: wish, is: 'unsure' },
              { icon: 'person', label: t.settings, from: t.budgetNote, fixed: true },
            ]}
          />
        </OnPage>
      );
    },
  },
  {
    id: 'log',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const place = stops[1];
      if (place === undefined) return null;
      return (
        <OnPage>
          <Log
            entries={[
              {
                at: route.checkedAt,
                label: place.name[lang],
                note: t.sent,
                icon: 'check',
                media: <Thumb photo={photoOf(place.order)} kind={place.kind} size={44} />,
                is: 'ok',
              },
              { at: route.nowBeforeStart, label: t.recalculated, note: t.waiting, is: 'now' },
            ]}
          />
        </OnPage>
      );
    },
  },
  {
    id: 'saved',
    backdrop: 'page',
    render: ({ lang }) => <SavedPair lang={lang} />,
  },
  {
    id: 'points',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <OnPage>
          <Points
            items={[
              { icon: 'pack', text: t.packName },
              { icon: 'sync', text: t.journal },
            ]}
          />
        </OnPage>
      );
    },
  },
];
