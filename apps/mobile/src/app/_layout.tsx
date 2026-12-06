import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { UpdateRequiredNotice } from '../api/UpdateRequiredNotice';
import { useCompatibility } from '../api/useCompatibility';
import { GuestInDeviceDatabase } from '../identity';
import { InterfaceLanguage } from '../i18n/InterfaceLanguage';
import { ProfileProvider } from '../profile';
import { DeviceDatabaseProvider } from '../storage/DeviceDatabaseProvider';
import { fontFiles } from '../ui/theme/font-files';
import { ThemeProvider } from '../ui/theme/theme';
import { PageScheme } from '../web/PageScheme';

/**
 * The root of every screen, on the phone and on the web: the tokens of the
 * design system with its three faces, the database of the device — which
 * is also where a phone keeps its Guest and its Profile — the
 * language of the interface — the person's choice is a setting of the device,
 * so it stands inside the database — the notice that this version is no
 * longer served, and the stack that holds the tabs and whatever opens over
 * them.
 */
export default function RootLayout() {
  // A text is drawn in the face that stands in for its own until the files
  // have loaded; nothing waits for them.
  useFonts(fontFiles);
  const compatibility = useCompatibility();

  return (
    <ThemeProvider>
      <PageScheme />
      <DeviceDatabaseProvider>
        <GuestInDeviceDatabase />
        <ProfileProvider>
          <InterfaceLanguage>
            <StatusBar style="auto" />
            <UpdateRequiredNotice compatibility={compatibility} />
            <Stack screenOptions={{ headerShown: false }} />
          </InterfaceLanguage>
        </ProfileProvider>
      </DeviceDatabaseProvider>
    </ThemeProvider>
  );
}
