import { useSyncExternalStore } from 'react';

/**
 * Whether the bar of the sections stands aside. A screen that has stepped
 * into something of its own — the Routes offered, a point being picked on
 * the map, a sheet that waits for an answer — takes the whole screen, as a
 * screen pushed over the sections does in the approved design; the bar comes
 * back when the screen is back at its first step.
 *
 * The bar belongs to the layout of the sections and the step to a screen
 * inside it, so the two meet here and neither knows the navigator.
 */
let aside = false;
const listeners = new Set<() => void>();

export function setShellBarAside(value: boolean): void {
  if (aside === value) return;
  aside = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For the layout of the sections: `true` while the bar is not to be shown. */
export function useShellBarAside(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => aside,
    // A page is rendered on the server at its first step, with the bar.
    () => false,
  );
}
