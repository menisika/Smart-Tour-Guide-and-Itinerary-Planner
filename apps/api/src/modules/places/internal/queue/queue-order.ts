import type { ChangeGroup, ChangeSort, QueueChange, QueuePlace } from '@promenade/contracts';

import { groupIdOf } from './change-sorts.ts';

/** The order of the groups of the queue: what can do most harm first, what is of low risk last. */
export const SORTS_BY_RISK: readonly ChangeSort[] = [
  'closure',
  'reopening',
  'kind',
  'location',
  'other',
  'name',
  'contacts',
  'hours',
];

/** An open Proposed Change with the Place it is of. */
export interface QueueEntry {
  readonly change: QueueChange;
  readonly place: QueuePlace;
}

/** The run of a Source a group came from, as the ledger keeps it. */
export interface QueueRun {
  readonly runId: string;
  readonly sourceId: string;
  readonly checkId: string | null;
  readonly at: string;
}

function byNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * The queue of Proposed Changes as groups (ADR-0031, point 13): one run and
 * one sort a group — or, for what no run wrote, one origin and one sort —, a
 * Place's changes together, oldest first. Groups go by the risk of their
 * sort, then by their oldest change. Within a group, by `key`: a Key Place
 * before others, then the more popular (page views; none last), then the
 * Place whose oldest change is older, then the lower identifier; by
 * `oldest`: the oldest change first. A group is of low risk when every
 * change in it is.
 */
export function groupQueue(
  entries: readonly QueueEntry[],
  options: {
    readonly order: 'key' | 'oldest';
    readonly lowRisk: (change: QueueChange) => boolean;
    readonly runs: ReadonlyMap<string, QueueRun>;
  },
): ChangeGroup[] {
  const groups = new Map<
    string,
    { sort: ChangeSort; runId: string | null; places: Map<string, QueueEntry[]> }
  >();
  for (const entry of entries) {
    const { record, sort } = entry.change;
    const groupId = groupIdOf(record, sort);
    const group = groups.get(groupId) ?? {
      sort,
      runId: record.runId,
      places: new Map<string, QueueEntry[]>(),
    };
    groups.set(groupId, group);
    const ofPlace = group.places.get(entry.place.placeId) ?? [];
    ofPlace.push(entry);
    group.places.set(entry.place.placeId, ofPlace);
  }

  const oldestOf = (list: readonly QueueEntry[]): string =>
    list.map((one) => one.change.record.recordId).sort(byNumber)[0] ?? '';
  const comparePlaces = (a: readonly QueueEntry[], b: readonly QueueEntry[]): number => {
    const [first] = a;
    const [second] = b;
    if (first === undefined || second === undefined) return 0;
    if (options.order === 'key') {
      const keyed = Number(second.place.keyPlace !== null) - Number(first.place.keyPlace !== null);
      if (keyed !== 0) return keyed;
      const views = (second.place.views ?? -1) - (first.place.views ?? -1);
      if (views !== 0) return views;
    }
    return (
      byNumber(oldestOf(a), oldestOf(b)) || byNumber(first.place.placeId, second.place.placeId)
    );
  };

  return [...groups]
    .map(([groupId, group]) => {
      const places = [...group.places.values()]
        .map((list) =>
          [...list].sort((a, b) => byNumber(a.change.record.recordId, b.change.record.recordId)),
        )
        .sort(comparePlaces);
      const run = group.runId === null ? undefined : options.runs.get(group.runId);
      return {
        oldest: oldestOf(places.flat()),
        group: {
          groupId,
          sort: group.sort,
          run:
            run === undefined
              ? null
              : { runId: run.runId, sourceId: run.sourceId, checkId: run.checkId, at: run.at },
          lowRisk: places.flat().every((entry) => options.lowRisk(entry.change)),
          places: places.flatMap((list) => {
            const [first] = list;
            return first === undefined
              ? []
              : [{ place: first.place, changes: list.map((entry) => entry.change) }];
          }),
        } satisfies ChangeGroup,
      };
    })
    .sort(
      (a, b) =>
        SORTS_BY_RISK.indexOf(a.group.sort) - SORTS_BY_RISK.indexOf(b.group.sort) ||
        byNumber(a.oldest, b.oldest),
    )
    .map(({ group }) => group);
}
