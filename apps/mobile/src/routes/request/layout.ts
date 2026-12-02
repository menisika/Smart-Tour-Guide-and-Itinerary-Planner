import { useEffect, useState } from 'react';
import { Dimensions } from 'react-native';

import type { System } from '../../ui/tokens.generated';

/**
 * The measures the request screen and the bar of the sections share: where a
 * window is wide enough for a panel beside the map (the approved screens of
 * the public web), and how much room the bar takes at the foot of a screen.
 */

/** From this width on, the request stands in a panel at the left and the map beside it. */
export const WIDE_FROM = 900;

/** The column of the panel on a wide window: the panel of the design system with its margins. */
export const PANEL_COLUMN = 472;

/**
 * The room the bar of the sections takes at the foot of a screen
 * (`ui/platform/Tabs`): the floating capsule of iOS and the web with the gap
 * under it, the attached bar of Android.
 */
export function barRoom(system: System): number {
  return system === 'android' ? 100 : 92;
}

/**
 * Whether the window is wide. It is `false` on the server and in the first
 * render of the browser — the page arrives laid out for a phone and widens
 * once it knows its window — so that what the server rendered and what the
 * browser first draws are the same.
 */
export function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const read = (width: number) => {
      setWide(width >= WIDE_FROM);
    };
    read(Dimensions.get('window').width);
    const subscription = Dimensions.addEventListener('change', () => {
      read(Dimensions.get('window').width);
    });
    return () => {
      subscription.remove();
    };
  }, []);
  return wide;
}
