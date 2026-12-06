import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import type { View } from 'react-native';

/** The main heading of a page. */
const HEADING = 'h1, [role="heading"][aria-level="1"]';

/**
 * Takes the focus to the heading of the page in front when it changes (WCAG
 * 2.2, 2.4.3): the pages of the set-up are steps of one screen, with no new
 * address, and the button that led on is gone with its page. A screen reader
 * then says the new heading, and the keyboard goes on from the top of the new
 * page. The first page is where the person arrived: the browser places that
 * focus itself.
 */
export function useStepFocus(
  page: RefObject<ComponentRef<typeof View> | null>,
  step: string,
): void {
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const before = shown.current;
    shown.current = step;
    if (before === null || before === step) return;
    // On the web a view is its element.
    const element = page.current as unknown as HTMLElement | null;
    const heading = element?.querySelector<HTMLElement>(HEADING) ?? null;
    if (heading === null) return;
    // A heading is no control: it takes the focus, and the keyboard's Tab passes it by.
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  }, [page, step]);
}
