import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import type { View } from 'react-native';

/** What the keyboard can reach. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Reached and in sight: an element the keyboard may be sent to. */
const reachable = (element: HTMLElement) =>
  element.getClientRects().length > 0 && element.closest('[inert]') === null;

/**
 * Holds the focus of a keyboard inside a sheet that waits for an answer
 * (WCAG 2.2, 2.4.3): it moves into the sheet when the sheet opens — to the
 * choice it holds, else to its first control —, Tab and Shift+Tab go round
 * inside it, Escape closes it, and the focus goes back to what opened it.
 * A sheet that says it is modal and leaves the focus behind it sends a
 * keyboard through the page it covers.
 */
export function useModalFocus(
  dialog: RefObject<ComponentRef<typeof View> | null>,
  onClose?: () => void,
): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    // On the web a view is its element.
    const sheet = dialog.current as unknown as HTMLElement | null;
    if (sheet === null || typeof document === 'undefined') return undefined;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const controls = () => [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(reachable);

    const chosen = sheet.querySelector<HTMLElement>(
      '[role="radio"][aria-checked="true"], [aria-selected="true"]',
    );
    const first = chosen !== null && reachable(chosen) ? chosen : (controls()[0] ?? null);
    if (first === null) {
      sheet.setAttribute('tabindex', '-1');
      sheet.focus({ preventScroll: true });
    } else {
      first.focus({ preventScroll: true });
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && close.current !== undefined) {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const all = controls();
      const head = all[0];
      const tail = all.at(-1);
      if (head === undefined || tail === undefined) {
        event.preventDefault();
        return;
      }
      const at = document.activeElement;
      const inside = at instanceof Node && sheet.contains(at);
      if (event.shiftKey && (!inside || at === head)) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && (!inside || at === tail)) {
        event.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (opener?.isConnected === true) opener.focus({ preventScroll: true });
    };
  }, [dialog]);
}
