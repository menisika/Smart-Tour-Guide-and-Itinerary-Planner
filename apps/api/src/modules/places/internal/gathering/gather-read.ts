/**
 * Which Sources a gathering reads: both, as the job `places-gather` does, or
 * one of them — the Freshness Check of the map, the one of Wikidata — with
 * the snapshot in force of the other (ADR-0031, point 15); or none, the
 * snapshots in force of both, as the release of a held run reads them.
 */
export type GatherRead = 'all' | 'map' | 'wikidata' | 'none';
