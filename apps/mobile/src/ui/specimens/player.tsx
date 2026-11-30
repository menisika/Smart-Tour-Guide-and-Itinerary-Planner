import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { MiniPlayer } from '../player/Mini';
import { Player, type PlayerState } from '../player/Player';
import { useTheme } from '../theme/theme';
import { format } from './format';
import { outingNow } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: {
    next: 'Далее',
    speed: 'Скорость 1×',
    rate: '1×',
    back10: 'Назад на 10 секунд',
    play: 'Слушать',
    pause: 'Пауза',
    nextStory: 'Следующий рассказ',
    text: 'Текст рассказа',
    position: 'Рассказ',
    preparing: 'Рассказ ещё готовится',
    preparingNote: 'Маршрут и карта уже работают',
    quiet: 'Тихий режим',
    quietNote: 'рассказы не начинаются сами',
  },
  en: {
    next: 'Next',
    speed: 'Speed 1×',
    rate: '1×',
    back10: 'Back 10 seconds',
    play: 'Play',
    pause: 'Pause',
    nextStory: 'Next story',
    text: 'Text of the story',
    position: 'Story',
    preparing: 'This story is still being prepared',
    preparingNote: 'The route and the map already work',
    quiet: 'Quiet mode',
    quietNote: 'stories do not start by themselves',
  },
} as const satisfies Record<Locale, Record<string, string>>;

/** The guide's page under the player: the solid page, with the player floating over its foot. */
function OverPage({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  const side = theme.system === 'android' ? theme.space[12] : 18;
  return (
    <View
      style={{
        flexGrow: 1,
        justifyContent: 'flex-end',
        backgroundColor: theme.color.surface,
        paddingHorizontal: side,
        paddingBottom: theme.space[12],
        paddingTop: theme.space[16],
      }}
    >
      {children}
    </View>
  );
}

function isState(variant: string): variant is PlayerState {
  return ['playing', 'paused', 'ended', 'preparing', 'quiet'].includes(variant);
}

export const playerSpecimens: readonly Specimen[] = [
  {
    id: 'player',
    backdrop: 'bare',
    render: ({ lang, variant }) => {
      const t = WORDS[lang];
      const state: PlayerState = isState(variant) ? variant : 'playing';
      const story = outingNow.story[lang];
      const elapsed = state === 'ended' ? story.total : story.elapsed;
      const next = outingNow.next;
      return (
        <OverPage>
          <Player
            state={state}
            speed={t.rate}
            voice={{
              elapsed,
              total: story.total,
              elapsedText: format.playback(elapsed),
              totalText: format.playback(story.total),
              label: t.position,
            }}
            {...(state === 'preparing'
              ? { note: { lead: t.preparing, rest: t.preparingNote } }
              : state === 'quiet'
                ? { note: { lead: t.quiet, rest: t.quietNote } }
                : {})}
            labels={t}
            next={{
              order: next.order,
              lead: `${t.next} · ${next.arrive}`,
              name: next.name[lang],
              far: `${format.distance(next.legMetres, lang)} · ${format.duration(next.legMinutes, lang)}`,
            }}
          />
        </OverPage>
      );
    },
  },
  {
    id: 'mini',
    backdrop: 'bare',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const story = outingNow.story[lang];
      return (
        <OverPage>
          <MiniPlayer
            times={`${format.playback(story.elapsed)} / ${format.playback(story.total)}`}
            name={outingNow.stop.name[lang]}
            played={story.elapsed / story.total}
            playing
            labels={t}
          />
        </OverPage>
      );
    },
  },
];
