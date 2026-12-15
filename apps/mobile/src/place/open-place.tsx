import { createContext, useContext } from 'react';

/**
 * What opens the screen of a Place (S1.11-01): the root of the application
 * routes it to `/place/<placeId>`, so that a stop of an offered Route, of a
 * saved one and of a Route Page leads there. Where none is given — a test, a
 * page of components — a stop's name is no link.
 */
const PlaceOpener = createContext<((placeId: string) => void) | null>(null);

export const PlaceOpenerProvider = PlaceOpener.Provider;

export function useOpenPlace(): ((placeId: string) => void) | null {
  return useContext(PlaceOpener);
}
