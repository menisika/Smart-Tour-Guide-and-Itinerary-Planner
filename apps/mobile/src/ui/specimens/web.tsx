import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View, type ImageSourcePropType } from 'react-native';

import mapDark from '../../../assets/specimens/map.dark.jpg';
import mapLight from '../../../assets/specimens/map.light.jpg';
import mapSun from '../../../assets/specimens/map.sun.jpg';
import photoOther from '../../../assets/specimens/photo-04.jpg';
import { Txt } from '../base/Txt';
import { Action } from '../controls/Action';
import { CodeField } from '../controls/CodeField';
import { Heading } from '../layout/Heading';
import { Chart, type ChartStop } from '../route/Chart';
import { RouteHead } from '../sheets/RouteHead';
import { Verdict } from '../sheets/Verdict';
import { useTheme } from '../theme/theme';
import type { Scheme } from '../tokens.generated';
import { Letter } from '../web/Letter';
import { LinkPicture, LinkPreview, Messenger } from '../web/LinkPreview';
import { PanelAction, WebCard, WebPanel } from '../web/Panel';
import { MapCredit, WebNav } from '../web/WebNav';
import { format } from './format';
import { route, stops } from './sample';
import type { Specimen } from './specimen';
import { PHOTOGRAPH } from './Stage';

const WORDS = {
  ru: {
    brand: 'Promenade',
    languages: { current: 'Рус', other: 'Eng' },
    open: 'Открыть в приложении',
    out: 'Выход',
    back: 'Возвращение',
    fits: 'Укладывается в',
    reserve: 'запас',
    outside: 'все снаружи',
    departure: 'выход',
    theLine: 'Линия прогулки',
    pack: 'Пакет',
    megabytes: 'МБ',
    playStory: 'Послушать рассказ',
    failed: 'Не получилось построить маршрут',
    failedNote: 'Запрос сохранён. Попробуйте ещё раз или измените его.',
    retry: 'Повторить',
    outing: 'Прогулка',
    kicker: 'Вариант 1 из 3',
    codeName: 'Код из шести цифр',
    noReply: 'no-reply@promenade.example',
    host: 'promenade.example',
    osm: '© OpenStreetMap',
  },
  en: {
    brand: 'Promenade',
    languages: { current: 'Eng', other: 'Рус' },
    open: 'Open in the app',
    out: 'Leave',
    back: 'Back',
    fits: 'Fits your',
    reserve: 'to spare',
    outside: 'all from outside',
    departure: 'leave',
    theLine: 'The line of the outing',
    pack: 'Pack',
    megabytes: 'MB',
    playStory: 'Play the story',
    failed: 'The route could not be built',
    failedNote: 'Your request is kept. Try again, or change it.',
    retry: 'Try again',
    outing: 'The outing',
    kicker: 'Option 1 of 3',
    codeName: 'Six-digit code',
    noReply: 'no-reply@promenade.example',
    host: 'promenade.example',
    osm: '© OpenStreetMap',
  },
} as const;

/** The digits of a code in a letter: a sample. */
const SAMPLE_CODE = '482913';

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

/** What was asked for, as a title. */
const asked = (lang: Locale) => {
  const wish = route.wish[lang];
  return `${wish.slice(0, 1).toUpperCase()}${wish.slice(1)}`;
};

const MAP: Record<Scheme, ImageSourcePropType> = { light: mapLight, dark: mapDark, sun: mapSun };

function chartStops(lang: Locale): ChartStop[] {
  return stops.map((s, index) => ({
    order: s.order,
    name: s.name[lang],
    why: s.why[lang],
    arrive: s.arrive,
    arriveMin: s.arriveMin,
    leaveMin: s.leaveMin,
    leg: `${format.duration(s.legMinutes, lang)} · ${format.distance(s.legMetres, lang)}`,
    kind: s.kind,
    photo: index % 2 === 0 ? photoOther : PHOTOGRAPH,
  }));
}

/** The code stands a step below the sentence before it. */
function Below({ children }: { readonly children: ReactNode }) {
  return <View style={{ marginTop: useTheme().space[16] }}>{children}</View>;
}

