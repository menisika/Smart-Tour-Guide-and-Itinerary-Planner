import type { AccessLevel, CombinedAccessRules, TerritoriesApi } from '../../../places.api.ts';
import type { PlacesBase } from '../../base/places-base.ts';

/**
 * A double of the tree of Territories for the tests of the hours: it walks up
 * the parents the test wrote into the base and hands back each level's own
 * rules, which is all the hours read of `CombinedAccessRules`. Parents are
 * not computed and prices are not added up here — that is the other part.
 */
export function territoriesFromParents(base: PlacesBase): TerritoriesApi {
  return {
    assignParents: () => Promise.resolve(0),
    territoriesWithoutEntrance: () => Promise.resolve([]),
    nestedPlacesRejectedAsStops: () => Promise.resolve([]),
    async combinedAccessRules(placeId): Promise<CombinedAccessRules | null> {
      const levels: AccessLevel[] = [];

      for (let at: string | null = placeId; at !== null;) {
        const place = await base.findPlace(at);
        if (place === null) break;

        levels.push({ placeId: place.placeId, rules: place.accessRules });
        at = place.parentTerritoryId;
      }

      return levels.length === 0
        ? null
        : { placeId, levels, prices: [], pricesComplete: true, ticketRequired: null };
    },
  };
}
