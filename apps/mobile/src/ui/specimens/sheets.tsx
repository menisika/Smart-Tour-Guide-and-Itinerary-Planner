import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';

import mapDark from '../../../assets/specimens/map.dark.jpg';
import mapLight from '../../../assets/specimens/map.light.jpg';
import mapSun from '../../../assets/specimens/map.sun.jpg';
import photoOfFourth from '../../../assets/specimens/photo-04.jpg';
import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { Action } from '../controls/Action';
import { Liked } from '../controls/Liked';
import { RoundControl } from '../controls/RoundControl';
import type { IconName } from '../icons.generated';
import { FILL } from '../layout/face';
import { Over } from '../layout/Over';
import { SheetHead } from '../layout/SheetHead';
import { MiniPlayer } from '../player/Mini';
import { Player } from '../player/Player';
import { Board } from '../route/Board';
import { Chart, type ChartStop } from '../route/Chart';
import { kindIcon } from '../route/Thumb';
import { TimetablePane } from '../route/TimetablePane';
import { Ask } from '../sheets/Ask';
import { Dialog } from '../sheets/Dialog';
import { Menu } from '../sheets/Menu';
import { RouteHead } from '../sheets/RouteHead';
import { Sheet } from '../sheets/Sheet';
import { Toast } from '../sheets/Toast';
import { Verdict, type VerdictKind } from '../sheets/Verdict';
import { useTheme } from '../theme/theme';
import type { Scheme } from '../tokens.generated';
import { GuidePage, PlacePage, type GuideHead } from '../story/guide';
import { More } from '../story/guide-more';
import { Source } from '../story/guide-source';
import { StoryText } from '../story/guide-text';
import { format, NBSP } from './format';
import { outingNow, route, sample, stops, type SampleStop } from './sample';
import type { Specimen } from './specimen';
import { PHOTOGRAPH } from './Stage';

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

