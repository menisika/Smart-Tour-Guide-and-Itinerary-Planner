import type { TriggerRules } from './config.ts';
import { distanceMeters } from './geometry.ts';
import { arriveOnRoute, passOnRoute } from './route-order.ts';
import { groupIntoScenes, triggerRadiusMeters } from './scenes.ts';
import {
  AWAY,
  type Draft,
  draftOf,
  type OutingSetup,
  type PositionFix,
  type SceneProgress,
  stepOf,
  type TriggerScene,
  type TriggerState,
  type TriggerStep,
} from './state.ts';
import { offerWhatWaits, startOrQueue } from './stories.ts';
import { visitsByStay } from './visits.ts';

/** The state of the rules at the Start of an Outing (`OUT-1`). */
export function startOuting(setup: OutingSetup): TriggerState {
  const rules = setup.config[setup.travelMode];
  const scenes = groupIntoScenes(rules, setup.places);

  return {
    rules,
    scenes,
    progress: scenes.map(() => AWAY),
    autoStarted: [],
    prompted: [],
    lastFixTimestampMs: null,
    lastFix: null,
    route: { furthest: -1, reached: [], passed: [], nearing: null },
    stories: { autoPlay: setup.autoPlay ?? true, playing: null, queue: [], offered: [] },
    listening: [],
    visited: [],
  };
}

/** How a fix stands to a scene. */
interface Reading {
  /** Inside the radius of at least one Place of the scene. */
  readonly near: boolean;
  /** Beyond the leaving distance of every Place of the scene. */
  readonly gone: boolean;
  /** Distance to the nearest Place of the scene, in metres. */
  readonly distance: number;
}

function read(rules: TriggerRules, scene: TriggerScene, fix: PositionFix): Reading {
  let near = false;
  let gone = true;
  let nearest = Number.POSITIVE_INFINITY;

  for (const place of scene.places) {
    const distance = distanceMeters(place, fix);
    const radius = triggerRadiusMeters(rules, place, fix.accuracyMeters);

    if (distance <= radius) near = true;
    if (distance <= radius * rules.leaveFactor) gone = false;
    nearest = Math.min(nearest, distance);
  }

  return { near, gone, distance: nearest };
}

/**
 * T3: the Party has arrived at a scene, by the rules or on the person's word.
 * Its manual Places are prompted for (T10), its other Places have their
 * automatic start if it is not spent (T4) and play or wait for their turn
 * (T6, T7); the arrival is placed on the Route (T9), and a Place whose stay
 * needs no time has its Visit at once.
 */
function arrive(draft: Draft, sceneIndex: number, atMs: number): void {
  const scene = draft.state.scenes[sceneIndex];
  if (scene === undefined) return;

  const autoStart = scene.places
    .filter((place) => !place.manual && !draft.autoStarted.includes(place.placeId))
    .map((place) => place.placeId);
  const prompt = scene.places
    .filter((place) => place.manual && !draft.prompted.includes(place.placeId))
    .map((place) => place.placeId);

  draft.autoStarted.push(...autoStart);
  draft.prompted.push(...prompt);
  draft.progress[sceneIndex] = { ...AWAY, present: true, arrivedAtMs: atMs };
  draft.events.push({
    type: 'arrived',
    sceneId: scene.sceneId,
    atMs,
    placeIds: scene.places.map((place) => place.placeId),
    autoStart,
    prompt,
  });

  arriveOnRoute(draft, sceneIndex, atMs);
  startOrQueue(draft, autoStart, atMs);
  visitsByStay(draft, sceneIndex, atMs);
}

/** T4: the Party has gone beyond the leaving distance of a scene it was present at. */
function leave(draft: Draft, sceneIndex: number, atMs: number): void {
  const scene = draft.state.scenes[sceneIndex];
  if (scene === undefined) return;

  // The stay lasted up to this fix: a Place it was enough for has its Visit first.
  visitsByStay(draft, sceneIndex, atMs);
  draft.progress[sceneIndex] = AWAY;
  draft.events.push({ type: 'left', sceneId: scene.sceneId, atMs });
  offerWhatWaits(draft, sceneIndex, atMs);
}

