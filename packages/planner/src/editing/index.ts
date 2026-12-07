/**
 * Editing a Route (`EDT-1…5`; ADR-0009, point 5, as amended on 6 December
 * 2026): the code every edit is computed with, the same on the phone, in the
 * browser and on the server. An edit is applied to the Route and to the
 * problem its version carries — its stops, its spare Places and the travel
 * times among them —, re-timed as the planner times a Route and checked by
 * the verifier the caller passes in.
 */
export {
  applyLocalEdit,
  type EditedRoute,
  type EditOutcome,
  type EditRefusal,
  insertStop,
} from './edit.ts';
export { candidatesByKey, retimedRoute, type Verify } from './retime.ts';
export { chooseSpares, similarPlaces } from './similar.ts';
