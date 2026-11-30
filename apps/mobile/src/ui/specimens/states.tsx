import type { Locale } from '@promenade/i18n';
import { View } from 'react-native';

import { Action } from '../controls/Action';
import { Banner } from '../states/Banner';
import { Checks } from '../states/Checks';
import { PackStatus, type PackState } from '../states/PackStatus';
import { SettingList } from '../lists/Settings';
import { Skeleton } from '../states/Skeleton';
import { StateView } from '../states/StateView';
import { Steps } from '../states/Steps';
import { useTheme } from '../theme/theme';
import { route } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: {
    building: 'Строим маршрут',
    buildingNote: 'Обычно это занимает несколько секунд.',
    steps: ['Поняли пожелание', 'Подбираем места', 'Проверяем время и часы работы'],
    empty: 'Маршрутов пока нет',
    emptyNote:
      'Скажите, сколько есть времени и что хочется увидеть, — соберём прогулку и проверим её.',
    newRoute: 'Новый маршрут',
    noNetwork: 'Нет сети',
    noNetworkNote: 'Прогулка продолжается: пакет маршрута на устройстве',
    needsNetwork: 'нужна сеть',
    settings: 'Прогулка',
    chat: 'Чат компании',
    askGuide: 'Спросить гида',
    skip: 'Пропустить место',
    failed: 'Не получилось построить маршрут',
    failedNote: 'Запрос сохранён. Попробуйте ещё раз или измените его.',
    retry: 'Повторить',
    changeRequest: 'Изменить запрос',
    packName: 'Пакет маршрута',
    packWhat: (mb: number) => `${mb} МБ · карта, рассказы, фотографии`,
    packProgress: (done: number, mb: number) => `${done} из ${mb} МБ`,
    packReady: 'На устройстве · работает без сети',
    packFailed: 'Пакет не прошёл проверку',
    download: 'Скачать',
    pause: 'Пауза',
    downloadAgain: 'Скачать заново',
    autoStart: 'Рассказы начинаются сами',
  },
  en: {
    building: 'Building your route',
    buildingNote: 'This usually takes a few seconds.',
    steps: ['Wish understood', 'Choosing places', 'Checking times and opening hours'],
    empty: 'No routes yet',
    emptyNote:
      'Say how long you have and what you would like to see — we plan an outing and check it.',
    newRoute: 'New route',
    noNetwork: 'No network',
    noNetworkNote: 'The outing goes on: the route pack is on the device',
    needsNetwork: 'needs a network',
    settings: 'The outing',
    chat: 'Chat of the party',
    askGuide: 'Ask the guide',
    skip: 'Skip this place',
    failed: 'The route could not be built',
    failedNote: 'Your request is kept. Try again, or change it.',
    retry: 'Try again',
    changeRequest: 'Change the request',
    packName: 'Route pack',
    packWhat: (mb: number) => `${mb} MB · map, stories, photographs`,
    packProgress: (done: number, mb: number) => `${done} of ${mb} MB`,
    packReady: 'On the device · works without a network',
    packFailed: 'The pack failed its check',
    download: 'Download',
    pause: 'Pause',
    downloadAgain: 'Download again',
    autoStart: 'Stories start by themselves',
  },
} as const satisfies Record<Locale, Record<string, unknown>>;

/** How much of the Route Pack has come, in the state "coming": a sample. */
const DONE_MEGABYTES = 7;

const PACK_STATES: readonly PackState[] = ['none', 'loading', 'ready', 'failed'];

function isPackState(variant: string): variant is PackState {
  return (PACK_STATES as readonly string[]).includes(variant);
}

function Pack({ lang, variant }: { readonly lang: Locale; readonly variant: string }) {
  const t = WORDS[lang];
  const state = isPackState(variant) ? variant : 'none';
  const mb = route.packMegabytes;
  const status = {
    none: t.packWhat(mb),
    loading: t.packProgress(DONE_MEGABYTES, mb),
    ready: t.packReady,
    failed: t.packFailed,
  }[state];
  const action = { none: t.download, loading: t.pause, ready: undefined, failed: t.downloadAgain }[
    state
  ];
  return (
    <PackStatus
      state={state}
      name={t.packName}
      status={status}
      {...(action === undefined ? {} : { action })}
      done={DONE_MEGABYTES}
      total={mb}
    />
  );
}

function Offline({ lang }: { readonly lang: Locale }) {
  const { space } = useTheme();
  const t = WORDS[lang];
  return (
    <View style={{ gap: space[16] }}>
      <Banner icon="noNetwork" lead={t.noNetwork} rest={t.noNetworkNote} tone="warn" />
      <SettingList
        title={t.settings}
        rows={[
          { icon: 'chat', label: t.chat, off: t.needsNetwork },
          { icon: 'mic', label: t.askGuide, off: t.needsNetwork },
          { icon: 'next', label: t.skip },
        ]}
      />
    </View>
  );
}

export const stateSpecimens: readonly Specimen[] = [
  {
    id: 'state-loading',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <StateView icon="route" title={t.building} text={t.buildingNote}>
          <Steps labels={t.steps} now={1} />
          <Skeleton />
        </StateView>
      );
    },
  },
  {
    id: 'state-empty',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <StateView
          icon="bookmark"
          title={t.empty}
          text={t.emptyNote}
          actions={<Action icon="plus" label={t.newRoute} />}
        />
      );
    },
  },
  {
    id: 'state-offline',
    backdrop: 'page',
    render: ({ lang }) => <Offline lang={lang} />,
  },
  {
    id: 'state-unavailable',
    backdrop: 'page',
    render: ({ lang, variant }) => <Pack lang={lang} variant={variant} />,
  },
  {
    id: 'state-error',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <StateView
          icon="alert"
          title={t.failed}
          text={t.failedNote}
          tone="error"
          actions={
            <>
              <Action icon="reload" label={t.retry} />
              <View style={{ alignItems: 'flex-start' }}>
                <Action kind="plain" label={t.changeRequest} />
              </View>
            </>
          }
        />
      );
    },
  },
  {
    id: 'checks',
    backdrop: 'page',
    render: ({ lang }) => {
      const t = WORDS[lang];
      return (
        <Checks
          items={[
            { label: t.packName, note: t.packReady, ok: true },
            { label: t.autoStart, note: t.needsNetwork, ok: false, action: t.retry },
          ]}
        />
      );
    },
  },
];
