import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';

/**
 * What a sheet that waits does with the focus of a keyboard: on a phone, the
 * system's own reader keeps to a modal view (`aria-modal`), and there is no
 * keyboard to hold. See `modal-focus.web.ts`.
 */
export function useModalFocus(
  _dialog: RefObject<ComponentRef<typeof View> | null>,
  _onClose?: () => void,
): void {
  // Nothing to do on a phone.
}
