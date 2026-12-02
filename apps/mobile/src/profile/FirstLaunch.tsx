import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';

import { useProfile } from './ProfileProvider';

/** Where the set-up of the first launch is. */
const SET_UP = '/setup';

/**
 * Offers the set-up of the first launch (`PRF-1`). It stands around the
 * first destination of the application, inside its route: a person who has
 * neither finished nor skipped the set-up is taken to it instead of being
 * shown the destination.
 *
 * Only the first destination is given up for the set-up: a page opened by
 * its own address — a Route Page from a link — is never taken away from the
 * person who opened it.
 *
 * While the device is being read a phone shows nothing, for the moment that
 * takes, so that the destination does not flash before the set-up. The web
 * shows the destination: the server that renders the page has no Profile,
 * and the page it sends is the destination itself.
 */
export function FirstLaunch({ children }: { readonly children: ReactNode }) {
  const { state, setUp } = useProfile();

  if (state === 'loading') return Platform.OS === 'web' ? children : null;
  if (setUp === 'pending') return <Redirect href={SET_UP} />;
  return children;
}
