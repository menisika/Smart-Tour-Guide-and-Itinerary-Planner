import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';

/**
 * What a page of the set-up does with the focus when the page in front
 * changes: on a phone the application has no way yet of sending the system's
 * reader to a heading, and it is left where the system puts it. See
 * `step-focus.web.ts`.
 */
export function useStepFocus(
  _page: RefObject<ComponentRef<typeof View> | null>,
  _step: string,
): void {
  // Nothing to do on a phone.
}
