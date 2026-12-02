/**
 * The verifier (ADR-0006, point 7): checks a Route against the constraints of
 * its planning problem and lists every violation. It is the guarantee behind
 * every Route shown (`RTE-6`, `NFR-1`), and what tells a person which
 * constraints an edit broke (`EDT-1`).
 *
 * Rules of this package, checked automatically:
 * - it may not import the planner, directly or through another package — it
 *   depends only on the shared description of the constraints in `contracts`;
 * - integer arithmetic only, as in the planner.
 *
 * It knows no time zone, no calendar and no nesting of Places: opening hours
 * reach it as absolute intervals, those of a nested Place already intersected
 * with the hours of every Territory above it (ADR-0029, points 2 and 3).
 */
export { verifyRoute } from './verify-route.ts';
