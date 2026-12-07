import { useEffect, useState } from 'react';

import { planningApi, type PlanningApi } from '../../api/planning';
import { deviceTimeZone } from './say-version';

/**
 * The time zones of the cities, for the clock times of saved Routes: a city's
 * times are shown by its own clock (`RTE-1`). They are learned from every list
 * of cities the application reads — the request's own, or one asked for here —
 * and kept while it runs; the web build also keeps them in the browser's
 * storage, so that a Route saved there shows its city's clock with no network
 * after a reload. With none known yet, the device's own zone stands in, and a
 * saved Route still opens (`ACC-2`).
 */
export const TIME_ZONES_STORAGE_KEY = 'promenade.cityTimeZones';

const known = new Map<string, string>();
let loaded = false;
let asked: Promise<void> | null = null;

/** The browser's storage, where there is one: none on a phone and on the server that renders a page. */
function storage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const text = storage()?.getItem(TIME_ZONES_STORAGE_KEY) ?? null;
    if (text === null) return;
    const kept = JSON.parse(text) as unknown;
    if (typeof kept !== 'object' || kept === null) return;
    for (const [cityId, zone] of Object.entries(kept)) {
      if (typeof zone === 'string' && !known.has(cityId)) known.set(cityId, zone);
    }
  } catch {
    // A storage that cannot be read keeps nothing: the zones are asked for again.
  }
}

/** Learns the time zones of a list of cities, and keeps them where the browser can. */
export function rememberTimeZones(
  cities: readonly { readonly cityId: string; readonly timeZone: string }[],
): void {
  load();
  for (const city of cities) known.set(city.cityId, city.timeZone);
  try {
    storage()?.setItem(TIME_ZONES_STORAGE_KEY, JSON.stringify(Object.fromEntries(known)));
  } catch {
    // A full storage only loses the zones; the device's own stands in.
  }
}

function askOnce(api: PlanningApi): Promise<void> {
  asked ??= api.cities().then((answer) => {
    if (answer.kind !== 'ok') {
      asked = null;
      return;
    }
    rememberTimeZones(answer.data.cities);
  });
  return asked;
}

export interface TimeZones {
  /** The time zone of a city, or the device's while it is not known. */
  of(cityId: string): string;
}

export function useTimeZones(api: PlanningApi = planningApi): TimeZones {
  load();
  const [, setRead] = useState(known.size);
  useEffect(() => {
    let current = true;
    void askOnce(api).then(() => {
      if (current) setRead(known.size);
    });
    return () => {
      current = false;
    };
  }, [api]);
  return { of: (cityId) => known.get(cityId) ?? deviceTimeZone() };
}
