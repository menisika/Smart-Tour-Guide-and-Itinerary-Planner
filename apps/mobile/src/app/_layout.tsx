import { useFonts } from 'expo-font';
import { placePath } from '@promenade/contracts';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { UpdateRequiredNotice } from '../api/UpdateRequiredNotice';
import { useCompatibility } from '../api/useCompatibility';
import { GuestInDeviceDatabase } from '../identity';
import { InterfaceLanguage } from '../i18n/InterfaceLanguage';
import { stopLeftoverLocation } from '../outing/location/leftover-session';
import { PlaceOpenerProvider } from '../place/open-place';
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
 * them. At its start it stops a location session that an Outing left
 * running when the application was killed.
 */
export default function RootLayout() {
  // A text is drawn in the face that stands in for its own until the files
  // have loaded; nothing waits for them.
  useFonts(fontFiles);
  const compatibility = useCompatibility();
  // No Outing is under way when the application starts (`OUT-1`).
  useEffect(() => {
    void stopLeftoverLocation();
  }, []);

  return (
    <ThemeProvider>
      <PageScheme />
      <DeviceDatabaseProvider>
        <GuestInDeviceDatabase />
        <ProfileProvider>
          <InterfaceLanguage>
            <StatusBar style="auto" />
            <UpdateRequiredNotice compatibility={compatibility} />
            <PlaceOpenerProvider value={openPlace}>
              <Stack screenOptions={{ headerShown: false }} />
            </PlaceOpenerProvider>
          </InterfaceLanguage>
        </ProfileProvider>
      </DeviceDatabaseProvider>
    </ThemeProvider>
  );
}

/** Opens the screen of a Place over the one it is opened from. */
function openPlace(placeId: string): void {
  router.push(placePath(placeId));
}
