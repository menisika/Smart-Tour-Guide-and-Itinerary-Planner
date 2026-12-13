import type { GeoPoint } from '@promenade/contracts';
import { distanceMeters } from '@promenade/geo';

/**
 * One object of the map that a rule took for a Place, as far as telling
 * whether it repeats another needs.
 */
export interface PlaceOnTheMap {
  readonly key: string;
  readonly kindId: string;
  /** Its Wikidata item, when the map gives one. */
  readonly wikidata: string | undefined;
  /** Its names in every language, as the seed keeps them. */
  readonly names: readonly string[];
  readonly location: GeoPoint;
  /** A Territory: a ground with a boundary that people enter. */
  readonly territory: boolean;
}

/** Two objects of one Wikidata item and one kind this near are one Place: a monument drawn twice. */
export const SAME_ITEM_METERS = 250;
/** Two objects of one name and one kind this near are one Place: a point and its building. */
export const SAME_NAME_METERS = 30;

/**
 * The keys of the objects that repeat another: of the same kind, with the
 * same Wikidata item within {@link SAME_ITEM_METERS} or a name in common
 * within {@link SAME_NAME_METERS}. Of each set of repeats one object stays —
 * a Territory before a point, then the first in the order given — so that
 * the same extract always keeps the same one.
 *
 * Objects of different kinds never repeat each other: a hotel and the
 * protected building it stands in are a lodging and a sight, and a memorial
 * plaque on a church is a plaque, not the church.
 */
export function repeatedKeys(places: readonly PlaceOnTheMap[]): Set<string> {
  return new Set(repeatsOf(places).keys());
}

/**
 * The same rule as {@link repeatedKeys}, saying of each object that repeats
 * another which object it repeats: the one that stays, the first that stays
 * within the distance of the rule.
 */
export function repeatsOf(places: readonly PlaceOnTheMap[]): Map<string, string> {
  const order = places
    .map((place, index) => ({ place, index }))
    .sort((a, b) => Number(b.place.territory) - Number(a.place.territory) || a.index - b.index);

  const kept = new Map<string, PlaceOnTheMap[]>();
  const keptUnder = (key: string): PlaceOnTheMap[] => {
    const list = kept.get(key) ?? [];
    kept.set(key, list);
    return list;
  };
  const near = (
    list: readonly PlaceOnTheMap[],
    place: PlaceOnTheMap,
    meters: number,
  ): PlaceOnTheMap | undefined =>
    list.find((other) => distanceMeters(other.location, place.location) <= meters);

  const repeated = new Map<string, string>();
  for (const { place } of order) {
    const itemKey = place.wikidata === undefined ? null : `${place.kindId} ${place.wikidata}`;
    const nameKeys = [
      ...new Set(place.names.map((name) => `${place.kindId} ${name.toLowerCase()}`)),
    ];

    const repeats =
      (itemKey === null ? undefined : near(kept.get(itemKey) ?? [], place, SAME_ITEM_METERS)) ??
      nameKeys
        .map((key) => near(kept.get(key) ?? [], place, SAME_NAME_METERS))
        .find((found) => found !== undefined);
    if (repeats !== undefined) {
      repeated.set(place.key, repeats.key);
      continue;
    }
    if (itemKey !== null) keptUnder(itemKey).push(place);
    for (const key of nameKeys) keptUnder(key).push(place);
  }
  return repeated;
}
