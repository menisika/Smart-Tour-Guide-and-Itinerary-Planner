import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Ahead } from '../route/Ahead';
import { Board, type StatusProps } from '../route/Board';
import { Figures } from '../route/Figures';
import { TimetablePane } from '../route/TimetablePane';
import { Variant, Variants } from '../route/Variants';
import { format } from './format';
import { OnPage, photoOf, WORDS as LIST_WORDS } from './lists';
import { outingNow, route, sample, stops } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: {
    onTime: 'По графику',
    finishAt: (at: string) => `финиш в ${at}`,
    behind: (minutes: number) => `Отстаём на ${format.duration(minutes, 'ru')}`,
    offRoute: 'Вы отошли от маршрута',
    toLine: (distance: string) => `до линии ${distance}`,
    held: 'Прогулка на паузе',
    resume: 'Продолжить',
    guided: 'С гидом',
    quiet: 'Тихий',
    theLine: 'Линия прогулки',
    out: 'Выход',
    back: 'Возвращение',
    next: 'Далее',
    reserve: (minutes: number) => `запас ${format.duration(minutes, 'ru')}`,
  },
  en: {
    onTime: 'On time',
    finishAt: (at: string) => `finish at ${at}`,
    behind: (minutes: number) => `${format.duration(minutes, 'en')} behind`,
    offRoute: 'You are off the route',
    toLine: (distance: string) => `${distance} to the line`,
    held: 'The outing is paused',
    resume: 'Resume',
    guided: 'With the guide',
    quiet: 'Quiet',
    theLine: 'The line of the outing',
    out: 'Leave',
    back: 'Back',
    next: 'Next',
    reserve: (minutes: number) => `${format.duration(minutes, 'en')} to spare`,
  },
} as const satisfies Record<Locale, Record<string, unknown>>;

/** The lateness and the distance of the second and third states are samples of a state, not measurements. */
const SAMPLE_LATE_MINUTES = 6;
const SAMPLE_OFF_METRES = 120;

/** What floats at the top of a screen, over the map. */
function Top({ children }: { readonly children: ReactNode }) {
  return <View style={{ position: 'absolute', top: 14, left: 14, right: 14 }}>{children}</View>;
}

function statusOf(variant: string, lang: Locale): StatusProps {
  const t = WORDS[lang];
  switch (variant) {
    case 'warn':
      return {
        kind: 'warn',
        lead: t.behind(SAMPLE_LATE_MINUTES),
        rest: t.finishAt(format.clockPlus(route.finish, SAMPLE_LATE_MINUTES)),
      };
    case 'stop':
      return {
        kind: 'stop',
        lead: t.offRoute,
        rest: t.toLine(format.distance(SAMPLE_OFF_METRES, lang)),
      };
    case 'held':
      return { kind: 'held', lead: t.held, rest: t.resume };
    default:
      return { lead: t.onTime, rest: t.finishAt(route.finish) };
  }
}

export const progressSpecimens: readonly Specimen[] = [
  {
    id: 'board',
    backdrop: 'map',
    render: ({ lang, variant }) => (
      <Top>
        <Board
          status={statusOf(variant, lang)}
          start={route.start}
          finish={route.finish}
          total={route.totalMinutes}
          minute={outingNow.stop.arriveMin + 1}
          stops={stops}
        />
      </Top>
    ),
  },
  {
    id: 'variants',
    backdrop: 'bare',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const places = LIST_WORDS[lang].places;
      const options = [
        { name: t.guided, why: stops[0]?.why[lang] ?? '', route, stops, chosen: true },
        {
          name: t.quiet,
          why: stops[1]?.why[lang] ?? '',
          route: sample.recalculated.route,
          stops: sample.recalculated.stops,
          chosen: false,
        },
      ];
      return (
        <TimetablePane>
          <Variants label={t.theLine}>
            {options.map((option) => (
              <Variant
                key={option.name}
                name={option.name}
                why={option.why}
                times={`${option.route.start} — ${option.route.finish}`}
                facts={`${places(option.route.stopCount)} · ${format.distance(option.route.walkingMetres, lang)}`}
                reserve={t.reserve(option.route.reserveMinutes)}
                places={option.stops.map((s) => ({ kind: s.kind, photo: photoOf(s.order) }))}
                chosen={option.chosen}
              />
            ))}
          </Variants>
        </TimetablePane>
      );
    },
  },
  {
    id: 'figures',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <OnPage>
          <Figures
            items={[
              { label: t.out, value: route.start },
              { label: t.back, value: route.finish },
              { label: t.theLine, value: format.distance(route.walkingMetres, lang) },
            ]}
          />
        </OnPage>
      );
    },
  },
  {
    id: 'ahead',
    backdrop: 'map',
    render: ({ lang, variant }) => {
      const t = WORDS[lang];
      const next = outingNow.next;
      const is = variant === 'warn' || variant === 'stop' ? variant : undefined;
      const note =
        variant === 'warn'
          ? t.behind(SAMPLE_LATE_MINUTES)
          : variant === 'stop'
            ? t.offRoute
            : t.onTime;
      return (
        <Ahead
          order={next.order}
          name={next.name[lang]}
          lead={`${t.next} · ${next.arrive}`}
          kind={next.kind}
          photo={photoOf(next.order)}
          distance={format.distance(next.legMetres, lang)}
          note={`${format.duration(next.legMinutes, lang)} · ${note}`}
          {...(is === undefined ? {} : { is })}
        />
      );
    },
  },
];
