import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { outingNow, route } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: { onTime: 'По графику', finishAt: (at: string) => `финиш в ${at}` },
  en: { onTime: 'On time', finishAt: (at: string) => `finish at ${at}` },
} as const satisfies Record<Locale, Record<string, unknown>>;

/** The names of the materials as the tokens call them: the same in both languages. */
const MATERIAL = {
  ios: { regular: 'regular', clear: 'clear', tint: 'tint', page: 'page' },
  android: { regular: 'surface', clear: 'surface, raised', tint: 'filled', page: 'page' },
} as const;

/** How far the four swatches stand from the edges of the stage (design/system/stage.css). */
const INSET = 16;

function Swatch({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  const { space } = useTheme();
  return (
    <>
      <Txt type="caption">{name}</Txt>
      <View style={{ marginTop: space[8] }}>{children}</View>
    </>
  );
}

function Materials({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const { space } = theme;
  const t = WORDS[lang];
  const names = theme.system === 'android' ? MATERIAL.android : MATERIAL.ios;
  const cell = {
    flex: 1,
    justifyContent: 'space-between',
    paddingVertical: space[12],
    paddingHorizontal: space[16],
  } as const;
  const row = { flex: 1, flexDirection: 'row', gap: space[12] } as const;

  return (
    <View
      style={{
        position: 'absolute',
        top: INSET,
        right: INSET,
        bottom: INSET,
        left: INSET,
        gap: space[12],
      }}
    >
      <View style={row}>
        <Pane kind="regular" corner="card" style={cell}>
          <Swatch name={names.regular}>
            <Txt type="label">{`${t.onTime} · ${t.finishAt(route.finish)}`}</Txt>
          </Swatch>
        </Pane>
        <Pane kind="clear" corner="card" style={cell}>
          <Swatch name={names.clear}>
            <Icon name="locate" />
          </Swatch>
        </Pane>
      </View>
      <View style={row}>
        <Pane kind="tint" corner="card" style={cell}>
          <Txt type="caption" tone="onAccent">
            {names.tint}
          </Txt>
          <Icon name="play" tone="onAccent" />
        </Pane>
        <View
          style={[
            cell,
            {
              borderRadius: theme.radius.card,
              backgroundColor: theme.color.surface,
              boxShadow: theme.lift.page,
            },
          ]}
        >
          <Swatch name={names.page}>
            <Txt type="guideBody">{outingNow.stop.name[lang]}</Txt>
          </Swatch>
        </View>
      </View>
    </View>
  );
}

export const materialsSpecimens: readonly Specimen[] = [
  {
    id: 'materials',
    backdrop: 'map',
    render: ({ lang }) => <Materials lang={lang} />,
  },
];
