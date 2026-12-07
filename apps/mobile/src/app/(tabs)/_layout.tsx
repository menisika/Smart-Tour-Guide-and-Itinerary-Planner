import type { MessageKey } from '@promenade/i18n';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { BAR_COLUMN, barRoom, useWide } from '../../routes/request/layout';
import { useShellBarAside } from '../../routes/request/shell-bar';
import type { IconName } from '../../ui/icons.generated';
import { Tabs as SectionsBar } from '../../ui/platform/Tabs';
import { useTheme } from '../../ui/theme/theme';

/** The sections of the application, by the name of their file: what the bar says and shows for each. */
const SECTIONS: Readonly<Record<string, { readonly label: MessageKey; readonly icon: IconName }>> =
  {
    index: { label: 'shell.tab.plan', icon: 'route' },
    routes: { label: 'shell.tab.routes', icon: 'bookmark' },
    profile: { label: 'shell.tab.profile', icon: 'person' },
  };

/**
 * The bar of the sections, in the approved design (`ui/platform/Tabs`): a
 * capsule of glass that floats over the content on iOS and the web, the
 * navigation bar of Material on Android. It has its room under the screen
 * (`barRoom`), and stands aside — room and all — while a screen is in a step
 * of its own (`shell-bar`).
 */
function SectionsNavigation({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { t } = useTranslator();
  const theme = useTheme();
  const aside = useShellBarAside();
  const windowIsWide = useWide();
  if (aside) return null;

  const routes = state.routes.filter((route) => SECTIONS[route.name] !== undefined);
  const bar = (
    <SectionsBar
      label={t('shell.navigation')}
      items={routes.map((route) => {
        const section = SECTIONS[route.name];
        return {
          label: section === undefined ? route.name : t(section.label),
          icon: section?.icon ?? 'route',
        };
      })}
      chosen={routes.findIndex((route) => route.key === state.routes[state.index]?.key)}
      onChoose={(index) => {
        const route = routes[index];
        if (route === undefined) return;
        const press = emitter.emit({
          type: 'tabPress',
          target: route.key,
          canPreventDefault: true,
        });
        const focused = route.key === state.routes[state.index]?.key;
        if (!focused && !press.defaultPrevented) navigateToTab(route.key);
      }}
    />
  );

  const room = barRoom(theme.system);
  const first = state.routes[state.index]?.name === 'index';

  // On a wide window of the web the bar keeps to the column of the panel, at
  // the left. Over the request it floats, and the panel leaves it its room;
  // under a page it has a strip of its own.
  if (windowIsWide && theme.system === 'web') {
    const column = <View style={[BAR_COLUMN, { height: room }]}>{bar}</View>;
    return first ? (
      <View style={{ position: 'absolute', left: 0, bottom: 0 }}>{column}</View>
    ) : (
      <View style={{ backgroundColor: theme.color.surface }}>{column}</View>
    );
  }

  // On a phone the bar has its room under the screen, on the ground of what
  // the screen shows there: the map under the request, the page elsewhere.
  return (
    <View
      style={{
        height: room,
        backgroundColor: first ? theme.color.mGround : theme.color.surface,
      }}
    >
      {bar}
    </View>
  );
}

/**
 * The sections of the application, as the approved bar has them: planning a
 * Route, the saved Routes and the Profile. The Outing keeps its address and
 * leaves the bar until there is an Outing to show (S1.6-03).
 */
export default function TabsLayout() {
  const { t } = useTranslator();

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <SectionsNavigation {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: t('shell.tab.plan') }} />
      <Tabs.Screen name="routes" options={{ title: t('shell.tab.routes') }} />
      <Tabs.Screen name="outing" options={{ title: t('shell.tab.outing') }} />
      <Tabs.Screen name="profile" options={{ title: t('shell.tab.profile') }} />
    </Tabs>
  );
}
