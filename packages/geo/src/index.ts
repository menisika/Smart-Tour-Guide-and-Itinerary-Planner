/**
 * Code that computes with coordinates and that the API and the application
 * both use (ADR-0009; S1.1-07).
 *
 * `planner`, `verifier` and `routing` work in integers over indexes and never
 * see a coordinate (ADR-0006, point 2); an import rule keeps this package out
 * of all three. What needs a coordinate lives here instead: where the nodes of
 * a city's graph are (`PGN`, `docs/development.md`), the snapping of a point
 * to a node, the walking line of a leg (`RTE-19`), a Route handed to another
 * map application as links and files (`EDT-9`; ADR-0032, point 6), and the
 * marks of its stops moved apart where they are drawn on one another.
 */
export { distanceMeters } from './distance.ts';
export { type NodesWithEdges, type SnappedPoint, snapToNode } from './snap.ts';
export { type PlaneBox, type PlanePoint, spreadApart } from './spread.ts';
export { walkingLineOf } from './walking-line.ts';
export {
  degreesE7,
  type NodeCoordinates,
  NodeCoordinatesFormatError,
  pointOfNode,
  readNodeCoordinates,
  writeNodeCoordinates,
} from './node-coordinates.ts';
export * from './handover/index.ts';
