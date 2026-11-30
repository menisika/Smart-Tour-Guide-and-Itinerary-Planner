import { supportedLocales, type Locale } from '@promenade/i18n';
import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { listed, specimenById, type ListedSpecimen } from '../specimens';
import { Stage } from '../specimens/Stage';
import { ThemeProvider, useTheme } from '../theme/theme';
import type { Scheme, System } from '../tokens.generated';

const WORDS = {
  ru: {
    title: 'Компоненты',
    lead: 'Каждый компонент дизайн-системы в коде: в светлой и тёмной теме, на русском и английском. Страницу сравнивают с design/system.',
    language: 'Язык',
    system: 'Система',
    text: 'Размер текста',
    themes: 'Темы',
    lightDark: 'Светлая и тёмная',
    sun: 'Яркое солнце',
    missing: 'Этого компонента в коде ещё нет.',
    scheme: { light: 'светлая', dark: 'тёмная', sun: 'яркое солнце' },
  },
  en: {
    title: 'Components',
    lead: 'Every component of the design system in code: in light and dark, in Russian and English. The page is set beside design/system.',
    language: 'Language',
    system: 'System',
    text: 'Text size',
    themes: 'Themes',
    lightDark: 'Light and dark',
    sun: 'Bright sunlight',
    missing: 'This component is not in code yet.',
    scheme: { light: 'light', dark: 'dark', sun: 'bright sunlight' },
  },
} as const;

const LANGUAGE_NAMES: Record<Locale, string> = { ru: 'Русский', en: 'English' };
const SYSTEMS: readonly System[] = ['ios', 'android', 'web'];
const SYSTEM_NAMES: Record<System, string> = { ios: 'iOS', android: 'Android', web: 'Web' };
const TEXT_SIZES = [1, 1.3, 2] as const;

export interface PageSettings {
  readonly lang: Locale;
  readonly system: System;
  readonly textScale: number;
  /** Show the sun theme in place of light and dark. */
  readonly sun: boolean;
}

export const defaultPageSettings: PageSettings = {
  lang: 'ru',
  system: 'ios',
  textScale: 1,
  sun: false,
};

