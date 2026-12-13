/**
 * Trigger rules of an Outing as pure functions (ADR-0005, point 3):
 *
 *     (state, input) → (new state, events)
 *
 * No clock, no I/O and no platform interface: the same functions run in the
 * app, in tests against recorded tracks, and in any later native port.
 * Positions are handled here and stay on the device.
 *
 * The inputs are the position fixes (`advance`), the person's word
 * (`confirmArrival`, `markVisited`, `storyStartedByHand`, `setAutoPlay`) and
 * what the player reports (`storyHeard`, `storyEnded`).
 *
 * The rules: T1 (computed on the device, from the stream of fixes), T2
 * (adaptive radius), T3 (confirmation, or a question when the position is
 * uncertain), T4 (leaving, one automatic start per Place), T6 (a Story that
 * fires while another plays waits, and is offered when the Party walks on),
 * T7 (scenes), T8 (a passed Place), T9 (out-of-order arrival offers
 * replanning) and T10 (manual Places); and the Visit rule (`OUT-8`). T5 waits
 * for the street network on the device (S4.1-02).
 */
export { advance, advanceAll, confirmArrival, startOuting } from './advance.ts';
export {
  defaultTriggerConfig,
  type TravelMode,
  type TriggerConfig,
  type TriggerRules,
} from './config.ts';
export { distanceMeters, offsetMeters, type Point } from './geometry.ts';
export { groupIntoScenes, sceneDistanceMeters, triggerRadiusMeters } from './scenes.ts';
export type {
  Listening,
  OutingSetup,
  PositionFix,
  RouteProgress,
  SceneProgress,
  StoryProgress,
  TriggerEvent,
  TriggerPlace,
  TriggerScene,
  TriggerState,
  TriggerStep,
  VisitMethod,
} from './state.ts';
export { setAutoPlay, storyEnded, storyStartedByHand } from './stories.ts';
export {
  planPlace,
  PLAN_VISIT_SECONDS,
  SYNTHETIC_ORIGIN,
  syntheticTrack,
  type PlanPoint,
  type SyntheticTrackOptions,
  type TrackSegment,
} from './synthetic-track.ts';
export {
  loopPoints,
  loopWalk,
  TEST_LOOP_COUNT,
  TEST_LOOP_RADIUS,
  type TestLoop,
} from './test-loop.ts';
export {
  parseRecordedTrack,
  TRACK_FORMAT,
  TRACK_VERSION,
  trackOrigins,
  type RecordedTrack,
  type TrackOrigin,
} from './track.ts';
export {
  markVisited,
  roundedToFiveMinutes,
  storyHeard,
  type StoryHeardReport,
  VISIT_ROUNDING_MS,
} from './visits.ts';