/**
 * Applies one position fix to the state of the rules.
 *
 * A pure function: no clock, no I/O, and the given state is left untouched. A
 * fix that is not later than the last one applied changes nothing.
 */
export function advance(state: TriggerState, fix: PositionFix): TriggerStep {
  if (state.lastFixTimestampMs !== null && fix.timestampMs <= state.lastFixTimestampMs) {
    return { state, events: [] };
  }

  const { rules } = state;
  const sure = fix.accuracyMeters <= rules.uncertaintyLimitMeters;
  const readings = state.scenes.map((scene) => read(rules, scene, fix));
  const draft = draftOf(state);

  // When the radii of two scenes overlap, a fix speaks for the nearer scene
  // only (the earlier one on the Route on a tie), so one position never
  // arrives at two scenes.
  let nearest = -1;
  readings.forEach((reading, index) => {
    if (!reading.near) return;
    const best = readings[nearest];
    if (best === undefined || reading.distance < best.distance) nearest = index;
  });

  state.scenes.forEach((scene, index) => {
    const before = state.progress[index] ?? AWAY;
    const reading = readings[index];
    if (reading === undefined) return;

    if (before.present) {
      // T4: only a trustworthy fix beyond the leaving distance ends a presence.
      if (reading.gone && sure) leave(draft, index, fix.timestampMs);
      else visitsByStay(draft, index, fix.timestampMs);
      return;
    }

    if (index !== nearest) {
      // Outside the radius: the run is broken. The question is not repeated
      // until the Party has really gone.
      draft.progress[index] = { ...AWAY, asked: before.asked && !(reading.gone && sure) };
      return;
    }

    const nearFixes = before.nearFixes + 1;
    const sureFixes = sure ? before.sureFixes + 1 : 0;
    const nearSinceMs = before.nearSinceMs ?? fix.timestampMs;
    const dwelt = fix.timestampMs - nearSinceMs >= rules.confirmDwellMs;
    const counting: SceneProgress = {
      ...AWAY,
      nearFixes,
      sureFixes,
      nearSinceMs,
      asked: before.asked,
    };

    // T3: two consecutive fixes inside the radius, or a few seconds of presence.
    if (sure && (sureFixes >= rules.confirmFixes || dwelt)) {
      arrive(draft, index, fix.timestampMs);
      return;
    }

    // `OUT-4`: the same evidence at poor accuracy is a question, asked once.
    if (!sure && !before.asked && (nearFixes >= rules.confirmFixes || dwelt)) {
      draft.events.push({
        type: 'ask',
        sceneId: scene.sceneId,
        atMs: fix.timestampMs,
        placeIds: scene.places.map((place) => place.placeId),
      });
      draft.progress[index] = { ...counting, asked: true };
      return;
    }

    draft.progress[index] = counting;
  });

  passOnRoute(draft, fix);
  return stepOf(draft, { lastFixTimestampMs: fix.timestampMs, lastFix: fix });
}

/** Applies a run of fixes in order and gathers the events. */
export function advanceAll(state: TriggerState, fixes: readonly PositionFix[]): TriggerStep {
  let current = state;
  const events: TriggerStep['events'][number][] = [];

  for (const fix of fixes) {
    const step = advance(current, fix);
    current = step.state;
    events.push(...step.events);
  }

  return { state: current, events };
}

/**
 * The person answered "yes" to "are you at …?" (`OUT-4`): the arrival is taken
 * on their word. Nothing happens when the Party is already present there or
 * the scene is unknown.
 */
export function confirmArrival(state: TriggerState, sceneId: string, atMs: number): TriggerStep {
  const index = state.scenes.findIndex((scene) => scene.sceneId === sceneId);
  if (index === -1 || state.progress[index]?.present === true) {
    return { state, events: [] };
  }

  const draft = draftOf(state);
  arrive(draft, index, atMs);
  return stepOf(draft);
}
