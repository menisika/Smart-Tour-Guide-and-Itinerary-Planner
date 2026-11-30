import { defaultLocale } from '@promenade/i18n';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { DeviceDatabaseProvider } from '../storage/DeviceDatabaseProvider';
import { fontFiles } from '../ui/theme/font-files';
import { ThemeProvider } from '../ui/theme/theme';

/**
 * The root of every screen, on the phone and on the web: the language of the
 * interface, the tokens of the design system with its three faces, the
 * database of the device, and the stack that holds the tabs and whatever
 * opens over them.
 */
export default function RootLayout() {
  // A text is drawn in the face that stands in for its own until the files
  // have loaded; nothing waits for them.
  useFonts(fontFiles);

  return (
    <LocaleProvider locale={defaultLocale}>
      <ThemeProvider>
        <DeviceDatabaseProvider>
          <StatusBar style="auto" />
          <Stack screenOptions={{ headerShown: false }} />
        </DeviceDatabaseProvider>
      </ThemeProvider>
    </LocaleProvider>
  );
}