/** The words of the interface, from design/system/strings.js. */
const WORDS = {
  ru: {
    expand: 'Развернуть',
    fold: 'Свернуть',
    close: 'Закрыть',
    back: 'Назад',
    departure: 'выход',
    comeBack: 'возвращение',
    more: 'Ещё',
    title: 'Архитектура начала XX века, без музеев',
    out: 'Выход',
    backAt: 'Возвращение',
    outside: 'все снаружи',
    seenOutside: 'снаружи',
    theLine: 'Линия прогулки',
    tooLong: 'Не укладывается',
    tight: 'Впритык',
    atPlace: 'Вы уже у этого места?',
    atPlaceNote: 'Сигнал неточный. Рассказ начнётся, когда вы подтвердите.',
    yesStart: 'Да, начать рассказ',
    notYet: 'Ещё нет',
    skip: 'Пропустить место',
    shorten: 'Осталось меньше времени',
    shortenNote: 'пересчитаем маршрут на устройстве',
    coffee: 'Пауза на кофе',
    coffeeNote: 'покажем заведения рядом',
    quietOn: 'Тихий режим',
    quietNote: 'рассказы не начинаются сами',
    sunMode: 'Яркое солнце',
    sunNote: 'сплошные панели, крупнее и контрастнее',
    saver: 'Экономия заряда',
    saverNote: 'плоская карта, без движения',
    finish: 'Завершить прогулку',
    recalculated: 'Маршрут пересчитан',
    undo: 'Вернуть',
    photo: 'Фото',
    noPhoto: 'Свободного фото пока нет · план © OpenStreetMap',
    remove: 'Убрать',
    sourceWork: 'Источник',
    sourceRevision: 'Версия',
    sourceLicence: 'Лицензия',
    made: 'Создано автоматически · проверено куратором',
    themes: ['Архитектура', 'История', 'Парки'],
    settings: 'Прогулка',
    likedName: 'Рассказ понравился?',
    like: 'Да',
    dislike: 'Не очень',
    onTime: 'По графику',
    next: 'Далее',
    rate: '1×',
    speed: 'Скорость 1×',
    back10: 'Назад на 10 секунд',
    play: 'Слушать',
    pause: 'Пауза',
    nextStory: 'Следующий рассказ',
    text: 'Текст рассказа',
    story: 'Рассказ',
    revision: '№',
    places: (n: number) => `${n} ${plural(n, ['место', 'места', 'мест'])}`,
    finishAt: (at: string) => `финиш в ${at}`,
    reserve: (minutes: number) => `запас ${format.duration(minutes, 'ru')}`,
    over: (minutes: number) => `на ${format.duration(minutes, 'ru')} дольше`,
    fits: (budget: number) => `Укладывается в ${format.duration(budget, 'ru')}`,
    budgetOf: (budget: number) => `в ${format.duration(budget, 'ru')}`,
    stay: (until: string) => `здесь до ${until}`,
    visit: (minutes: number) => `на месте ${format.duration(minutes, 'ru')}`,
    article: (article: string) => `«${article}»`,
    source: (work: string, article: string, date: string, licence: string) =>
      `${work}, статья «${article}», версия от ${date}. ${licence}.`,
    date: (iso: string) => {
      const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
      return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
    },
  },
  en: {
    expand: 'Expand',
    fold: 'Fold',
    close: 'Close',
    back: 'Back',
    departure: 'leave',
    comeBack: 'back',
    more: 'More',
    title: 'Early 20th-century architecture, no museums',
    out: 'Leave',
    backAt: 'Back',
    outside: 'all from outside',
    seenOutside: 'outside',
    theLine: 'The line of the outing',
    tooLong: 'Does not fit',
    tight: 'Tight',
    atPlace: 'Are you at this place?',
    atPlaceNote: 'The position is uncertain. The story starts when you confirm.',
    yesStart: 'Yes, start the story',
    notYet: 'Not yet',
    skip: 'Skip this place',
    shorten: 'I have less time',
    shortenNote: 'the route is recalculated on the device',
    coffee: 'Coffee break',
    coffeeNote: 'we show what is near',
    quietOn: 'Quiet mode',
    quietNote: 'stories do not start by themselves',
    sunMode: 'Bright sunlight',
    sunNote: 'solid panes, heavier, higher in contrast',
    saver: 'Battery saver',
    saverNote: 'a flat map, nothing in motion',
    finish: 'Finish the outing',
    recalculated: 'Route recalculated',
    undo: 'Undo',
    photo: 'Photo',
    noPhoto: 'No free photograph yet · plan © OpenStreetMap',
    remove: 'Remove',
    sourceWork: 'Source',
    sourceRevision: 'Revision',
    sourceLicence: 'Licence',
    made: 'Written automatically · verified by a curator',
    themes: ['Architecture', 'History', 'Parks'],
    settings: 'The outing',
    likedName: 'Did you like the story?',
    like: 'Yes',
    dislike: 'Not really',
    onTime: 'On time',
    next: 'Next',
    rate: '1×',
    speed: 'Speed 1×',
    back10: 'Back 10 seconds',
    play: 'Play',
    pause: 'Pause',
    nextStory: 'Next story',
    text: 'Text of the story',
    story: 'Story',
    revision: 'No.',
    places: (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`,
    finishAt: (at: string) => `finish at ${at}`,
    reserve: (minutes: number) => `${format.duration(minutes, 'en')} to spare`,
    over: (minutes: number) => `${format.duration(minutes, 'en')} too long`,
    fits: (budget: number) => `Fits your ${format.duration(budget, 'en')}`,
    budgetOf: (budget: number) => `for ${format.duration(budget, 'en')}`,
    stay: (until: string) => `here until ${until}`,
    visit: (minutes: number) => `${format.duration(minutes, 'en')} at the place`,
    article: (article: string) => `“${article}”`,
    source: (work: string, article: string, date: string, licence: string) =>
      `${work}, “${article}”, revision of ${date}. ${licence}.`,
    date: (iso: string) => {
      const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
      return `${d}${NBSP}${MONTHS[m - 1] ?? ''} ${y}`;
    },
  },
} as const;

function plural(n: number, forms: readonly [string, string, string]): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (ten === 1 && hundred !== 11) return forms[0];
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return forms[1];
  return forms[2];
}

const MAP: Record<Scheme, ImageSourcePropType> = { light: mapLight, dark: mapDark, sun: mapSun };

/** The photographs the components page has, by the order of their Place. */
const PHOTOS: Readonly<Record<number, ImageSourcePropType>> = { 2: PHOTOGRAPH, 4: photoOfFourth };

/** The verdict of the check for a Route held against a budget of time (parts/route.js, `verdict`). */
function verdictOf(lang: Locale, budget: number, total: number) {
  const t = WORDS[lang];
  const reserve = budget - total;
  const kind: VerdictKind = reserve < 0 ? 'stop' : reserve < 10 ? 'warn' : 'ok';
  const lead = kind === 'stop' ? t.tooLong : kind === 'warn' ? t.tight : t.fits(budget);
  const rest = kind === 'stop' ? t.over(-reserve) : t.reserve(reserve);
  return <Verdict kind={kind} lead={lead} rest={rest} />;
}

function chartStops(lang: Locale): ChartStop[] {
  return stops.map((s) => ({
    order: s.order,
    name: s.name[lang],
    why: s.why[lang],
    arrive: s.arrive,
    arriveMin: s.arriveMin,
    leaveMin: s.leaveMin,
    leg: `${format.duration(s.legMinutes, lang)} · ${format.distance(s.legMetres, lang)}`,
    kind: s.kind,
    photo: PHOTOS[s.order],
  }));
}

/** What stands over the whole stage. */
function Over_({ children }: { readonly children: ReactNode }) {
  return <View style={FILL}>{children}</View>;
}

/** A piece of the map, at the top of a screen: the map stays in sight above the guide's page. */
function MapTop({ height }: { readonly height: number }) {
  const theme = useTheme();
  return (
    <Image
      source={MAP[theme.scheme]}
      resizeMode="cover"
      aria-hidden
      alt=""
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}
    />
  );
}

/** A Place without a free photograph is shown by its own plan: a piece of the map with its sign. */
function Plan({ kind }: { readonly kind: IconName }) {
  const theme = useTheme();
  const disc = theme.size.control;
  return (
    <View style={[FILL, { alignItems: 'center', justifyContent: 'center' }]}>
      <Image
        source={MAP[theme.scheme]}
        resizeMode="cover"
        aria-hidden
        alt=""
        style={[FILL, { width: '100%', height: '100%' }]}
      />
      <View
        aria-hidden
        style={{
          width: disc,
          height: disc,
          borderRadius: theme.radius.full,
          backgroundColor: theme.color.marker,
          boxShadow: theme.lift.marker,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={kind} tone="onMarker" />
      </View>
    </View>
  );
}

function headOf(stop: SampleStop, lang: Locale, photo: boolean, fold?: string): GuideHead {
  const t = WORDS[lang];
  const picture = photo ? PHOTOS[stop.order] : undefined;
  return {
    ...(picture === undefined
      ? { plan: <Plan kind={kindIcon(stop.kind)} />, caption: t.noPhoto }
      : {
          photo: picture,
          caption: `${t.photo}: ${stop.photo?.author ?? ''} · ${stop.photo?.licence ?? ''}`,
        }),
    order: stop.order,
    arrive: stop.arrive,
    stay: t.stay(stop.leave),
    ...(fold === undefined ? {} : { fold: { label: fold } }),
  };
}

/** The top of the screen during the Outing: the way back, the board, "more". */
function OutingTop({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const android = theme.system === 'android';
  const minute = outingNow.stop.arriveMin + 1;
  return (
    <View
      style={{
        position: 'absolute',
        top: android ? TOP_BAR.android : TOP_BAR.ios,
        left: TOP_BAR.side,
        right: TOP_BAR.side,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: theme.space[8],
      }}
    >
      <RoundControl icon={android ? 'backAndroid' : 'backIos'} label={t.back} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Board
          status={{ lead: t.onTime, rest: t.finishAt(route.finish) }}
          start={route.start}
          finish={route.finish}
          total={route.totalMinutes}
          minute={minute}
          stops={stops}
        />
      </View>
      <RoundControl icon={android ? 'moreAndroid' : 'moreIos'} label={t.more} />
    </View>
  );
}

const TOP_BAR = { ios: 58, android: 52, side: 14 } as const;
/** The guide's page leaves this much of the map in sight at half height. */
const MAP_HEIGHT = 304;
/** Where the floating player stands from the foot of the screen. */
const PLAYER_FOOT = { ios: 26, android: 30, side: 18 } as const;

function Guide({ lang, variant }: { readonly lang: Locale; readonly variant: string }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const android = theme.system === 'android';
  const full = variant === 'full';
  const stop = outingNow.stop;
  const story = outingNow.story[lang];
  // What was spoken before the sentence before this one has scrolled away.
  const from = Math.max(0, story.current - 1);
  const next = outingNow.next;
  const date = t.date(story.source.revision_date);
  return (
    <View style={[FILL, { backgroundColor: theme.color.mGround }]}>
      <MapTop height={MAP_HEIGHT} />
      <OutingTop lang={lang} />
      <GuidePage
        full={full}
        head={headOf(stop, lang, variant !== 'plan', full ? t.fold : undefined)}
        kind={kindIcon(stop.kind)}
        about={`${stop.built[lang]} · ${t.seenOutside}`}
        name={stop.name[lang]}
        story={
          <StoryText
            sentences={story.sentences}
            current={story.current}
            elapsed={story.elapsed}
            total={story.total}
            from={from}
            large={full}
            mark="1"
          />
        }
        footnote={{
          mark: '1',
          text: t.source(story.source.work, story.source.article, date, story.source.licence),
        }}
        made={{ verified: true, text: t.made }}
      />
      <View
        style={{
          position: 'absolute',
          left: android ? theme.space[12] : PLAYER_FOOT.side,
          right: android ? theme.space[12] : PLAYER_FOOT.side,
          bottom: android ? PLAYER_FOOT.android : PLAYER_FOOT.ios,
        }}
      >
        {full ? (
          <MiniPlayer
            times={`${format.playback(story.elapsed)} / ${format.playback(story.total)}`}
            name={stop.name[lang]}
            played={story.elapsed / story.total}
            playing
            labels={t}
          />
        ) : (
          <Player
            state="playing"
            speed={t.rate}
            voice={{
              elapsed: story.elapsed,
              total: story.total,
              elapsedText: format.playback(story.elapsed),
              totalText: format.playback(story.total),
              label: t.story,
            }}
            labels={t}
            next={{
              order: next.order,
              lead: `${t.next} · ${next.arrive}`,
              name: next.name[lang],
              far: `${format.distance(next.legMetres, lang)} · ${format.duration(next.legMinutes, lang)}`,
            }}
          />
        )}
      </View>
    </View>
  );
}

const SHEET_TOP = 150;
const TOAST_TOP = 54;
const ASK_TOP = 14;
const MENU_TOP = 68;
const STAGE_EDGE = 14;

export const sheetSpecimens: readonly Specimen[] = [
  {
    id: 'route-sheet',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Over_>
          <Sheet expandLabel={t.expand} top={SHEET_TOP}>
            <RouteHead
              title={t.title}
              out={{ label: t.out, time: route.start }}
              back={{ label: t.backAt, time: route.finish }}
              span={format.duration(route.totalMinutes, lang)}
              verdict={verdictOf(lang, route.budgetMinutes, route.totalMinutes)}
              facts={[
                { icon: 'pin', label: t.places(route.stopCount) },
                { icon: 'walk', label: format.distance(route.walkingMetres, lang) },
                { icon: 'eye', label: t.outside },
              ]}
            />
            <Chart
              label={t.theLine}
              stops={chartStops(lang)}
              scale={6}
              until={30}
              total={route.totalMinutes}
              ends={{
                start: route.start,
                finish: route.finish,
                name: route.startName[lang],
                leave: t.departure,
                back: t.comeBack,
                backLeg: format.distance(route.backMetres, lang),
              }}
            />
          </Sheet>
        </Over_>
      );
    },
  },
  {
    id: 'verdicts',
    backdrop: 'bare',
    render: ({ lang }) => <Verdicts lang={lang} />,
  },
  {
    id: 'guide',
    backdrop: 'bare',
    render: ({ lang, variant }) => <Guide lang={lang} variant={variant} />,
  },
  {
    id: 'dialog',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Dialog
          title={t.atPlace}
          lead={outingNow.stop.name[lang]}
          text={t.atPlaceNote}
          yes={t.yesStart}
          no={t.notYet}
        />
      );
    },
  },
  {
    id: 'menu',
    backdrop: 'map',
    render: ({ lang }) => <MoreMenu lang={lang} />,
  },
  {
    id: 'toast',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const again = sample.recalculated.route;
      return (
        <Over_>
          <Toast
            icon="route"
            lead={t.recalculated}
            rest={`${t.finishAt(again.finish)} · ${t.reserve(again.reserveMinutes)}`}
            undo={t.undo}
            style={{ position: 'absolute', top: TOAST_TOP, left: 16, right: 16 }}
          />
        </Over_>
      );
    },
  },
  {
    id: 'place-page',
    backdrop: 'bare',
    render: ({ lang }) => {
      const t = WORDS[lang];
      // The Place whose photograph the components page has: its credit is its own.
      const stop = outingNow.stop;
      return (
        <PlacePage
          head={headOf(stop, lang, true, t.close)}
          kind={kindIcon(stop.kind)}
          about={`${stop.built[lang]} · ${t.seenOutside}`}
          name={stop.name[lang]}
          why={stop.why[lang]}
          facts={[
            { icon: 'eye', label: t.outside },
            { icon: 'clock', label: t.visit(route.visitMinutes) },
          ]}
          actions={<Action kind="plainDanger" icon="trash" label={t.remove} />}
        />
      );
    },
  },
  {
    id: 'source',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const told = outingNow.story[lang];
      const from = told.source;
      return (
        <Over label={t.sourceWork} closeLabel={t.close}>
          <SheetHead title={t.sourceWork} />
          <Source
            quote={told.sentences[told.current]?.text ?? ''}
            rows={[
              { term: t.sourceWork, value: `${from.work}, ${t.article(from.article)}` },
              {
                term: t.sourceRevision,
                value: `${t.date(from.revision_date)} · ${t.revision} ${from.revision}`,
              },
              { term: t.sourceLicence, value: from.licence },
            ]}
            actions={<Action kind="plain" icon="flag" label={t.remove} />}
          />
        </Over>
      );
    },
  },
  {
    id: 'story-more',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const told = outingNow.story[lang];
      return (
        <More
          title={t.themes[0]}
          text={told.sentences[told.sentences.length - 1]?.text ?? ''}
          others={t.settings}
          themes={[
            { label: t.themes[1], on: false },
            { label: t.themes[2], on: false },
          ]}
        />
      );
    },
  },
  {
    id: 'ask',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Over_>
          <Ask
            text={t.likedName}
            style={{ position: 'absolute', top: ASK_TOP, left: 12, right: 12 }}
          >
            <Liked name={t.likedName} value="" labels={{ like: t.like, dislike: t.dislike }} />
          </Ask>
        </Over_>
      );
    },
  },
];

function Verdicts({ lang }: { readonly lang: Locale }) {
  const { space } = useTheme();
  const t = WORDS[lang];
  return (
    <TimetablePane>
      <View style={{ gap: space[16] }}>
        {[180, 170, 150].map((budget) => (
          <View key={budget} style={{ gap: space[12] }}>
            <Txt type="label" tone="ink2">
              {t.budgetOf(budget)}
            </Txt>
            {verdictOf(lang, budget, route.totalMinutes)}
          </View>
        ))}
      </View>
    </TimetablePane>
  );
}

function MoreMenu({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const android = theme.system === 'android';
  return (
    <Over_>
      <View style={{ position: 'absolute', top: STAGE_EDGE, right: STAGE_EDGE }}>
        <RoundControl icon={android ? 'moreAndroid' : 'moreIos'} label={t.more} shown="pressed" />
      </View>
      <Menu
        label={t.more}
        style={{ position: 'absolute', top: MENU_TOP, right: theme.space[12] }}
        items={[
          { icon: 'next', label: t.skip },
          { icon: 'timer', label: t.shorten, note: t.shortenNote },
          { icon: 'cup', label: t.coffee, note: t.coffeeNote },
          'rule',
          { icon: 'quiet', label: t.quietOn, note: t.quietNote },
          { icon: 'sun', label: t.sunMode, note: t.sunNote },
          { icon: 'battery', label: t.saver, note: t.saverNote },
          'rule',
          { icon: 'stop', label: t.finish, is: 'danger' },
        ]}
      />
    </Over_>
  );
}
