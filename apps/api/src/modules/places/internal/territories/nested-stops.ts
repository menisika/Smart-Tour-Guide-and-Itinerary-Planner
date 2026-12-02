import type { Place } from '../../places.api.ts';

/**
 * A nested Place must stand outdoors, where satellite positioning reaches it:
 * halls and exhibits inside buildings are not modelled (specification §3.2).
 * The base says that positioning cannot be relied on at a Place by marking it
 * manual (§4.3), so a Place that is both inside a Territory and manual is not
 * a stop of a Route.
 *
 * Nothing is removed and nothing is changed: the Place stays in the base,
 * marked manual. A manual Place inside no Territory stays a stop — its Story
 * is offered by a prompt instead of starting by itself (`OUT-3`).
 */
export function isRejectedAsStop(place: Pick<Place, 'parentTerritoryId' | 'manual'>): boolean {
  return place.parentTerritoryId !== null && place.manual;
}
