import type { Locale } from '@promenade/i18n';

import { Txt } from '../base/Txt';
import { Bar } from '../layout/Bar';
import { weight } from '../layout/face';
import { Heading } from '../layout/Heading';
import { Hero } from '../layout/Hero';
import { Page } from '../layout/Page';
import { LockScreen } from '../platform/LockScreen';
import { Tabs } from '../platform/Tabs';
import { format } from './format';
import { outingNow, route, stops } from './sample';
import type { Specimen } from './specimen';
import { PHOTOGRAPH } from './Stage';

/** The words of the interface, from design/system/strings.js. */
const WORDS = {
  ru: {
    tabsName: 'Разделы',
    tabs: ['Спланировать', 'Маршруты', 'Профиль'],
    back: 'Назад',
    onTime: 'По графику',
    next: 'Далее',
    photo: 'Фото',
    kicker: 'Вариант 1 из 3',
    emptyNote:
      'Скажите, сколько есть времени и что хочется увидеть, — соберём прогулку и проверим её.',
    journal: 'Журнал',
    settings: 'Прогулка',
    finishAt: (at: string) => `финиш в ${at}`,
  },
  en: {
    tabsName: 'Sections',
    tabs: ['Plan', 'Routes', 'Profile'],
    back: 'Back',
    onTime: 'On time',
    next: 'Next',
    photo: 'Photo',
    kicker: 'Option 1 of 3',
    emptyNote:
      'Say how long you have and what you would like to see — we plan an outing and check it.',
    journal: 'Journal',
    settings: 'The outing',
    finishAt: (at: string) => `finish at ${at}`,
  },
} as const;

/** The name of the application, as the system shows it on the lock screen. */
const APP = 'Promenade';
const HERO_HEIGHT = 232;

export const navigationSpecimens: readonly Specimen[] = [
  {
    id: 'tabs',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Tabs
          label={t.tabsName}
          chosen={0}
          items={[
            { label: t.tabs[0], icon: 'route' },
            { label: t.tabs[1], icon: 'bookmark' },
            { label: t.tabs[2], icon: 'person' },
          ]}
        />
      );
    },
  },
  {
    id: 'lock',
    backdrop: 'bare',
    render: ({ lang }) => <Lock lang={lang} />,
  },
  {
    id: 'page-head',
    backdrop: 'bare',
    render: ({ lang, variant }) => {
      const t = WORDS[lang];
      const stop = outingNow.stop;
      if (variant === 'photo') {
        return (
          <Page
            heroHeight={HERO_HEIGHT}
            hero={
              <Hero
                source={PHOTOGRAPH}
                height={HERO_HEIGHT}
                kicker={t.kicker}
                title={stop.name[lang]}
                credit={`${t.photo}: ${stop.photo.author} · ${stop.photo.licence}`}
              />
            }
            bar={<Bar leadLabel={t.back} overPhoto />}
          >
            <Txt type="label" tone="ink2" style={weight(500)}>
              {t.emptyNote}
            </Txt>
          </Page>
        );
      }
      return (
        <Page bar={<Bar title={t.journal} leadLabel={t.back} />}>
          <Heading title={t.settings} note={t.emptyNote} />
        </Page>
      );
    },
  },
];

function Lock({ lang }: { readonly lang: Locale }) {
  const t = WORDS[lang];
  const now = outingNow;
  const story = now.story[lang];
  const minute = now.stop.arriveMin + 1;
  const done = stops.filter((s) => s.leaveMin <= minute).length;
  const distance = format.distance(now.next.legMetres, lang);
  return (
    <LockScreen
      clock={now.clock}
      app={APP}
      status={t.onTime}
      finish={t.finishAt(route.finish)}
      next={{
        order: now.next.order,
        lead: `${t.next} · ${now.next.arrive}`,
        name: now.next.name[lang],
        distance,
      }}
      notice={{
        title: `${t.next}: ${now.next.name[lang]}`,
        line: `${distance} · ${format.duration(now.next.legMinutes, lang)} · ${t.finishAt(route.finish)}`,
      }}
      progress={{
        start: route.start,
        finish: route.finish,
        total: route.totalMinutes,
        minute,
        stops,
        label: `${done} / ${stops.length}, ${route.start} – ${route.finish}`,
      }}
      track={{
        title: now.stop.name[lang],
        subtitle: `${APP} · ${now.stop.order} / ${stops.length}`,
        photo: PHOTOGRAPH,
        elapsed: format.playback(story.elapsed),
        total: format.playback(story.total),
        played: story.elapsed / story.total,
      }}
    />
  );
}