/** What stands over the whole window. */
function Window({ children }: { readonly children: ReactNode }) {
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>{children}</View>
  );
}

/** The chart drawn from the start: its first row is where the Outing leaves from. */
function ChartFromStart({ lang }: { readonly lang: Locale }) {
  const { space } = useTheme();
  const t = WORDS[lang];
  return (
    <View style={{ marginTop: space[10] }}>
      <Chart
        label={t.theLine}
        stops={chartStops(lang)}
        scale={6}
        until={24}
        total={route.totalMinutes}
        ends={{
          start: route.start,
          finish: route.finish,
          name: route.startName[lang],
          leave: t.departure,
          back: t.back,
          backLeg: format.distance(route.backMetres, lang),
        }}
      />
    </View>
  );
}

function PanelPage({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const reserve = route.budgetMinutes - route.totalMinutes;
  return (
    <Window>
      <View style={{ position: 'absolute', right: theme.space[16], top: theme.space[16] }}>
        <WebNav name={t.brand} languages={t.languages} action={t.open} />
      </View>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: theme.space[8],
          alignItems: 'center',
        }}
      >
        <MapCredit text={t.osm} />
      </View>
      <WebPanel
        foot={
          <>
            <PanelAction>
              <Action
                kind="second"
                icon="download"
                label={t.pack}
                value={`${route.packMegabytes} ${t.megabytes}`}
              />
            </PanelAction>
            <PanelAction>
              <Action kind="second" icon="headphones" label={t.playStory} />
            </PanelAction>
          </>
        }
      >
        <RouteHead
          wide
          title={asked(lang)}
          out={{ label: t.out, time: route.start }}
          back={{ label: t.back, time: route.finish }}
          span={format.duration(route.totalMinutes, lang)}
          verdict={
            <Verdict
              kind="ok"
              lead={`${t.fits} ${format.duration(route.budgetMinutes, lang)}`}
              rest={
                lang === 'ru'
                  ? `${t.reserve} ${format.duration(reserve, lang)}`
                  : `${format.duration(reserve, lang)} ${t.reserve}`
              }
            />
          }
          facts={[
            { icon: 'pin', label: places(route.stopCount, lang) },
            { icon: 'walk', label: format.distance(route.walkingMetres, lang) },
            { icon: 'eye', label: t.outside },
          ]}
        />
        <ChartFromStart lang={lang} />
      </WebPanel>
    </Window>
  );
}

function LinkPage({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const length = format.duration(route.totalMinutes, lang);
  return (
    <Messenger
      title={t.outing}
      people={places(route.stopCount, lang)}
      messages={[
        {
          text: t.kicker,
          at: route.checkedAt,
          link: (
            <LinkPreview
              picture={
                <LinkPicture
                  map={MAP[theme.scheme]}
                  brand={t.brand}
                  kicker={t.theLine}
                  title={asked(lang)}
                  figure={length}
                  note={format.distance(route.walkingMetres, lang)}
                />
              }
              title={asked(lang)}
              text={`${places(route.stopCount, lang)} · ${length}`}
              host={t.host}
            />
          ),
        },
      ]}
    />
  );
}

export const webSpecimens: readonly Specimen[] = [
  {
    id: 'web-panel',
    backdrop: 'map',
    render: ({ lang }) => <PanelPage lang={lang} />,
  },
  {
    id: 'web-card',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Window>
          <WebCard label={t.failed}>
            <Heading title={t.failed} note={t.failedNote} />
            <View style={{ alignItems: 'flex-start' }}>
              <Action icon="reload" label={t.retry} />
            </View>
          </WebCard>
        </Window>
      );
    },
  },
  {
    id: 'link-preview',
    backdrop: 'bare',
    render: ({ lang }) => <LinkPage lang={lang} />,
  },
  {
    id: 'letter',
    backdrop: 'bare',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Letter from={t.brand} address={t.noReply} subject={t.codeName} brand={t.brand}>
          <Txt type="body">{t.codeName}</Txt>
          <Below>
            <CodeField name={t.codeName} digits={SAMPLE_CODE} />
          </Below>
        </Letter>
      );
    },
  },
];
