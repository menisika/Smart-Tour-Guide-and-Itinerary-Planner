import type { TriggerRules } from './config.ts';
import { distanceMeters, type Point } from './geometry.ts';
import type { TriggerPlace, TriggerScene } from './state.ts';

/** T2: the radius of a Place when nothing is known about accuracy. */
function restingRadius(rules: TriggerRules, place: TriggerPlace): number {
  return place.radiusOverrideMeters ?? rules.minRadiusMeters;
}

/**
 * T2: the trigger radius of a Place for a fix of the given accuracy — the
 * Curator's override when there is one, otherwise the accuracy times the
 * factor, kept within the bounds.
 */
export function triggerRadiusMeters(
  rules: TriggerRules,
  place: Pick<TriggerPlace, 'radiusOverrideMeters'>,
  accuracyMeters: number,
): number {
  if (place.radiusOverrideMeters !== null) return place.radiusOverrideMeters;

  return Math.min(
    rules.maxRadiusMeters,
    Math.max(rules.minRadiusMeters, accuracyMeters * rules.accuracyFactor),
  );
}

/**
 * T7: groups the Places into scenes. Two Places belong together when they
 * stand closer than their two radii; belonging together carries over a chain
 * of such Places. Scenes and their Places keep the order of the Route.
 */
export function groupIntoScenes(
  rules: TriggerRules,
  places: readonly TriggerPlace[],
): TriggerScene[] {
  // The scene of each Place, as the index of the first Place of that scene.
  const sceneOf = places.map((_, index) => index);

  for (let a = 0; a < places.length; a += 1) {
    for (let b = a + 1; b < places.length; b += 1) {
      const first = places[a];
      const second = places[b];
      if (first === undefined || second === undefined) continue;

      const twoRadii = restingRadius(rules, first) + restingRadius(rules, second);
      if (distanceMeters(first, second) >= twoRadii) continue;

      const from = Math.max(sceneOf[a] ?? a, sceneOf[b] ?? b);
      const to = Math.min(sceneOf[a] ?? a, sceneOf[b] ?? b);
      for (let index = 0; index < sceneOf.length; index += 1) {
        if (sceneOf[index] === from) sceneOf[index] = to;
      }
    }
  }

  const scenes: TriggerScene[] = [];
  places.forEach((place, index) => {
    if (sceneOf[index] !== index) return;
    scenes.push({
      sceneId: place.placeId,
      places: places.filter((_, other) => sceneOf[other] === index),
    });
  });
  return scenes;
}

/** How far a point is from the nearest Place of a scene, in metres. */
export function sceneDistanceMeters(scene: TriggerScene, point: Point): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (const place of scene.places) nearest = Math.min(nearest, distanceMeters(place, point));
  return nearest;
}
