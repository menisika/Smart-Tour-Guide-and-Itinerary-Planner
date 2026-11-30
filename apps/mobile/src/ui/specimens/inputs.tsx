import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Chips } from '../controls/Chips';
import { CodeField } from '../controls/CodeField';
import { Field } from '../controls/Field';
import { Liked } from '../controls/Liked';
import { Options } from '../controls/Options';
import { Rating } from '../controls/Rating';
import { Stepper } from '../controls/Stepper';
import { Switch } from '../controls/Switch';
import { Taste } from '../controls/Taste';
import { useTheme } from '../theme/theme';
import { format } from './format';
import { route } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: {
    wishName: 'Что хочется увидеть',
    wishHint: 'Своими словами: эпоха, настроение, чего не надо',
    wishNote: 'Покажем, как поняли пожелание, до расчёта маршрута',
    wishWrong: 'Напишите пожелание или выберите темы ниже',
    budgetName: 'Сколько есть времени',
    budgetNote: 'шаг 15 минут',
    less: 'Меньше',
    more: 'Больше',
    autoStart: 'Рассказы начинаются сами',
    autoStartNote: 'По прибытии, даже с заблокированным экраном',
    wifiOnly: 'Скачивать только по Wi-Fi',
    storyLanguage: 'Язык рассказов',
    themes: ['Архитектура', 'История', 'Парки'],
    tasteSay: { like: 'нравится', neutral: 'нейтрально', dislike: 'не интересно' },
    rateName: 'Оценка прогулки',
    rateSay: (n: number) => `${n} из 5`,
    likedName: 'Рассказ понравился?',
    likedLabels: { like: 'Да', dislike: 'Не очень' },
    codeName: 'Код из шести цифр',
  },
  en: {
    wishName: 'What would you like to see',
    wishHint: 'In your own words: a period, a mood, what to leave out',
    wishNote: 'We show how we understood it before the route is calculated',
    wishWrong: 'Write a wish or choose themes below',
    budgetName: 'How long do you have',
    budgetNote: 'in steps of 15 minutes',
    less: 'Less',
    more: 'More',
    autoStart: 'Stories start by themselves',
    autoStartNote: 'On arrival, even with the screen locked',
    wifiOnly: 'Download on Wi-Fi only',
    storyLanguage: 'Language of the stories',
    themes: ['Architecture', 'History', 'Parks'],
    tasteSay: { like: 'liked', neutral: 'neutral', dislike: 'not interested' },
    rateName: 'Rating of the outing',
    rateSay: (n: number) => `${n} of 5`,
    likedName: 'Did you like the story?',
    likedLabels: { like: 'Yes', dislike: 'Not really' },
    codeName: 'Six-digit code',
  },
} as const satisfies Record<Locale, Record<string, unknown>>;

/** The languages of the stories, each written in itself: the same words in either interface. */
const LANGUAGES = [
  { label: 'Русский', lang: 'ru' },
  { label: 'English', lang: 'en' },
] as const;

/** How much of the Wish the field being written in holds (design/system/specimens.js). */
const TYPED = 24;
/** The digits of a code partly entered: a sample. */
const DIGITS = '482';

function Gap() {
  const { space } = useTheme();
  return <View style={{ height: space[16] }} />;
}

function Stack({ children }: { readonly children: ReactNode }) {
  const { space } = useTheme();
  return <View style={{ gap: space[12] }}>{children}</View>;
}

export const inputSpecimens: readonly Specimen[] = [
  {
    id: 'field',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      const wish = route.wish[lang];
      return (
        <Stack>
          <Field name={t.wishName} value={wish} note={t.wishNote} />
          <Field name={t.wishName} value={wish.slice(0, TYPED)} shown="focused" />
          <Field name={t.wishName} hint={t.wishHint} />
          <Field name={t.wishName} hint={t.wishHint} note={t.wishWrong} wrong />
        </Stack>
      );
    },
  },
  {
    id: 'choices',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <View>
          <Stepper
            name={t.budgetName}
            note={t.budgetNote}
            value={format.duration(route.budgetMinutes, lang)}
            less={t.less}
            more={t.more}
          />
          <Gap />
          <Switch label={t.autoStart} note={t.autoStartNote} on />
          <Switch label={t.wifiOnly} on={false} />
          <Gap />
          <Options
            name={t.storyLanguage}
            items={LANGUAGES}
            langs={LANGUAGES.map((language) => language.lang)}
            chosen={lang === 'ru' ? 0 : 1}
          />
        </View>
      );
    },
  },
  {
    id: 'tastes',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Chips>
          <Taste label={t.themes[0]} value="like" say={t.tasteSay} />
          <Taste label={t.themes[1]} value="neutral" say={t.tasteSay} />
          <Taste label={t.themes[2]} value="dislike" say={t.tasteSay} />
        </Chips>
      );
    },
  },
  {
    id: 'rating',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <View>
          <Rating name={t.rateName} value={4} say={t.rateSay} />
          <Gap />
          <Liked name={t.likedName} value="like" labels={t.likedLabels} />
        </View>
      );
    },
  },
  {
    id: 'code',
    backdrop: 'page',
    render: ({ lang }) => <CodeField name={WORDS[lang].codeName} digits={DIGITS} />,
  },
];