/** One of a few, all in sight: the page's own switch. */
function Choice<Value extends string | number | boolean>({
  name,
  options,
  value,
  onChange,
}: {
  readonly name: string;
  readonly options: readonly { readonly value: Value; readonly label: string }[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View style={{ gap: space[4] }}>
      <Txt type="label" tone="ink2">
        {name}
      </Txt>
      <View role="radiogroup" aria-label={name} style={{ flexDirection: 'row', gap: space[4] }}>
        {options.map((option) => {
          const chosen = option.value === value;
          return (
            <Touch
              key={String(option.value)}
              role="radio"
              aria-checked={chosen}
              accessibilityLabel={option.label}
              onPress={() => {
                onChange(option.value);
              }}
              style={{
                justifyContent: 'center',
                paddingHorizontal: space[12],
                borderRadius: theme.radius.s,
                backgroundColor: chosen ? theme.color.ink : theme.color.surface2,
              }}
            >
              <Txt type="labelStrong" tone={chosen ? 'surface' : 'ink'}>
                {option.label}
              </Txt>
            </Touch>
          );
        })}
      </View>
    </View>
  );
}

function SpecimenStages({
  specimen,
  settings,
}: {
  readonly specimen: ListedSpecimen;
  readonly settings: PageSettings;
}) {
  const theme = useTheme();
  const { space } = theme;
  const t = WORDS[settings.lang];
  const code = specimenById.get(specimen.id);
  if (code === undefined) {
    return (
      <Txt tone="stop" role="alert">
        {t.missing}
      </Txt>
    );
  }

  const schemes: readonly Scheme[] = settings.sun ? ['sun'] : ['light', 'dark'];
  const variants = specimen.variants.length > 0 ? specimen.variants : [{ id: '', label: '' }];
  // A component of a web page is drawn as the web draws it, at its own width.
  const system = specimen.wide === undefined ? settings.system : 'web';

  return (
    <View style={{ gap: space[16] }}>
      {variants.map((variant) => (
        <View key={variant.id} style={{ gap: space[8] }}>
          {variant.label === '' ? null : (
            <Txt type="labelStrong" tone="ink2">
              {variant.label}
            </Txt>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[16] }}>
            {schemes.map((scheme) => (
              <View key={scheme} style={{ gap: space[4], maxWidth: '100%' }}>
                <Txt type="caption" tone="ink2">
                  {t.scheme[scheme]}
                </Txt>
                <ThemeProvider scheme={scheme} system={system} textScale={settings.textScale}>
                  <Stage
                    backdrop={code.backdrop}
                    height={specimen.height}
                    {...(specimen.wide === undefined ? {} : { width: specimen.wide })}
                  >
                    {code.render({ lang: settings.lang, variant: variant.id })}
                  </Stage>
                </ThemeProvider>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View role="region" aria-label={title} style={{ gap: space[24] }}>
      <Txt type="titleL" role="heading" aria-level={2}>
        {title}
      </Txt>
      {children}
    </View>
  );
}

function PageBody({
  settings,
  onChange,
}: {
  readonly settings: PageSettings;
  readonly onChange: (settings: PageSettings) => void;
}) {
  const theme = useTheme();
  const { space } = theme;
  const t = WORDS[settings.lang];
  const groups = [...new Set(listed.map((specimen) => specimen.group))];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.color.surface }}
      contentContainerStyle={{ padding: space[24], gap: space[40] }}
    >
      <View role="main" aria-label={t.title} style={{ gap: space[40] }}>
        <View style={{ gap: space[12] }}>
          <Txt type="titleL" role="heading" aria-level={1}>
            {t.title}
          </Txt>
          <Txt tone="ink2">{t.lead}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[20] }}>
            <Choice
              name={t.language}
              value={settings.lang}
              options={supportedLocales.map((code) => ({
                value: code,
                label: LANGUAGE_NAMES[code],
              }))}
              onChange={(lang) => {
                onChange({ ...settings, lang });
              }}
            />
            <Choice
              name={t.system}
              value={settings.system}
              options={SYSTEMS.map((system) => ({ value: system, label: SYSTEM_NAMES[system] }))}
              onChange={(system) => {
                onChange({ ...settings, system });
              }}
            />
            <Choice
              name={t.text}
              value={settings.textScale}
              options={TEXT_SIZES.map((scale) => ({
                value: scale,
                label: `${Math.round(scale * 100)} %`,
              }))}
              onChange={(textScale) => {
                onChange({ ...settings, textScale });
              }}
            />
            <Choice
              name={t.themes}
              value={settings.sun}
              options={[
                { value: false, label: t.lightDark },
                { value: true, label: t.sun },
              ]}
              onChange={(sun) => {
                onChange({ ...settings, sun });
              }}
            />
          </View>
        </View>

        {groups.map((group) => (
          <Section key={group} title={group}>
            {listed
              .filter((specimen) => specimen.group === group)
              .map((specimen) => (
                <View
                  key={specimen.id}
                  role="group"
                  aria-label={specimen.title}
                  testID={`specimen-${specimen.id}`}
                  style={{ gap: space[12] }}
                >
                  <View style={{ gap: space[4], maxWidth: 720 }}>
                    <Txt type="title" role="heading" aria-level={3} lang="en">
                      {specimen.title}
                    </Txt>
                    <Txt type="label" tone="ink2" lang="en">
                      {specimen.note}
                    </Txt>
                  </View>
                  <SpecimenStages specimen={specimen} settings={settings} />
                </View>
              ))}
          </Section>
        ))}
      </View>
    </ScrollView>
  );
}

/**
 * Every component of the design system in every state, in both languages and
 * in light and dark, to be set beside `design/system/` (`pnpm design`). The
 * titles and the notes are the design system's own.
 */
export function ComponentsPage({
  initial = defaultPageSettings,
}: {
  readonly initial?: PageSettings;
}) {
  const [settings, setSettings] = useState(initial);
  return (
    <ThemeProvider>
      <PageBody settings={settings} onChange={setSettings} />
    </ThemeProvider>
  );
}
