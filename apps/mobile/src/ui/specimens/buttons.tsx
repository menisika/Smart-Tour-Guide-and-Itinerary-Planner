import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Action } from '../controls/Action';
import { Chip } from '../controls/Chip';
import { Chips } from '../controls/Chips';
import { Dock } from '../controls/Dock';
import { RoundControl } from '../controls/RoundControl';
import { RoundGroup } from '../controls/RoundGroup';
import { Segments } from '../controls/Segments';
import { TitlePill } from '../controls/TitlePill';
import { useTheme } from '../theme/theme';
import { route } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: {
    start: 'Начать прогулку',
    building: 'Строим маршрут',
    pack: 'Пакет',
    megabytes: '18 МБ',
    kicker: 'Вариант 1 из 3',
    checked: (at: string) => `проверен в ${at}`,
    back: 'Назад',
    edit: 'Изменить маршрут',
    share: 'Поделиться',
    mapView: 'Вид карты',
    locate: 'Где я',
    skip: 'Пропустить место',
    finish: 'Завершить прогулку',
    themes: ['Архитектура', 'История', 'Парки'],
    inside: 'Заходить внутрь',
    settings: 'Прогулка',
    guided: 'С гидом',
    quiet: 'Тихий',
    speed: 'Скорость',
    rates: ['0,8×', '1×', '1,25×', '1,5×'],
  },
  en: {
    start: 'Start the outing',
    building: 'Building the route',
    pack: 'Pack',
    megabytes: '18 MB',
    kicker: 'Option 1 of 3',
    checked: (at: string) => `checked at ${at}`,
    back: 'Back',
    edit: 'Edit the route',
    share: 'Share',
    mapView: 'Map view',
    locate: 'My position',
    skip: 'Skip this place',
    finish: 'Finish the outing',
    themes: ['Architecture', 'History', 'Parks'],
    inside: 'Go inside',
    settings: 'The outing',
    guided: 'With the guide',
    quiet: 'Quiet',
    speed: 'Speed',
    rates: ['0.8×', '1×', '1.25×', '1.5×'],
  },
} as const satisfies Record<Locale, Record<string, unknown>>;

/** Where the controls over the map stand from the edges of the stage (design/system/stage.css). */
const EDGE = 14;

function Stack({ children }: { readonly children: ReactNode }) {
  const { space } = useTheme();
  return <View style={{ gap: space[12] }}>{children}</View>;
}

function Gap() {
  const { space } = useTheme();
  return <View style={{ height: space[16] }} />;
}

function Round({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const t = WORDS[lang];
  const android = theme.system === 'android';
  return (
    <>
      <View
        style={{
          position: 'absolute',
          top: EDGE,
          left: EDGE,
          right: EDGE,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space[8],
        }}
      >
        <RoundControl icon={android ? 'backAndroid' : 'backIos'} label={t.back} />
        <TitlePill lead={t.kicker} rest={t.checked(route.checkedAt)} />
        <RoundGroup
          items={[
            { icon: 'edit', label: t.edit },
            { icon: android ? 'shareAndroid' : 'shareIos', label: t.share },
          ]}
        />
      </View>
      <View style={{ position: 'absolute', right: EDGE, bottom: EDGE, gap: theme.space[8] }}>
        <RoundControl icon="layers" label={t.mapView} />
        <RoundControl icon="locate" label={t.locate} />
      </View>
    </>
  );
}

export const buttonSpecimens: readonly Specimen[] = [
  {
    id: 'dock',
    backdrop: 'map',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Dock>
          <Action kind="second" icon="download" label={t.pack} value={t.megabytes} />
          <Action icon="play" label={t.start} />
        </Dock>
      );
    },
  },
  {
    id: 'action-states',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Stack>
          <Action icon="play" label={t.start} />
          <Action icon="play" label={t.start} shown="pressed" />
          <Action icon="play" label={t.start} shown="focused" />
          <Action icon="play" label={t.building} busy />
          <Action icon="play" label={t.start} disabled />
        </Stack>
      );
    },
  },
  {
    id: 'round',
    backdrop: 'map',
    render: ({ lang }) => <Round lang={lang} />,
  },
  {
    id: 'quiet-actions',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Stack>
          <View style={{ alignItems: 'flex-start' }}>
            <Action kind="plain" icon="next" label={t.skip} />
          </View>
          <View style={{ alignItems: 'flex-start' }}>
            <Action kind="plainDanger" icon="stop" label={t.finish} />
          </View>
          <Action kind="danger" icon="stop" label={t.finish} />
        </Stack>
      );
    },
  },
  {
    id: 'chips',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <View>
          <Chips>
            <Chip label={t.themes[0]} on />
            <Chip label={t.themes[1]} on={false} />
            <Chip label={t.themes[2]} on={false} />
            <Chip label={t.inside} on={false} />
          </Chips>
          <Gap />
          <Segments
            name={t.settings}
            items={[
              { label: t.guided, icon: 'voice' },
              { label: t.quiet, icon: 'quiet' },
            ]}
            chosen={0}
          />
          <Gap />
          <Segments name={t.speed} items={t.rates.map((label) => ({ label }))} chosen={1} />
        </View>
      );
    },
  },
];
