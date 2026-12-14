import { citiesEndpoint, type CityListing } from '@promenade/contracts';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import { useLoaded } from '../api/use-loaded.ts';
import { useSession } from '../session/session.tsx';

/** The key under which this browser keeps the city the console works on. */
export const CITY_STORAGE_KEY = 'promenade.console.city';

export interface CityChoice {
  /** The cities of the base; empty while they load or when there are none. */
  readonly cities: readonly CityListing[];
  /** The city the console works on, or `null` while there is none. */
  readonly city: CityListing | null;
  /** The cities are still being read. */
  readonly loading: boolean;
  readonly choose: (cityId: string) => void;
}

const CityContext = createContext<CityChoice>({
  cities: [],
  city: null,
  loading: false,
  choose: () => undefined,
});

export function useCity(): CityChoice {
  return useContext(CityContext);
}

const remembered = (): string | null => {
  try {
    return window.localStorage.getItem(CITY_STORAGE_KEY);
  } catch {
    return null;
  }
};

/**
 * The city the console works on: the one the person chose last in this
 * browser, else the first city of the base with a published version, else
 * the first. Cities are data: none is named here.
 */
export function CityProvider({ children }: { readonly children: ReactNode }) {
  const session = useSession();
  const [chosen, setChosen] = useState(remembered);
  const { loaded } = useLoaded('cities', (signal) => session.ask(citiesEndpoint, {}, signal));
  const cities = useMemo(() => (loaded.kind === 'ready' ? loaded.value.cities : []), [loaded]);

  const choose = useCallback((cityId: string) => {
    setChosen(cityId);
    try {
      window.localStorage.setItem(CITY_STORAGE_KEY, cityId);
    } catch {
      // A browser that keeps nothing keeps the choice for this page only.
    }
  }, []);

  const city =
    cities.find((one) => one.cityId === chosen) ??
    cities.find((one) => one.versionId !== null) ??
    cities[0] ??
    null;
  const loading = loaded.kind === 'loading';
  const value = useMemo(() => ({ cities, city, loading, choose }), [cities, city, loading, choose]);
  return <CityContext value={value}>{children}</CityContext>;
}

/** A fixed choice of a city, for a test or a page that shows a screen as it would stand. */
export function FixedCity({
  choice,
  children,
}: {
  readonly choice: CityChoice;
  readonly children: ReactNode;
}) {
  return <CityContext value={choice}>{children}</CityContext>;
}
