import {
  candidateId,
  candidateNode,
  FINISH_NODE,
  type Hours,
  type PlanningCandidate,
  type PlanningProblem,
  START_NODE,
} from '@promenade/contracts';

import { compareIds } from './order.ts';

/** The offset and the prime of the 32-bit FNV-1a hash. */
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
/** 2³²: what separates the low word of a whole number from the rest. */
const WORD = 0x1_0000_0000;

/** What stands in the hash for "no path", which no number of seconds is. */
const NO_PATH_MARK = 0xffffffff;

/**
 * The hash of a planning problem: 32 bits that the search is seeded from, so
 * that the same request always searches the same way (`NFR-2`, `RTE-8`).
 *
 * It reads everything the problem holds except the option number, which the
 * seed takes separately. The candidates are read in the order of their
 * identifiers, and the matrix follows them, so the order in which a problem
 * lists its candidates changes nothing; whatever else has an order in the
 * problem — the members of the Party, the intervals of a Place — is read in
 * that order.
 */
export function requestHash(problem: PlanningProblem): number {
  let hash = FNV_OFFSET;

  const word = (value: number): void => {
    hash = Math.imul(hash ^ value, FNV_PRIME);
  };
  /** A whole number of any safe size: its low word, then the rest where there is any. */
  const whole = (value: number): void => {
    word(value >>> 0);
    if (value < 0 || value >= WORD) word(Math.floor(value / WORD));
  };
  const flag = (value: boolean): void => {
    word(value ? 1 : 0);
  };
  /** A text, with its length, so that two texts never run together. */
  const text = (value: string): void => {
    word(value.length);
    for (let index = 0; index < value.length; index += 1) word(value.charCodeAt(index));
  };
  const texts = (values: readonly string[]): void => {
    word(values.length);
    for (const value of [...values].sort(compareIds)) text(value);
  };
  const themes = (values: readonly { readonly themeId: string; readonly value: number }[]) => {
    word(values.length);
    for (const theme of [...values].sort((a, b) => compareIds(a.themeId, b.themeId))) {
      text(theme.themeId);
      whole(theme.value);
    }
  };
  const hours = (value: Hours): void => {
    if (value.confidence === 'unknown') {
      word(0);
      return;
    }
    word(value.intervals.length + 1);
    for (const interval of value.intervals) {
      whole(interval.opensAt);
      whole(interval.closesAt);
    }
  };
  const candidate = (value: PlanningCandidate): void => {
    text(value.type);
    text(candidateId(value));
    whole(value.visitSeconds);
    hours(value.hours);
    if (value.type === 'break') return;

    text(value.kind);
    text(value.experience);
    text(value.status);
    flag(value.flags.alcohol);
    flag(value.flags.inside);
    flag(value.flags.stairs);
    flag(value.flags.paidEntry);
    flag(value.flags.religious);
    flag(value.flags.cemeteryOrMemorial);
    themes(value.themeScores);
    whole(value.popularity);
    flag(value.manual);
    flag(value.excludedByDefault);
    // Read only where they are stated, so that a problem written before they
    // existed keeps its hash; "no Source knows it" stated false is absent.
    if (value.category !== undefined) {
      text('category');
      text(value.category);
    }
    if (value.unknownPopularity === true) text('unknown-popularity');
  };

  text(problem.travelMode);
  word(problem.party.members.length);
  for (const member of problem.party.members) {
    text(member.memberId);
    themes(member.themeWeights);
    texts(member.dealbreakers);
    whole(member.pacePercent);
  }
  whole(problem.startAt);
  whole(problem.timeBudgetSeconds);
  whole(problem.bufferSeconds);
  flag(problem.allowInside);
  whole(problem.unusualPercent);
  flag(problem.excludeUnknownHours);
  texts(problem.pinnedPlaceIds);
  flag(problem.break.required);
  // Read only where it is true, so that a problem written before it existed
  // keeps its hash.
  if (problem.break.wanted === true) text('break-wanted');
  texts(problem.requestedKindIds);
  text(problem.versions.cityVersion.cityId);
  text(problem.versions.cityVersion.versionId);
  texts(problem.versions.scoreVersions);
  text(problem.versions.plannerConfigId);

  // Places and Break options together, each kind by identifier: an order that
  // depends on what the problem holds and not on how it lists it.
  const ordered = problem.candidates
    .map((value, index) => ({ value, node: candidateNode(index) }))
    .sort(
      (a, b) =>
        compareIds(a.value.type, b.value.type) ||
        compareIds(candidateId(a.value), candidateId(b.value)),
    );
  word(ordered.length);
  for (const entry of ordered) candidate(entry.value);

  flag(problem.travel.avoidsStairs);
  const nodes = [START_NODE, FINISH_NODE, ...ordered.map((entry) => entry.node)];
  for (const from of nodes) {
    const row = problem.travel.seconds[from];
    for (const to of nodes) {
      const seconds = row?.[to];
      if (seconds === undefined || seconds === null) word(NO_PATH_MARK);
      else whole(seconds);
    }
  }

  return hash >>> 0;
}
