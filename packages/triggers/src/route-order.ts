import { sceneDistanceMeters, triggerRadiusMeters } from './scenes.ts';
import type { Draft, PositionFix } from './state.ts';

/**
 * The scene the Party heads for: the first, in the order of the Route, after
 * the furthest one reached, that it has neither reached nor passed. −1 when
 * none is left.
 */
export function headingFor(draft: Draft): number {
  const { scenes } = draft.state;
  for (let index = draft.route.furthest + 1; index < scenes.length; index += 1) {
    const sceneId = scenes[index]?.sceneId;
    if (sceneId === undefined) continue;
    if (!draft.route.reached.includes(sceneId) && !draft.route.passed.includes(sceneId)) {
      return index;
    }
  }
  return -1;
}

/**
 * T9: an arrival is accepted wherever it is on the Route. When it lies beyond
 * the scene the Party was heading for — a shortcut past scenes it has neither
 * reached nor passed — replanning is offered for what was left behind, and the
 * Route goes on from there. Coming back to a scene left behind offers nothing.
 */
export function arriveOnRoute(draft: Draft, sceneIndex: number, atMs: number): void {
  const scene = draft.state.scenes[sceneIndex];
  if (scene === undefined) return;

  const heading = headingFor(draft);
  if (heading !== -1 && sceneIndex > heading) {
    const skipped: string[] = [];
    for (let index = heading; index < sceneIndex; index += 1) {
      const left = draft.state.scenes[index];
      if (left === undefined) continue;
      if (draft.route.reached.includes(left.sceneId) || draft.route.passed.includes(left.sceneId)) {
        continue;
      }
      skipped.push(...left.places.map((place) => place.placeId));
    }
    draft.events.push({ type: 'replanning-offered', sceneId: scene.sceneId, skipped, atMs });
  }

  if (!draft.route.reached.includes(scene.sceneId)) draft.route.reached.push(scene.sceneId);
  draft.route.furthest = Math.max(draft.route.furthest, sceneIndex);
  if (draft.route.nearing === scene.sceneId) draft.route.nearing = null;
}

/**
 * T8: the scene the Party heads for is passed when a trustworthy fix came
 * within the passing distance of it — its radius times the passing factor —
 * with no arrival, and a later one is beyond that distance times the leaving
 * factor (as T4 leaves a scene, so that a fix that wavers at the edge passes
 * nothing). The scene is marked "skipped — listen anyway?"; nothing that plays
 * stops.
 */
export function passOnRoute(draft: Draft, fix: PositionFix): void {
  const { rules } = draft.state;
  if (fix.accuracyMeters > rules.uncertaintyLimitMeters) return;

  const heading = headingFor(draft);
  const scene = draft.state.scenes[heading];
  if (scene === undefined || draft.progress[heading]?.present === true) return;

  let passingMeters = 0;
  for (const place of scene.places) {
    passingMeters = Math.max(
      passingMeters,
      triggerRadiusMeters(rules, place, fix.accuracyMeters) * rules.passFactor,
    );
  }

  const distance = sceneDistanceMeters(scene, fix);
  if (distance <= passingMeters) {
    draft.route.nearing = scene.sceneId;
    return;
  }
  if (draft.route.nearing !== scene.sceneId || distance <= passingMeters * rules.leaveFactor) {
    return;
  }

  draft.route.nearing = null;
  draft.route.passed.push(scene.sceneId);
  draft.events.push({
    type: 'passed',
    sceneId: scene.sceneId,
    placeIds: scene.places.map((place) => place.placeId),
    atMs: fix.timestampMs,
  });
}
