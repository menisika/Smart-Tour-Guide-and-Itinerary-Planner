import type { Dealbreaker, RouteViolation, RouteViolationCode } from '@promenade/contracts';

/** What a violation is about; whatever is left out is `null` in the report. */
export interface About {
  /** The stop, by its position in the Route. */
  readonly stopIndex?: number;
  /** The Place or the Break option. */
  readonly candidateId?: string;
  /** The size of the breach in seconds, where it has one. */
  readonly seconds?: number;
  /** Which Dealbreaker, for the code `dealbreaker`. */
  readonly dealbreaker?: Dealbreaker;
}

/** Adds one violation to the list being written. */
export type Report = (code: RouteViolationCode, about?: About) => void;

/**
 * A list of violations and the function that writes to it. Every violation
 * has every field of the contract, in the order they were reported.
 */
export function violationList(): {
  readonly violations: RouteViolation[];
  readonly report: Report;
} {
  const violations: RouteViolation[] = [];
  const report: Report = (code, about = {}) => {
    violations.push({
      code,
      stopIndex: about.stopIndex ?? null,
      candidateId: about.candidateId ?? null,
      seconds: about.seconds ?? null,
      dealbreaker: about.dealbreaker ?? null,
    });
  };
  return { violations, report };
}
