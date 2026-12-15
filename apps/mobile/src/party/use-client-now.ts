import { useRef, useSyncExternalStore } from 'react';

const never = () => () => undefined;

/**
 * The clock of the device, read once in the browser or on the phone, and
 * `null` while the server renders the page and the browser takes it over:
 * "Today" and "Tomorrow" depend on it, and the two must draw the same page
 * first.
 */
export function useClientNow(now: () => number): number | null {
  const held = useRef<number | null>(null);
  return useSyncExternalStore(
    never,
    () => (held.current ??= now()),
    () => null,
  );
}
